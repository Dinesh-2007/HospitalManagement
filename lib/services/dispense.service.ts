import type { PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { isColumnGenerated } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDateCompactInTimezone,
  getHospitalTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";
import { splitPhoneNumber } from "@/lib/phone";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { NotFoundError, ValidationError } from "@/lib/api/response";
import { syncItemMasterStock } from "@/lib/services/inventory.service";
import { roundMoney } from "@/lib/pricing-math";

const DISPENSING_TABLE = "pharmacy_dispensing";
const PATIENT_TABLE = "patient_registration";
const RETURNS_TABLE = "pharmacy_returns";

function normalizePhone(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").trim();
}

function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

async function generateSequenceCode(
  client: PoolClient,
  seqName: string,
  prefix: string,
  timezone: string,
): Promise<string> {
  const dateCompact = getDateCompactInTimezone(timezone);
  const seqRes = await client.query<{ seq: string }>(
    `SELECT nextval($1) AS seq`,
    [seqName],
  );
  const seq = Number(seqRes.rows[0]?.seq) || 1;
  return `${prefix}-${dateCompact}-${String(seq).padStart(4, "0")}`;
}

export async function lookupDispensePatient(hname: string, rawPhoneInput: string) {
  const rawPhone = rawPhoneInput.trim();
  const phone = normalizePhone(rawPhone);

  if (!rawPhone) {
    throw new ValidationError("Phone number is required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const parsed = splitPhoneNumber(rawPhone);
  const patientResult = await pool.query(
    `SELECT *, COALESCE(mobile_country_code, '') || COALESCE(mobile, '') AS mobile
     FROM ${quoteIdentifier(PATIENT_TABLE)}
     WHERE (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = ''))
        OR mobile = $3
        OR mobile = $4
     LIMIT 1`,
    [parsed.phoneNumber, parsed.countryCode, phone, rawPhone],
  );

  const exists = (patientResult.rowCount ?? 0) > 0;
  const patientRow = patientResult.rows[0] ?? null;

  if (!exists) {
    return { exists: false, patient: null, dispensingHistory: [] };
  }

  const patientName = normalizeText(patientRow.patient_name);
  const historyResult = await pool.query(
    `SELECT * FROM ${quoteIdentifier(DISPENSING_TABLE)}
     WHERE patient_phone = $1
        OR LOWER(COALESCE(patient_name, '')) = LOWER($2)
     ORDER BY created_at DESC
     LIMIT 50`,
    [phone, patientName],
  );

  return {
    exists: true,
    patient: patientRow,
    dispensingHistory: historyResult.rows,
  };
}

export type DispenseItemInput = {
  itemCode?: string;
  medicineName: string;
  genericName?: string;
  manufacturer?: string;
  strength?: string;
  saleUom?: string;
  batchId?: number | null;
  batchNo?: string;
  expiryDate?: string;
  prescribedQty?: number;
  receivedQty?: number;
  perUnitPrice?: number;
  taxPercent?: number;
  taxAmount?: number;
  taxInclusive?: boolean;
  lineSubtotal?: number;
  medicineAmount?: number;
  substitutedFrom?: string;
};

export type CreateDispenseInput = {
  mode?: "consultation" | "pharmacy_only";
  tokenNumber?: string;
  warehouseName?: string;
  patientName?: string;
  patientPhone?: string;
  patientDob?: string;
  paymentStatus?: string;
  billingAmount?: string | number;
  medicineLines?: string;
  items?: DispenseItemInput[];
  sourceDispensingId?: number | null;
};

type BatchRow = {
  id: number;
  item_code: string;
  item_name: string;
  warehouse_name: string;
  batch_no: string;
  expiry_date: string | null;
  qty_available: number;
  purchase_cost: number;
};

async function deductStockForDispenseItem(
  client: PoolClient,
  item: DispenseItemInput,
  tokenNumber: string,
  today: string,
  createdBy?: string,
): Promise<{
  itemCode: string;
  batchId: number | null;
  batchNo: string;
  expiryDate: string;
}> {
  const qtyNeeded = toNum(item.receivedQty, 0);
  const itemCode = normalizeText(item.itemCode);
  let batchId = item.batchId ?? null;
  let batchNo = normalizeText(item.batchNo);
  let expiryDate = normalizeText(item.expiryDate);

  if (qtyNeeded <= 0) {
    return { itemCode, batchId, batchNo, expiryDate };
  }

  if (batchId) {
    const batchRes = await client.query<Record<string, unknown>>(
      `SELECT id, item_code, item_name, warehouse_name, batch_no, expiry_date, qty_available, purchase_cost
       FROM stock_batches
       WHERE id = $1
       FOR UPDATE`,
      [batchId],
    );
    if ((batchRes.rowCount ?? 0) === 0) {
      throw new ValidationError(`Selected batch for ${item.medicineName} was not found.`);
    }
    const row = batchRes.rows[0];
    const batch: BatchRow = {
      id: Number(row.id),
      item_code: normalizeText(row.item_code),
      item_name: normalizeText(row.item_name),
      warehouse_name: normalizeText(row.warehouse_name) || "Main Pharmacy",
      batch_no: normalizeText(row.batch_no),
      expiry_date: row.expiry_date ? String(row.expiry_date).slice(0, 10) : null,
      qty_available: toNum(row.qty_available, 0),
      purchase_cost: toNum(row.purchase_cost, 0),
    };

    if (batch.expiry_date && batch.expiry_date < today) {
      throw new ValidationError(
        `Batch ${batch.batch_no} of ${item.medicineName} expired on ${batch.expiry_date}.`,
      );
    }
    if (batch.qty_available < qtyNeeded) {
      throw new ValidationError(
        `Insufficient stock in batch ${batch.batch_no} for ${item.medicineName} (Available: ${batch.qty_available}, Requested: ${qtyNeeded}).`,
      );
    }

    const nextBalance = batch.qty_available - qtyNeeded;
    await client.query(
      `UPDATE stock_batches SET qty_available = $1, updated_at = NOW() WHERE id = $2`,
      [nextBalance, batch.id],
    );
    await client.query(
      `INSERT INTO stock_ledger (
         batch_id, item_code, item_name, warehouse_name, batch_no,
         movement_type, qty_change, balance_after, unit_cost,
         reference_type, reference_id, notes, created_by
       )
       VALUES ($1,$2,$3,$4,$5,'DISPENSE',$6,$7,$8,'DISPENSE',$9,$10,$11)`,
      [
        batch.id,
        batch.item_code,
        batch.item_name,
        batch.warehouse_name,
        batch.batch_no,
        -qtyNeeded,
        nextBalance,
        batch.purchase_cost,
        tokenNumber,
        `Dispensed to patient`,
        createdBy || null,
      ],
    );

    return {
      itemCode: batch.item_code,
      batchId: batch.id,
      batchNo: batch.batch_no,
      expiryDate: batch.expiry_date ?? "",
    };
  }

  if (!itemCode) {
    return { itemCode, batchId, batchNo, expiryDate };
  }

  const countRes = await client.query<{ cnt: string }>(
    `SELECT COUNT(*) AS cnt FROM stock_batches WHERE LOWER(item_code) = LOWER($1)`,
    [itemCode],
  );
  if (Number(countRes.rows[0]?.cnt ?? 0) === 0) {
    // Legacy item without batch receipts yet
    return { itemCode, batchId, batchNo, expiryDate };
  }

  const fefoRes = await client.query<Record<string, unknown>>(
    `SELECT id, item_code, item_name, warehouse_name, batch_no, expiry_date, qty_available, purchase_cost
     FROM stock_batches
     WHERE LOWER(item_code) = LOWER($1)
       AND qty_available > 0
       AND (expiry_date IS NULL OR expiry_date >= $2::date)
     ORDER BY expiry_date ASC NULLS LAST, id ASC
     FOR UPDATE`,
    [itemCode, today],
  );

  const candidates: BatchRow[] = fefoRes.rows.map((row) => ({
    id: Number(row.id),
    item_code: normalizeText(row.item_code),
    item_name: normalizeText(row.item_name),
    warehouse_name: normalizeText(row.warehouse_name) || "Main Pharmacy",
    batch_no: normalizeText(row.batch_no),
    expiry_date: row.expiry_date ? String(row.expiry_date).slice(0, 10) : null,
    qty_available: toNum(row.qty_available, 0),
    purchase_cost: toNum(row.purchase_cost, 0),
  }));

  const totalAvail = candidates.reduce((sum, c) => sum + c.qty_available, 0);
  if (totalAvail < qtyNeeded) {
    throw new ValidationError(
      `Insufficient non-expired stock for ${item.medicineName} (Available: ${totalAvail}, Requested: ${qtyNeeded}).`,
    );
  }

  let remaining = qtyNeeded;
  const allocatedBatches: string[] = [];
  for (const batch of candidates) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, batch.qty_available);
    const nextBalance = batch.qty_available - take;
    await client.query(
      `UPDATE stock_batches SET qty_available = $1, updated_at = NOW() WHERE id = $2`,
      [nextBalance, batch.id],
    );
    await client.query(
      `INSERT INTO stock_ledger (
         batch_id, item_code, item_name, warehouse_name, batch_no,
         movement_type, qty_change, balance_after, unit_cost,
         reference_type, reference_id, notes, created_by
       )
       VALUES ($1,$2,$3,$4,$5,'DISPENSE',$6,$7,$8,'DISPENSE',$9,$10,$11)`,
      [
        batch.id,
        batch.item_code,
        batch.item_name,
        batch.warehouse_name,
        batch.batch_no,
        -take,
        nextBalance,
        batch.purchase_cost,
        tokenNumber,
        `FEFO auto-allocated dispense`,
        createdBy || null,
      ],
    );
    allocatedBatches.push(batch.batch_no);
    if (!batchId) {
      batchId = batch.id;
      batchNo = batch.batch_no;
      expiryDate = batch.expiry_date ?? "";
    }
    remaining -= take;
  }

  if (allocatedBatches.length > 1) {
    batchNo = allocatedBatches.join(", ");
  }

  return { itemCode, batchId, batchNo, expiryDate };
}

export async function createDispenseRecord(
  hname: string,
  body: CreateDispenseInput,
  createdBy?: string,
) {
  const patientName = normalizeText(body.patientName);
  const patientPhone = normalizePhone(body.patientPhone);
  const patientDob = normalizeText(body.patientDob);
  const paymentStatus = normalizeText(body.paymentStatus) || "Pending";
  const isConsultation =
    body.mode === "consultation" ||
    Boolean(body.tokenNumber?.trim() && body.mode !== "pharmacy_only");

  if (!patientName) {
    throw new ValidationError("Patient name is required.");
  }
  if (isConsultation && !body.tokenNumber?.trim()) {
    throw new ValidationError("Consultation token number is required.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  let structuredItems: DispenseItemInput[] = Array.isArray(body.items) ? body.items : [];
  if (structuredItems.length === 0 && body.medicineLines) {
    try {
      const parsed = JSON.parse(body.medicineLines) as DispenseItemInput[];
      if (Array.isArray(parsed)) structuredItems = parsed;
    } catch {
      structuredItems = [];
    }
  }

  const createdRow = await withTransaction(pool, async (client) => {
    if (!isConsultation && patientPhone) {
      const parsed = splitPhoneNumber(patientPhone);
      const existing = await client.query(
        `SELECT id FROM ${quoteIdentifier(PATIENT_TABLE)}
         WHERE (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = ''))
            OR mobile = $3
         LIMIT 1`,
        [parsed.phoneNumber, parsed.countryCode, patientPhone],
      );

      if ((existing.rowCount ?? 0) === 0) {
        const patientNameIsGenerated = await isColumnGenerated(
          client,
          PATIENT_TABLE,
          "patient_name",
        );
        if (patientNameIsGenerated) {
          await client.query(
            `INSERT INTO ${quoteIdentifier(PATIENT_TABLE)}
               (first_name, dob, mobile, mobile_country_code, patient_type)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (mobile) DO NOTHING`,
            [
              patientName,
              patientDob || null,
              parsed.phoneNumber,
              parsed.countryCode,
              "Pharmacy Only",
            ],
          );
        } else {
          await client.query(
            `INSERT INTO ${quoteIdentifier(PATIENT_TABLE)}
               (patient_name, dob, mobile, mobile_country_code, patient_type)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (mobile) DO NOTHING`,
            [
              patientName,
              patientDob || null,
              parsed.phoneNumber,
              parsed.countryCode,
              "Pharmacy Only",
            ],
          );
        }
      }
    }

    const tokenNumber = isConsultation
      ? normalizeText(body.tokenNumber)
      : await generateSequenceCode(client, "pharmacy_token_seq", "PH", tz.timezone);

    const touchedItemCodes: string[] = [];
    const normalizedItems: DispenseItemInput[] = [];
    let totalSubtotal = 0;
    let totalTax = 0;
    let totalBilling = 0;

    for (const item of structuredItems) {
      if (!normalizeText(item.medicineName)) continue;

      const qty = toNum(item.receivedQty, 0);
      const perUnit = toNum(item.perUnitPrice, 0);
      const taxPercent = toNum(item.taxPercent, 0);
      const taxInclusive = Boolean(item.taxInclusive);

      const alloc = await deductStockForDispenseItem(
        client,
        item,
        tokenNumber,
        today,
        createdBy,
      );
      if (alloc.itemCode) touchedItemCodes.push(alloc.itemCode);

      let lineSubtotal = 0;
      let lineTax = 0;
      let lineTotal = 0;

      if (qty > 0 && perUnit > 0) {
        if (taxInclusive) {
          lineTotal = roundMoney(qty * perUnit);
          lineSubtotal =
            taxPercent > 0
              ? roundMoney(lineTotal / (1 + taxPercent / 100))
              : lineTotal;
          lineTax = roundMoney(lineTotal - lineSubtotal);
        } else {
          lineSubtotal = roundMoney(qty * perUnit);
          lineTax = roundMoney((lineSubtotal * taxPercent) / 100);
          lineTotal = roundMoney(lineSubtotal + lineTax);
        }
      } else {
        lineTotal = roundMoney(toNum(item.medicineAmount, 0));
        lineSubtotal = roundMoney(toNum(item.lineSubtotal, lineTotal));
        lineTax = roundMoney(toNum(item.taxAmount, 0));
      }

      totalSubtotal = roundMoney(totalSubtotal + lineSubtotal);
      totalTax = roundMoney(totalTax + lineTax);
      totalBilling = roundMoney(totalBilling + lineTotal);

      normalizedItems.push({
        ...item,
        itemCode: alloc.itemCode || item.itemCode,
        batchId: alloc.batchId,
        batchNo: alloc.batchNo || item.batchNo,
        expiryDate: alloc.expiryDate || item.expiryDate,
        lineSubtotal,
        taxAmount: lineTax,
        medicineAmount: lineTotal,
      });
    }

    if (touchedItemCodes.length > 0) {
      await syncItemMasterStock(client, touchedItemCodes, today);
    }

    const fallbackBilling =
      body.billingAmount != null ? toNum(body.billingAmount, 0) : 0;
    const finalBillingAmount =
      totalBilling > 0 ? totalBilling : fallbackBilling;
    const finalLinesJson =
      normalizedItems.length > 0
        ? JSON.stringify(normalizedItems)
        : normalizeText(body.medicineLines);

    const insertResult = await client.query(
      `INSERT INTO ${quoteIdentifier(DISPENSING_TABLE)} (
         token_number,
         patient_name,
         patient_phone,
         patient_dob,
         payment_status,
         billing_amount,
         subtotal_amount,
         tax_amount,
         medicine_lines,
         pharmacy_only,
         dispense_status,
         warehouse_name
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Dispensed', $11)
       RETURNING *`,
      [
        tokenNumber,
        patientName,
        patientPhone || null,
        patientDob || null,
        paymentStatus,
        finalBillingAmount,
        totalSubtotal > 0 ? totalSubtotal : finalBillingAmount,
        totalTax,
        finalLinesJson || null,
        isConsultation ? null : "Yes",
        body.warehouseName?.trim() || "Main Pharmacy",
      ],
    );

    return insertResult.rows[0];
  });

  publishTenantEvent(hname, ["pharmacy", "billing"]);
  return createdRow;
}

export async function listPharmacyReturns(hname: string) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query(
    `SELECT * FROM ${quoteIdentifier(RETURNS_TABLE)} ORDER BY created_at DESC, id DESC LIMIT 200`,
  );
  return res.rows;
}

export type ReturnItemInput = {
  itemCode?: string;
  medicineName: string;
  batchId?: number | null;
  batchNo?: string;
  returnQty: number;
  perUnitPrice?: number;
  taxPercent?: number;
  taxAmount?: number;
  refundAmount?: number;
};

export async function createPharmacyReturn(
  hname: string,
  input: {
    dispensingId: number;
    invoiceNumber?: string;
    reason?: string;
    items: ReturnItemInput[];
  },
  createdBy?: string,
) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const result = await withTransaction(pool, async (client) => {
    const dispRes = await client.query<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier(DISPENSING_TABLE)} WHERE id = $1 FOR UPDATE`,
      [input.dispensingId],
    );
    if ((dispRes.rowCount ?? 0) === 0) {
      throw new NotFoundError("Dispensing record not found.");
    }

    const disp = dispRes.rows[0];
    let originalLines: DispenseItemInput[] = [];
    try {
      const parsed = JSON.parse(String(disp.medicine_lines || "[]"));
      if (Array.isArray(parsed)) originalLines = parsed;
    } catch {
      originalLines = [];
    }

    const priorReturnsRes = await client.query<{ return_items: unknown }>(
      `SELECT return_items FROM ${quoteIdentifier(RETURNS_TABLE)} WHERE dispensing_id = $1`,
      [input.dispensingId],
    );
    const alreadyReturnedByKey = new Map<string, number>();
    for (const row of priorReturnsRes.rows) {
      const arr = Array.isArray(row.return_items)
        ? (row.return_items as ReturnItemInput[])
        : [];
      for (const rItem of arr) {
        const key = `${normalizeText(rItem.itemCode).toLowerCase()}|${normalizeText(rItem.medicineName).toLowerCase()}|${rItem.batchId ?? ""}`;
        alreadyReturnedByKey.set(
          key,
          (alreadyReturnedByKey.get(key) ?? 0) + toNum(rItem.returnQty, 0),
        );
      }
    }

    let totalRefund = 0;
    const touchedCodes: string[] = [];
    const processedItems: ReturnItemInput[] = [];

    for (const rItem of input.items) {
      const orig = originalLines.find(
        (o) =>
          (rItem.itemCode &&
            normalizeText(o.itemCode).toLowerCase() === normalizeText(rItem.itemCode).toLowerCase() &&
            (!rItem.batchId || o.batchId === rItem.batchId)) ||
          normalizeText(o.medicineName).toLowerCase() === normalizeText(rItem.medicineName).toLowerCase(),
      );

      if (!orig) {
        throw new ValidationError(
          `${rItem.medicineName} was not found in the original dispensing record.`,
        );
      }

      const maxDispensed = toNum(orig.receivedQty, 0);
      const key = `${normalizeText(rItem.itemCode ?? orig.itemCode).toLowerCase()}|${normalizeText(rItem.medicineName).toLowerCase()}|${rItem.batchId ?? orig.batchId ?? ""}`;
      const priorReturned = alreadyReturnedByKey.get(key) ?? 0;
      const returnable = Math.max(0, maxDispensed - priorReturned);

      if (rItem.returnQty > returnable + 0.0001) {
        throw new ValidationError(
          `Cannot return ${rItem.returnQty} of ${rItem.medicineName}; only ${returnable} unit(s) remain returnable.`,
        );
      }

      const batchId = rItem.batchId ?? orig.batchId ?? null;
      const itemCode = normalizeText(rItem.itemCode ?? orig.itemCode);
      if (batchId) {
        const batchRes = await client.query<Record<string, unknown>>(
          `SELECT id, item_code, item_name, warehouse_name, batch_no, qty_available, purchase_cost
           FROM stock_batches WHERE id = $1 FOR UPDATE`,
          [batchId],
        );
        if ((batchRes.rowCount ?? 0) > 0) {
          const b = batchRes.rows[0];
          const nextAvail = toNum(b.qty_available, 0) + rItem.returnQty;
          await client.query(
            `UPDATE stock_batches SET qty_available = $1, updated_at = NOW() WHERE id = $2`,
            [nextAvail, batchId],
          );
          await client.query(
            `INSERT INTO stock_ledger (
               batch_id, item_code, item_name, warehouse_name, batch_no,
               movement_type, qty_change, balance_after, unit_cost,
               reference_type, reference_id, notes, created_by
             )
             VALUES ($1,$2,$3,$4,$5,'RETURN',$6,$7,$8,'RETURN',$9,$10,$11)`,
            [
              batchId,
              normalizeText(b.item_code),
              normalizeText(b.item_name),
              normalizeText(b.warehouse_name) || "Main Pharmacy",
              normalizeText(b.batch_no),
              rItem.returnQty,
              nextAvail,
              toNum(b.purchase_cost, 0),
              normalizeText(disp.token_number),
              input.reason?.trim() || "Patient pharmacy return",
              createdBy || null,
            ],
          );
          touchedCodes.push(normalizeText(b.item_code));
        }
      } else if (itemCode) {
        touchedCodes.push(itemCode);
      }

      const unitRate = toNum(rItem.perUnitPrice ?? orig.perUnitPrice, 0);
      const taxPct = toNum(rItem.taxPercent ?? orig.taxPercent, 0);
      const isInclusive = Boolean(orig.taxInclusive);
      const calcRefund =
        rItem.refundAmount && rItem.refundAmount > 0
          ? roundMoney(rItem.refundAmount)
          : isInclusive
            ? roundMoney(rItem.returnQty * unitRate)
            : roundMoney(rItem.returnQty * unitRate * (1 + taxPct / 100));

      totalRefund = roundMoney(totalRefund + calcRefund);
      processedItems.push({
        ...rItem,
        itemCode,
        batchId,
        batchNo: rItem.batchNo || orig.batchNo,
        perUnitPrice: unitRate,
        taxPercent: taxPct,
        refundAmount: calcRefund,
      });
    }

    if (touchedCodes.length > 0) {
      await syncItemMasterStock(client, touchedCodes, today);
    }

    const returnNumber = await generateSequenceCode(
      client,
      "pharmacy_return_seq",
      "RET",
      tz.timezone,
    );

    const retInsert = await client.query(
      `INSERT INTO ${quoteIdentifier(RETURNS_TABLE)} (
         return_number, dispensing_id, token_number, invoice_number,
         patient_name, patient_phone, return_items, refund_amount, reason, created_by
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)
       RETURNING *`,
      [
        returnNumber,
        input.dispensingId,
        normalizeText(disp.token_number) || null,
        input.invoiceNumber?.trim() || null,
        normalizeText(disp.patient_name),
        normalizeText(disp.patient_phone) || null,
        JSON.stringify(processedItems),
        totalRefund,
        input.reason?.trim() || null,
        createdBy || null,
      ],
    );

    const newReturnedAmount = roundMoney(toNum(disp.returned_amount, 0) + totalRefund);
    const totalDispensedQty = originalLines.reduce(
      (sum, o) => sum + toNum(o.receivedQty, 0),
      0,
    );
    let totalReturnedQtyAfter = 0;
    for (const rItem of processedItems) {
      totalReturnedQtyAfter += toNum(rItem.returnQty, 0);
    }
    for (const qty of alreadyReturnedByKey.values()) {
      totalReturnedQtyAfter += qty;
    }

    const nextStatus =
      totalDispensedQty > 0 && totalReturnedQtyAfter >= totalDispensedQty - 0.0001
        ? "Returned"
        : "Partially Returned";

    await client.query(
      `UPDATE ${quoteIdentifier(DISPENSING_TABLE)}
       SET returned_amount = $1,
           dispense_status = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [newReturnedAmount, nextStatus, input.dispensingId],
    );

    return retInsert.rows[0];
  });

  publishTenantEvent(hname, ["pharmacy", "billing"]);
  return result;
}

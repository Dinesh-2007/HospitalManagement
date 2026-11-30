import type { PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { columnExists, tableExists } from "@/lib/db/helpers";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { NotFoundError, ValidationError } from "@/lib/api/response";

export type StockBatchRow = {
  id: number;
  item_code: string;
  item_name: string;
  generic_name: string | null;
  manufacturer: string | null;
  warehouse_name: string;
  vendor_name: string | null;
  invoice_number: string | null;
  batch_no: string;
  expiry_date: string | null;
  purchase_uom: string | null;
  sale_uom: string | null;
  conversion_factor: number;
  purchase_qty: number;
  qty_received: number;
  qty_available: number;
  purchase_cost: number;
  mrp: number;
  tax_percent: number;
  received_at: string;
  created_at: string;
  updated_at: string;
};

export type StockLedgerRow = {
  id: number;
  batch_id: number | null;
  item_code: string;
  item_name: string;
  warehouse_name: string;
  batch_no: string | null;
  movement_type: string;
  qty_change: number;
  balance_after: number | null;
  unit_cost: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type GrnLineInput = {
  itemCode: string;
  itemName: string;
  genericName?: string;
  manufacturer?: string;
  purchaseUom?: string;
  saleUom?: string;
  conversionFactor?: number;
  batchNo: string;
  expiryDate?: string | null;
  purchaseQty: number;
  purchaseCost: number;
  mrp?: number;
  taxPercent?: number;
};

export type ReceiveGrnInput = {
  warehouseName: string;
  vendorName: string;
  invoiceNumber?: string;
  receivedDate?: string;
  notes?: string;
  lines: GrnLineInput[];
};

export type InventorySkuSummary = {
  itemCode: string;
  itemName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  category: string;
  manufacturer: string;
  purchaseUom: string;
  saleUom: string;
  conversionFactor: number;
  hsnCode: string;
  taxPercent: number;
  minimumStockQty: number;
  maximumStockQty: number;
  totalStock: number;
  nonExpiredStock: number;
  expiredStock: number;
  activeBatchCount: number;
  nearestExpiry: string | null;
  latestPurchaseCost: number;
  latestMrp: number;
  latestVendor: string;
  stockValue: number;
  stockStatus: "OUT" | "LOW" | "OK";
  expiryAlert: "EXPIRED" | "EXPIRING_SOON" | "OK" | "NONE";
  batches: StockBatchRow[];
};

function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toStr(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeBatchRow(row: Record<string, unknown>): StockBatchRow {
  return {
    id: Number(row.id),
    item_code: toStr(row.item_code),
    item_name: toStr(row.item_name),
    generic_name: row.generic_name ? toStr(row.generic_name) : null,
    manufacturer: row.manufacturer ? toStr(row.manufacturer) : null,
    warehouse_name: toStr(row.warehouse_name) || "Main Pharmacy",
    vendor_name: row.vendor_name ? toStr(row.vendor_name) : null,
    invoice_number: row.invoice_number ? toStr(row.invoice_number) : null,
    batch_no: toStr(row.batch_no),
    expiry_date: row.expiry_date ? String(row.expiry_date).slice(0, 10) : null,
    purchase_uom: row.purchase_uom ? toStr(row.purchase_uom) : null,
    sale_uom: row.sale_uom ? toStr(row.sale_uom) : null,
    conversion_factor: toNum(row.conversion_factor, 1),
    purchase_qty: toNum(row.purchase_qty, 0),
    qty_received: toNum(row.qty_received, 0),
    qty_available: toNum(row.qty_available, 0),
    purchase_cost: toNum(row.purchase_cost, 0),
    mrp: toNum(row.mrp, 0),
    tax_percent: toNum(row.tax_percent, 0),
    received_at: row.received_at ? String(row.received_at) : "",
    created_at: row.created_at ? String(row.created_at) : "",
    updated_at: row.updated_at ? String(row.updated_at) : "",
  };
}

function addDays(ymd: string, days: number): string {
  const base = new Date(`${ymd}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * Syncs cached item_master_medicine columns (current_stock, last_purchase_price, last_purchase_vendor)
 * from authoritative stock_batches totals inside an existing transaction.
 */
export async function syncItemMasterStock(
  client: PoolClient,
  itemCodes: string[],
  today: string,
  lastPurchase?: Map<string, { purchaseCost: number; vendorName: string }>,
): Promise<void> {
  const uniqueCodes = Array.from(
    new Set(itemCodes.map((c) => c.trim()).filter(Boolean)),
  );
  if (uniqueCodes.length === 0) return;

  if (!(await tableExists(client, "item_master_medicine"))) return;

  const [hasItemCode, hasCurrentStock, hasLastCost, hasLastVendor] =
    await Promise.all([
      columnExists(client, "item_master_medicine", "item_code"),
      columnExists(client, "item_master_medicine", "current_stock"),
      columnExists(client, "item_master_medicine", "last_purchase_price"),
      columnExists(client, "item_master_medicine", "last_purchase_vendor"),
    ]);

  if (!hasItemCode || !hasCurrentStock) return;

  for (const code of uniqueCodes) {
    const sumRes = await client.query<{ qty: string }>(
      `SELECT COALESCE(SUM(qty_available), 0) AS qty
       FROM stock_batches
       WHERE LOWER(item_code) = LOWER($1)
         AND qty_available > 0
         AND (expiry_date IS NULL OR expiry_date >= $2::date)`,
      [code, today],
    );
    const available = toNum(sumRes.rows[0]?.qty, 0);
    const info = lastPurchase?.get(code.toLowerCase());

    if (info && hasLastCost && hasLastVendor) {
      await client.query(
        `UPDATE item_master_medicine
         SET current_stock = $1,
             last_purchase_price = $2,
             last_purchase_vendor = $3,
             updated_at = NOW()
         WHERE LOWER(item_code) = LOWER($4)`,
        [available, String(info.purchaseCost), info.vendorName, code],
      );
    } else if (info && hasLastCost) {
      await client.query(
        `UPDATE item_master_medicine
         SET current_stock = $1,
             last_purchase_price = $2,
             updated_at = NOW()
         WHERE LOWER(item_code) = LOWER($3)`,
        [available, String(info.purchaseCost), code],
      );
    } else {
      await client.query(
        `UPDATE item_master_medicine
         SET current_stock = $1,
             updated_at = NOW()
         WHERE LOWER(item_code) = LOWER($2)`,
        [available, code],
      );
    }
  }
}

export async function getInventoryOverview(
  hname: string,
  options?: { warehouseName?: string | null },
) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  const soonCutoff = addDays(today, 60);
  await ensureTenantSchema(pool, hname);

  const hasItemMaster = await tableExists(pool, "item_master_medicine");

  const [itemRowsRes, batchRowsRes] = await Promise.all([
    hasItemMaster
      ? pool.query<Record<string, unknown>>(
          `SELECT * FROM item_master_medicine ORDER BY item_name ASC NULLS LAST, id ASC`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    options?.warehouseName?.trim()
      ? pool.query<Record<string, unknown>>(
          `SELECT * FROM stock_batches
           WHERE LOWER(warehouse_name) = LOWER($1)
           ORDER BY expiry_date ASC NULLS LAST, id ASC`,
          [options.warehouseName.trim()],
        )
      : pool.query<Record<string, unknown>>(
          `SELECT * FROM stock_batches ORDER BY expiry_date ASC NULLS LAST, id ASC`,
        ),
  ]);

  const batches = batchRowsRes.rows.map(normalizeBatchRow);
  const batchesByCode = new Map<string, StockBatchRow[]>();
  const warehousesSet = new Set<string>(["Main Pharmacy"]);

  for (const batch of batches) {
    warehousesSet.add(batch.warehouse_name);
    const key = batch.item_code.toLowerCase();
    const list = batchesByCode.get(key) ?? [];
    list.push(batch);
    batchesByCode.set(key, list);
  }

  const seenCodes = new Set<string>();
  const skus: InventorySkuSummary[] = [];

  const buildSummary = (
    itemCode: string,
    masterRow: Record<string, unknown> | null,
    skuBatches: StockBatchRow[],
  ): InventorySkuSummary => {
    let nonExpiredStock = 0;
    let expiredStock = 0;
    let activeBatchCount = 0;
    let nearestExpiry: string | null = null;
    let stockValue = 0;
    let hasExpiringSoon = false;
    let hasExpired = false;

    const sortedByExpiry = [...skuBatches].sort((a, b) => {
      if (!a.expiry_date && !b.expiry_date) return a.id - b.id;
      if (!a.expiry_date) return 1;
      if (!b.expiry_date) return -1;
      return a.expiry_date.localeCompare(b.expiry_date);
    });

    for (const b of sortedByExpiry) {
      if (b.qty_available <= 0) continue;
      const isExpired = Boolean(b.expiry_date && b.expiry_date < today);
      if (isExpired) {
        expiredStock += b.qty_available;
        hasExpired = true;
      } else {
        nonExpiredStock += b.qty_available;
        activeBatchCount += 1;
        stockValue += b.qty_available * b.purchase_cost;
        if (!nearestExpiry && b.expiry_date) {
          nearestExpiry = b.expiry_date;
        }
        if (b.expiry_date && b.expiry_date <= soonCutoff) {
          hasExpiringSoon = true;
        }
      }
    }

    const latestBatch = [...skuBatches].sort((a, b) => b.id - a.id)[0];
    const minQty = toNum(masterRow?.minimum_stock_qty ?? masterRow?.minimumStockQty, 0);
    const maxQty = toNum(masterRow?.maximum_stock_qty ?? masterRow?.maximumStockQty, 0);

    let stockStatus: InventorySkuSummary["stockStatus"] = "OK";
    if (nonExpiredStock <= 0) {
      stockStatus = "OUT";
    } else if (minQty > 0 && nonExpiredStock <= minQty) {
      stockStatus = "LOW";
    }

    let expiryAlert: InventorySkuSummary["expiryAlert"] = "NONE";
    if (hasExpiringSoon) {
      expiryAlert = "EXPIRING_SOON";
    } else if (hasExpired) {
      expiryAlert = "EXPIRED";
    } else if (nearestExpiry) {
      expiryAlert = "OK";
    }

    return {
      itemCode,
      itemName:
        toStr(masterRow?.item_name ?? masterRow?.itemName) ||
        latestBatch?.item_name ||
        itemCode,
      genericName:
        toStr(
          masterRow?.generic_name ??
            masterRow?.genericName ??
            masterRow?.medicine_combination ??
            masterRow?.medicineCombination,
        ) || (latestBatch?.generic_name ?? ""),
      strength: toStr(masterRow?.strength ?? masterRow?.item_strength),
      dosageForm: toStr(masterRow?.dosage_form ?? masterRow?.dosageForm),
      category: toStr(masterRow?.item_category ?? masterRow?.itemCategory),
      manufacturer:
        toStr(masterRow?.manufacturer) || (latestBatch?.manufacturer ?? ""),
      purchaseUom:
        toStr(masterRow?.purchase_uom ?? masterRow?.purchaseUom) ||
        (latestBatch?.purchase_uom ?? ""),
      saleUom:
        toStr(masterRow?.sale_uom ?? masterRow?.saleUom) ||
        (latestBatch?.sale_uom ?? ""),
      conversionFactor:
        toNum(masterRow?.conversion_factor ?? masterRow?.conversionFactor, 0) ||
        (latestBatch?.conversion_factor ?? 1),
      hsnCode: toStr(masterRow?.hsn_code ?? masterRow?.hsnCode),
      taxPercent:
        toNum(masterRow?.tax_percent ?? masterRow?.taxPercent, 0) ||
        (latestBatch?.tax_percent ?? 0),
      minimumStockQty: minQty,
      maximumStockQty: maxQty,
      totalStock: nonExpiredStock + expiredStock,
      nonExpiredStock,
      expiredStock,
      activeBatchCount,
      nearestExpiry,
      latestPurchaseCost:
        latestBatch?.purchase_cost ??
        toNum(masterRow?.last_purchase_price ?? masterRow?.lastPurchasePrice, 0),
      latestMrp: latestBatch?.mrp ?? 0,
      latestVendor:
        latestBatch?.vendor_name ??
        toStr(masterRow?.last_purchase_vendor ?? masterRow?.lastPurchaseVendor),
      stockValue: Math.round((stockValue + Number.EPSILON) * 100) / 100,
      stockStatus,
      expiryAlert,
      batches: sortedByExpiry,
    };
  };

  for (const row of itemRowsRes.rows) {
    const code = toStr(row.item_code ?? row.itemCode);
    if (!code) continue;
    const key = code.toLowerCase();
    seenCodes.add(key);
    skus.push(buildSummary(code, row, batchesByCode.get(key) ?? []));
  }

  for (const [key, skuBatches] of batchesByCode.entries()) {
    if (seenCodes.has(key)) continue;
    skus.push(buildSummary(skuBatches[0].item_code, null, skuBatches));
  }

  const expiringSoonCount = batches.filter(
    (b) => b.qty_available > 0 && b.expiry_date && b.expiry_date >= today && b.expiry_date <= soonCutoff,
  ).length;
  const expiredCount = batches.filter(
    (b) => b.qty_available > 0 && b.expiry_date && b.expiry_date < today,
  ).length;

  return {
    today,
    warehouses: Array.from(warehousesSet),
    summary: {
      totalSkus: skus.length,
      totalUnits: skus.reduce((sum, s) => sum + s.nonExpiredStock, 0),
      lowStockCount: skus.filter((s) => s.stockStatus === "LOW").length,
      outOfStockCount: skus.filter((s) => s.stockStatus === "OUT").length,
      expiringSoonCount,
      expiredCount,
      totalInventoryValue:
        Math.round(
          (skus.reduce((sum, s) => sum + s.stockValue, 0) + Number.EPSILON) * 100,
        ) / 100,
    },
    skus,
    batches,
  };
}

/**
 * Returns non-expired batches ordered by FEFO plus latest purchase cost & MRP per SKU.
 */
export async function getFefoStockSnapshot(hname: string) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const [activeBatchesRes, allLatestRes] = await Promise.all([
    pool.query<Record<string, unknown>>(
      `SELECT * FROM stock_batches
       WHERE qty_available > 0
         AND (expiry_date IS NULL OR expiry_date >= $1::date)
       ORDER BY expiry_date ASC NULLS LAST, id ASC`,
      [today],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT DISTINCT ON (LOWER(item_code))
              item_code, purchase_cost, mrp, vendor_name, tax_percent, received_at
       FROM stock_batches
       ORDER BY LOWER(item_code), id DESC`,
    ),
  ]);

  const stockByCode: Record<string, number> = {};
  const batchesByCode: Record<string, StockBatchRow[]> = {};
  const knownCodesWithBatches = new Set<string>();

  for (const raw of activeBatchesRes.rows) {
    const batch = normalizeBatchRow(raw);
    const key = batch.item_code.toLowerCase();
    knownCodesWithBatches.add(key);
    stockByCode[key] = (stockByCode[key] ?? 0) + batch.qty_available;
    if (!batchesByCode[key]) batchesByCode[key] = [];
    batchesByCode[key].push(batch);
  }

  const latestCostByCode: Record<
    string,
    { purchaseCost: number; mrp: number; vendorName: string; taxPercent: number; receivedAt: string }
  > = {};
  for (const row of allLatestRes.rows) {
    const key = toStr(row.item_code).toLowerCase();
    if (!key) continue;
    knownCodesWithBatches.add(key);
    latestCostByCode[key] = {
      purchaseCost: toNum(row.purchase_cost, 0),
      mrp: toNum(row.mrp, 0),
      vendorName: toStr(row.vendor_name),
      taxPercent: toNum(row.tax_percent, 0),
      receivedAt: row.received_at ? String(row.received_at) : "",
    };
  }

  return {
    today,
    stockByCode,
    batchesByCode,
    latestCostByCode,
    codesWithBatches: Array.from(knownCodesWithBatches),
  };
}

export async function listStockLedger(
  hname: string,
  filters?: { itemCode?: string | null; movementType?: string | null; limit?: number },
): Promise<StockLedgerRow[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  let sql = `SELECT * FROM stock_ledger WHERE 1=1`;
  const params: unknown[] = [];
  let idx = 1;

  if (filters?.itemCode?.trim()) {
    sql += ` AND (LOWER(item_code) LIKE LOWER($${idx}) OR LOWER(item_name) LIKE LOWER($${idx}))`;
    params.push(`%${filters.itemCode.trim()}%`);
    idx++;
  }
  if (filters?.movementType?.trim() && filters.movementType !== "ALL") {
    sql += ` AND UPPER(movement_type) = UPPER($${idx})`;
    params.push(filters.movementType.trim());
    idx++;
  }

  const limit = Math.min(Math.max(filters?.limit ?? 150, 1), 500);
  sql += ` ORDER BY created_at DESC, id DESC LIMIT $${idx}`;
  params.push(limit);

  const res = await pool.query<Record<string, unknown>>(sql, params);
  return res.rows.map((row) => ({
    id: Number(row.id),
    batch_id: row.batch_id != null ? Number(row.batch_id) : null,
    item_code: toStr(row.item_code),
    item_name: toStr(row.item_name),
    warehouse_name: toStr(row.warehouse_name),
    batch_no: row.batch_no ? toStr(row.batch_no) : null,
    movement_type: toStr(row.movement_type),
    qty_change: toNum(row.qty_change, 0),
    balance_after: row.balance_after != null ? toNum(row.balance_after, 0) : null,
    unit_cost: toNum(row.unit_cost, 0),
    reference_type: row.reference_type ? toStr(row.reference_type) : null,
    reference_id: row.reference_id ? toStr(row.reference_id) : null,
    notes: row.notes ? toStr(row.notes) : null,
    created_by: row.created_by ? toStr(row.created_by) : null,
    created_at: row.created_at ? String(row.created_at) : "",
  }));
}

export async function receiveStockGRN(
  hname: string,
  input: ReceiveGrnInput,
  createdBy?: string,
) {
  if (!input.lines || input.lines.length === 0) {
    throw new ValidationError("At least one stock line is required.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const warehouseName = input.warehouseName.trim() || "Main Pharmacy";
  const vendorName = input.vendorName.trim();
  const invoiceNumber = input.invoiceNumber?.trim() || "";
  const receivedAtIso = input.receivedDate?.trim()
    ? `${input.receivedDate.trim().slice(0, 10)}T00:00:00Z`
    : new Date().toISOString();

  const result = await withTransaction(pool, async (client) => {
    const savedBatches: StockBatchRow[] = [];
    const touchedCodes: string[] = [];
    const lastPurchase = new Map<string, { purchaseCost: number; vendorName: string }>();

    for (const line of input.lines) {
      const itemCode = line.itemCode.trim();
      const itemName = line.itemName.trim();
      const batchNo = line.batchNo.trim();
      const expiryDate = line.expiryDate ? line.expiryDate.trim().slice(0, 10) : null;
      const conversionFactor = line.conversionFactor && line.conversionFactor > 0
        ? line.conversionFactor
        : 1;
      const qtyAdded = Math.round((line.purchaseQty * conversionFactor + Number.EPSILON) * 1000) / 1000;

      if (qtyAdded <= 0) {
        throw new ValidationError(`Quantity must be greater than 0 for ${itemName}.`);
      }

      const existingRes = await client.query<Record<string, unknown>>(
        `SELECT * FROM stock_batches
         WHERE LOWER(item_code) = LOWER($1)
           AND LOWER(warehouse_name) = LOWER($2)
           AND LOWER(batch_no) = LOWER($3)
         FOR UPDATE
         LIMIT 1`,
        [itemCode, warehouseName, batchNo],
      );

      let savedRow: StockBatchRow;
      if ((existingRes.rowCount ?? 0) > 0) {
        const existing = normalizeBatchRow(existingRes.rows[0]);
        const newAvail = existing.qty_available + qtyAdded;
        const newReceived = existing.qty_received + qtyAdded;
        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE stock_batches
           SET qty_available = $1,
               qty_received = $2,
               purchase_qty = purchase_qty + $3,
               purchase_cost = $4,
               mrp = CASE WHEN $5 > 0 THEN $5 ELSE mrp END,
               tax_percent = $6,
               expiry_date = COALESCE($7::date, expiry_date),
               vendor_name = COALESCE(NULLIF($8, ''), vendor_name),
               invoice_number = COALESCE(NULLIF($9, ''), invoice_number),
               received_at = $10::timestamptz,
               updated_at = NOW()
           WHERE id = $11
           RETURNING *`,
          [
            newAvail,
            newReceived,
            line.purchaseQty,
            line.purchaseCost,
            line.mrp ?? 0,
            line.taxPercent ?? 0,
            expiryDate,
            vendorName,
            invoiceNumber,
            receivedAtIso,
            existing.id,
          ],
        );
        savedRow = normalizeBatchRow(updRes.rows[0]);
      } else {
        const insRes = await client.query<Record<string, unknown>>(
          `INSERT INTO stock_batches (
             item_code, item_name, generic_name, manufacturer,
             warehouse_name, vendor_name, invoice_number, batch_no, expiry_date,
             purchase_uom, sale_uom, conversion_factor, purchase_qty,
             qty_received, qty_available, purchase_cost, mrp, tax_percent, received_at
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::timestamptz)
           RETURNING *`,
          [
            itemCode,
            itemName,
            line.genericName?.trim() || null,
            line.manufacturer?.trim() || null,
            warehouseName,
            vendorName || null,
            invoiceNumber || null,
            batchNo,
            expiryDate,
            line.purchaseUom?.trim() || null,
            line.saleUom?.trim() || null,
            conversionFactor,
            line.purchaseQty,
            qtyAdded,
            qtyAdded,
            line.purchaseCost,
            line.mrp ?? 0,
            line.taxPercent ?? 0,
            receivedAtIso,
          ],
        );
        savedRow = normalizeBatchRow(insRes.rows[0]);
      }

      await client.query(
        `INSERT INTO stock_ledger (
           batch_id, item_code, item_name, warehouse_name, batch_no,
           movement_type, qty_change, balance_after, unit_cost,
           reference_type, reference_id, notes, created_by
         )
         VALUES ($1,$2,$3,$4,$5,'IN',$6,$7,$8,'GRN',$9,$10,$11)`,
        [
          savedRow.id,
          savedRow.item_code,
          savedRow.item_name,
          savedRow.warehouse_name,
          savedRow.batch_no,
          qtyAdded,
          savedRow.qty_available,
          savedRow.purchase_cost,
          invoiceNumber || `GRN-${savedRow.id}`,
          input.notes?.trim() || `Received from ${vendorName}`,
          createdBy || null,
        ],
      );

      savedBatches.push(savedRow);
      touchedCodes.push(itemCode);
      lastPurchase.set(itemCode.toLowerCase(), {
        purchaseCost: line.purchaseCost,
        vendorName,
      });
    }

    await syncItemMasterStock(client, touchedCodes, today, lastPurchase);
    return savedBatches;
  });

  publishTenantEvent(hname, ["pharmacy"]);
  return result;
}

export async function adjustStockBatch(
  hname: string,
  input: { batchId: number; qtyChange: number; reason: string },
  createdBy?: string,
) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const updated = await withTransaction(pool, async (client) => {
    const existingRes = await client.query<Record<string, unknown>>(
      `SELECT * FROM stock_batches WHERE id = $1 FOR UPDATE`,
      [input.batchId],
    );
    if ((existingRes.rowCount ?? 0) === 0) {
      throw new NotFoundError("Stock batch not found.");
    }

    const batch = normalizeBatchRow(existingRes.rows[0]);
    const nextQty = Math.round((batch.qty_available + input.qtyChange + Number.EPSILON) * 1000) / 1000;
    if (nextQty < 0) {
      throw new ValidationError(
        `Adjustment would make batch ${batch.batch_no} negative (Available: ${batch.qty_available}).`,
      );
    }

    const updRes = await client.query<Record<string, unknown>>(
      `UPDATE stock_batches SET qty_available = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [nextQty, batch.id],
    );
    const updatedBatch = normalizeBatchRow(updRes.rows[0]);

    await client.query(
      `INSERT INTO stock_ledger (
         batch_id, item_code, item_name, warehouse_name, batch_no,
         movement_type, qty_change, balance_after, unit_cost,
         reference_type, reference_id, notes, created_by
       )
       VALUES ($1,$2,$3,$4,$5,'ADJUSTMENT',$6,$7,$8,'ADJUST',$9,$10,$11)`,
      [
        updatedBatch.id,
        updatedBatch.item_code,
        updatedBatch.item_name,
        updatedBatch.warehouse_name,
        updatedBatch.batch_no,
        input.qtyChange,
        updatedBatch.qty_available,
        updatedBatch.purchase_cost,
        `ADJ-${updatedBatch.id}`,
        input.reason.trim(),
        createdBy || null,
      ],
    );

    await syncItemMasterStock(client, [updatedBatch.item_code], today);
    return updatedBatch;
  });

  publishTenantEvent(hname, ["pharmacy"]);
  return updated;
}

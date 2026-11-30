import type { PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { tableExists } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDateCompactInTimezone,
  getHospitalTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { resolveConsultationFeeWithClient } from "@/lib/services/consultation-fee.service";

const INVOICE_TABLE = "billing_invoice";
const DISPENSING_TABLE = "pharmacy_dispensing";
const CONSULTATION_TABLE = "doctor_consultation_entry";

async function generateInvoiceNumber(
  client: PoolClient,
  timezone: string,
): Promise<string> {
  const dateStr = getDateCompactInTimezone(timezone);
  const seqRes = await client.query<{ seq: string }>(
    `SELECT nextval('billing_invoice_seq') AS seq`,
  );
  const seq = Number(seqRes.rows[0]?.seq) || 1;
  return `INV-${dateStr}-${String(seq).padStart(4, "0")}`;
}

async function syncRelatedBillingStatus(
  client: PoolClient,
  billingType: string,
  paymentStatus: string,
  tokenNumber: string,
) {
  if (billingType === "Pharmacy") {
    await client.query(
      `UPDATE ${quoteIdentifier(DISPENSING_TABLE)} SET payment_status = $1 WHERE token_number = $2`,
      [paymentStatus, tokenNumber],
    );
  }

  if (billingType === "Consultation") {
    try {
      await client.query(
        `UPDATE ${quoteIdentifier(CONSULTATION_TABLE)} SET billing_status = $1 WHERE token_number = $2`,
        [paymentStatus === "Paid" ? "Billed" : "Unbilled", tokenNumber],
      );
    } catch {
      // Ignore if doctor_consultation_entry table does not exist yet
    }
  }
}

export type BillingListFilters = {
  search?: string | null;
  patientName?: string | null;
  patientPhone?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  limit?: number;
  offset?: number;
};

function clampLimit(val?: number, fallback = 100): number {
  return val && Number.isFinite(val) && val > 0 ? Math.min(Math.floor(val), 500) : fallback;
}

function clampOffset(val?: number): number {
  return val && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
}

export async function getBillingHistory(
  hname: string,
  filters: BillingListFilters,
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  let queryStr = `SELECT * FROM ${quoteIdentifier(INVOICE_TABLE)} WHERE 1=1`;
  const paramsArr: unknown[] = [];
  let nextParam = 1;

  if (filters.search) {
    queryStr += ` AND (LOWER(invoice_number) LIKE LOWER($${nextParam}) OR LOWER(patient_name) LIKE LOWER($${nextParam}) OR patient_phone LIKE $${nextParam} OR LOWER(doctor_name) LIKE LOWER($${nextParam}) OR LOWER(patient_id) LIKE LOWER($${nextParam}))`;
    paramsArr.push(`%${filters.search}%`);
    nextParam++;
  } else if (filters.patientName || filters.patientPhone) {
    queryStr += ` AND (LOWER(patient_name) = LOWER($${nextParam}) OR patient_phone = $${nextParam + 1})`;
    paramsArr.push(filters.patientName || "", filters.patientPhone || "");
    nextParam += 2;
  }

  if (filters.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate)) {
    queryStr += ` AND created_at >= $${nextParam}::date`;
    paramsArr.push(filters.fromDate);
    nextParam++;
  }
  if (filters.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)) {
    queryStr += ` AND created_at < ($${nextParam}::date + INTERVAL '1 day')`;
    paramsArr.push(filters.toDate);
    nextParam++;
  }

  const limit = clampLimit(filters.limit);
  const offset = clampOffset(filters.offset);
  queryStr += ` ORDER BY created_at DESC LIMIT $${nextParam} OFFSET $${nextParam + 1}`;
  paramsArr.push(limit, offset);

  const invoices = await pool.query(queryStr, paramsArr);
  return invoices.rows;
}

export async function checkConsultationFollowUp(
  hname: string,
  patientName: string | null,
  doctor: string | null,
  diagnosis: string | null,
) {
  if (!patientName || !doctor || !diagnosis) {
    throw new ValidationError(
      "patientName, doctor, and diagnosis are required for follow-up check.",
    );
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  if (!(await tableExists(pool, CONSULTATION_TABLE))) {
    return {
      isFollowUp: false,
      originalVisitDate: null,
      pastVisitsCount: 0,
    };
  }

  const pastConsultations = await pool.query(
    `SELECT * FROM ${quoteIdentifier(CONSULTATION_TABLE)}
     WHERE LOWER(patient_details) = LOWER($1)
       AND doctor = $2
       AND LOWER(diagnosis_name) = LOWER($3)
       AND status = 'Completed'
     ORDER BY created_at ASC`,
    [patientName, doctor, diagnosis],
  );

  const isFollowUp = (pastConsultations.rowCount ?? 0) > 0;
  const originalVisit = isFollowUp ? pastConsultations.rows[0] : null;

  return {
    isFollowUp,
    originalVisitDate: originalVisit ? originalVisit.created_at : null,
    pastVisitsCount: pastConsultations.rowCount ?? 0,
  };
}

export async function getPendingBillings(hname: string) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const [hasConsultationTable, hasBedAllocationTable] = await Promise.all([
    tableExists(pool, CONSULTATION_TABLE),
    tableExists(pool, "bed_allocation"),
  ]);

  const [consultationsRes, dispensingsRes, dischargesRes] = await Promise.all([
    hasConsultationTable
      ? pool.query<Record<string, unknown>>(
          `SELECT c.*,
                  a.id AS resolved_appointment_id,
                  a.doctor_id AS appointment_doctor_id,
                  a.patient_id,
                  a.patient_phone,
                  a.patient_type AS visit_type,
                  a.department,
                  TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
                  a.appointment_time,
                  a.consultation_type AS appointment_consultation_type,
                  a.consultation_fee AS appointment_consultation_fee,
                  a.fee_master_id AS appointment_fee_master_id,
                  TO_CHAR((c.created_at AT TIME ZONE $1), 'YYYY-MM-DD') AS consultation_created_date
           FROM ${quoteIdentifier(CONSULTATION_TABLE)} c
           LEFT JOIN appointments a ON (
             (c.token_number ~ '^[0-9]+$' AND a.id = CAST(c.token_number AS BIGINT))
             OR (c.token_number IS NOT NULL AND a.appointment_id_display = c.token_number)
           )
           LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b ON b.token_number = c.token_number AND b.billing_type = 'Consultation'
           WHERE c.status = 'Completed' AND (c.billing_status = 'Unbilled' OR c.billing_status IS NULL) AND b.id IS NULL
           ORDER BY c.created_at DESC`,
          [tz.timezone],
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    pool.query(
      `SELECT d.*,
              COALESCE(NULLIF(d.patient_phone, ''), appt.patient_phone) AS patient_phone,
              appt.patient_id
       FROM ${quoteIdentifier(DISPENSING_TABLE)} d
       LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b ON b.token_number = d.token_number AND b.billing_type = 'Pharmacy'
       LEFT JOIN appointments appt ON appt.id::text = d.token_number::text
       WHERE b.id IS NULL
         AND COALESCE(d.dispense_status, 'Dispensed') NOT IN ('Returned', 'Cancelled')
       ORDER BY d.created_at DESC`,
    ),
    hasBedAllocationTable
      ? pool.query(
          `SELECT ba.*,
                  COALESCE(appt.patient_phone, '') AS patient_phone,
                  COALESCE(bbl.total_amount, 500) AS billing_amount
           FROM bed_allocation ba
           LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b ON (b.patient_id = ba.patient_id OR b.token_number = ba.patient_id) AND b.billing_type = 'Discharge'
           LEFT JOIN (
             SELECT DISTINCT ON (patient_id) patient_id, patient_phone
             FROM appointments
             WHERE patient_id IS NOT NULL
             ORDER BY patient_id, created_at DESC
           ) appt ON appt.patient_id = ba.patient_id
           LEFT JOIN (
             SELECT patient_id, SUM(COALESCE(total_amount, 0)) AS total_amount
             FROM bed_billing_line
             GROUP BY patient_id
           ) bbl ON bbl.patient_id = ba.patient_id
           WHERE b.id IS NULL
           ORDER BY ba.allocated_at DESC`,
        )
      : Promise.resolve({ rows: [] as unknown[] }),
  ]);

  // Resolve effective consultation fee from consultation_fee_master for each unbilled visit
  // using the actual consultation date and consultation type (never blindly using today's date).
  const enrichedConsultations = await Promise.all(
    consultationsRes.rows.map(async (c) => {
      const consultationDate =
        String(c.appointment_date ?? "").trim() ||
        String(c.consultation_created_date ?? "").trim() ||
        todayDate;
      const consultationType =
        String(c.consultation_type ?? "").trim() ||
        String(c.appointment_consultation_type ?? "").trim() ||
        "General Consultation";
      const doctorName = String(c.doctor ?? "").trim();

      const resolved = doctorName
        ? await resolveConsultationFeeWithClient(pool, {
            doctorId: c.appointment_doctor_id as number | null | undefined,
            doctorName,
            consultationType,
            consultationDate,
          })
        : null;

      const existingConsultationAmt = Number(c.consultation_amount ?? 0);
      const existingApptFee = Number(c.appointment_consultation_fee ?? 0);

      let effectiveFee = 0;
      let feeMasterId: number | null = null;
      let pricingSource: "master" | "appointment" | "consultation" | "none" =
        "none";

      if (resolved?.found && resolved.consultationFee !== null) {
        effectiveFee = resolved.consultationFee;
        feeMasterId = resolved.feeMasterId;
        pricingSource = "master";
      } else if (Number.isFinite(existingApptFee) && existingApptFee > 0) {
        effectiveFee = existingApptFee;
        feeMasterId =
          (c.appointment_fee_master_id as number | null | undefined) ?? null;
        pricingSource = "appointment";
      } else if (
        Number.isFinite(existingConsultationAmt) &&
        existingConsultationAmt > 0
      ) {
        effectiveFee = existingConsultationAmt;
        feeMasterId = (c.fee_master_id as number | null | undefined) ?? null;
        pricingSource = "consultation";
      }

      return {
        ...c,
        consultation_type: consultationType,
        consultation_date: consultationDate,
        consultation_amount: effectiveFee,
        fee_master_id: feeMasterId,
        pricing_source: pricingSource,
      };
    }),
  );

  return {
    pendingConsultations: enrichedConsultations,
    pendingDispensings: dispensingsRes.rows,
    pendingDischarges: dischargesRes.rows,
  };
}

export async function listInvoices(
  hname: string,
  options?: string | null | BillingListFilters,
) {
  const filters: BillingListFilters =
    typeof options === "string" || options == null
      ? { search: options }
      : options;

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  let queryStr = `SELECT * FROM ${quoteIdentifier(INVOICE_TABLE)} WHERE 1=1`;
  const paramsArr: unknown[] = [];
  let nextParam = 1;

  if (filters.search) {
    queryStr += ` AND (LOWER(invoice_number) LIKE LOWER($${nextParam}) OR LOWER(patient_name) LIKE LOWER($${nextParam}) OR patient_phone LIKE $${nextParam} OR LOWER(doctor_name) LIKE LOWER($${nextParam}) OR LOWER(patient_id) LIKE LOWER($${nextParam}))`;
    paramsArr.push(`%${filters.search}%`);
    nextParam++;
  }
  if (filters.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate)) {
    queryStr += ` AND created_at >= $${nextParam}::date`;
    paramsArr.push(filters.fromDate);
    nextParam++;
  }
  if (filters.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)) {
    queryStr += ` AND created_at < ($${nextParam}::date + INTERVAL '1 day')`;
    paramsArr.push(filters.toDate);
    nextParam++;
  }

  const limit = clampLimit(filters.limit);
  const offset = clampOffset(filters.offset);
  queryStr += ` ORDER BY created_at DESC LIMIT $${nextParam} OFFSET $${nextParam + 1}`;
  paramsArr.push(limit, offset);

  const result = await pool.query(queryStr, paramsArr);
  return result.rows;
}

export type CreateInvoiceInput = {
  patientName?: string;
  patientPhone?: string;
  tokenNumber?: string;
  billingType?: string;
  subtotal?: number;
  registrationFee?: number;
  taxAmount?: number;
  discountAmount?: number;
  payableAmount?: number;
  paymentStatus?: string;
  paymentMethod?: string;
  transactionId?: string;
  doctorName?: string;
  consultationType?: string;
  consultationFee?: number;
  feeMasterId?: number | null;
  consultationDate?: string;
  details?: unknown;
  remarks?: string;
  patientId?: string;
};

export async function createInvoice(hname: string, body: CreateInvoiceInput) {
  const {
    patientName,
    patientPhone,
    tokenNumber,
    billingType,
    subtotal,
    registrationFee,
    taxAmount,
    discountAmount,
    payableAmount,
    paymentStatus,
    paymentMethod,
    transactionId,
    doctorName,
    consultationType,
    consultationFee,
    feeMasterId,
    consultationDate,
    details,
    remarks,
    patientId,
  } = body;

  if (
    !patientName ||
    !tokenNumber ||
    !billingType ||
    subtotal === undefined ||
    payableAmount === undefined
  ) {
    throw new ValidationError("Missing required billing details.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const resultInvoice = await withTransaction(pool, async (client) => {
    if (billingType === "Consultation") {
      const existingConsInv = await client.query<{ id: number }>(
        `SELECT id FROM ${quoteIdentifier(INVOICE_TABLE)} WHERE token_number = $1 AND billing_type = 'Consultation' LIMIT 1`,
        [tokenNumber],
      );
      if ((existingConsInv.rowCount ?? 0) > 0) {
        throw new ConflictError(
          `A consultation invoice already exists for Token ${tokenNumber}.`,
        );
      }
    }

    if ((discountAmount ?? 0) > 0) {
      const existingDiscountResult = await client.query<{ cnt: string }>(
        `SELECT COUNT(*) as cnt FROM ${quoteIdentifier(INVOICE_TABLE)} WHERE token_number = $1 AND discount_amount > 0`,
        [tokenNumber],
      );
      if (Number(existingDiscountResult.rows[0]?.cnt || 0) > 0) {
        throw new ValidationError(
          `A visit-level discount has already been applied to another invoice for this visit (Token: ${tokenNumber}). To prevent double-discounting, you cannot apply another discount to this invoice.`,
        );
      }
    }

    const invoiceNumber = await generateInvoiceNumber(client, tz.timezone);
    const snapshotFee =
      billingType === "Consultation"
        ? Number(consultationFee ?? subtotal)
        : null;
    const validConsDate =
      consultationDate && /^\d{4}-\d{2}-\d{2}$/.test(consultationDate.trim())
        ? consultationDate.trim()
        : null;

    const result = await client.query(
      `INSERT INTO ${quoteIdentifier(INVOICE_TABLE)} (
         invoice_number, patient_name, patient_phone, token_number, billing_type,
         subtotal, registration_fee, tax_amount, discount_amount, payable_amount,
         payment_status, payment_method, transaction_id, doctor_name, details,
         remarks, patient_id, consultation_type, consultation_fee, fee_master_id, consultation_date
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::date)
       RETURNING *`,
      [
        invoiceNumber,
        patientName,
        patientPhone || null,
        tokenNumber,
        billingType,
        subtotal,
        registrationFee || 0,
        taxAmount || 0,
        discountAmount || 0,
        payableAmount,
        paymentStatus || "Pending",
        paymentMethod || null,
        transactionId || null,
        doctorName || null,
        typeof details === "object" ? JSON.stringify(details) : details || null,
        remarks || null,
        patientId || null,
        billingType === "Consultation"
          ? consultationType || "General Consultation"
          : null,
        snapshotFee,
        billingType === "Consultation" ? feeMasterId ?? null : null,
        billingType === "Consultation" ? validConsDate : null,
      ],
    );

    const newInvoice = result.rows[0];
    await syncRelatedBillingStatus(
      client,
      billingType,
      paymentStatus || "Pending",
      tokenNumber,
    );

    // Freeze snapshot on appointment & consultation entry so historical records reflect billed fee
    if (billingType === "Consultation" && snapshotFee !== null) {
      await client
        .query(
          `UPDATE ${quoteIdentifier(CONSULTATION_TABLE)}
           SET consultation_amount = $1,
               consultation_type = COALESCE($2, consultation_type),
               fee_master_id = COALESCE($3, fee_master_id)
           WHERE token_number = $4`,
          [
            String(snapshotFee),
            consultationType || null,
            feeMasterId ?? null,
            tokenNumber,
          ],
        )
        .catch(() => {});
      await client
        .query(
          `UPDATE appointments
           SET consultation_fee = COALESCE(consultation_fee, $1),
               consultation_type = COALESCE($2, consultation_type),
               fee_master_id = COALESCE(fee_master_id, $3)
           WHERE (id::text = $4 OR appointment_id_display = $4)`,
          [
            snapshotFee,
            consultationType || null,
            feeMasterId ?? null,
            tokenNumber,
          ],
        )
        .catch(() => {});
    }

    return newInvoice;
  });

  publishTenantEvent(hname, ["billing", "consultations", "pharmacy"]);
  return resultInvoice;
}

export async function updateInvoicePayment(
  hname: string,
  body: {
    id?: number;
    paymentStatus?: string;
    paymentMethod?: string;
    transactionId?: string;
  },
) {
  const { id, paymentStatus, paymentMethod, transactionId } = body;
  if (!id || !paymentStatus) {
    throw new ValidationError("Invoice ID and paymentStatus are required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const resultInvoice = await withTransaction(pool, async (client) => {
    const result = await client.query(
      `UPDATE ${quoteIdentifier(INVOICE_TABLE)}
       SET payment_status = $1,
           payment_method = COALESCE($2, payment_method),
           transaction_id = COALESCE($3, transaction_id),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [paymentStatus, paymentMethod || null, transactionId || null, id],
    );

    if (result.rowCount === 0) {
      throw new NotFoundError("Invoice not found.");
    }

    const updatedInvoice = result.rows[0];
    await syncRelatedBillingStatus(
      client,
      updatedInvoice.billing_type,
      paymentStatus,
      updatedInvoice.token_number,
    );

    return updatedInvoice;
  });

  publishTenantEvent(hname, ["billing", "consultations", "pharmacy"]);
  return resultInvoice;
}

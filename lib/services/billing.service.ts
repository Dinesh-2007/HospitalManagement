import type { PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { tableExists } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDateCompactInTimezone,
  getHospitalTimezone,
} from "@/lib/timezone";
import { NotFoundError, ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";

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
  await ensureTenantSchema(pool, hname);

  const [hasConsultationTable, hasBedAllocationTable] = await Promise.all([
    tableExists(pool, CONSULTATION_TABLE),
    tableExists(pool, "bed_allocation"),
  ]);

  const [consultationsRes, dispensingsRes, dischargesRes] = await Promise.all([
    hasConsultationTable
      ? pool.query(
          `SELECT c.*, a.patient_id, a.patient_phone, a.patient_type as visit_type, a.department, a.appointment_date, a.appointment_time
           FROM ${quoteIdentifier(CONSULTATION_TABLE)} c
           LEFT JOIN appointments a ON a.id = (CASE WHEN c.token_number ~ '^[0-9]+$' THEN CAST(c.token_number AS BIGINT) ELSE NULL END)
           LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b ON b.token_number = c.token_number AND b.billing_type = 'Consultation'
           WHERE c.status = 'Completed' AND (c.billing_status = 'Unbilled' OR c.billing_status IS NULL) AND b.id IS NULL
           ORDER BY c.created_at DESC`,
        )
      : Promise.resolve({ rows: [] as unknown[] }),
    pool.query(
      `SELECT d.*,
              COALESCE(NULLIF(d.patient_phone, ''), appt.patient_phone) AS patient_phone,
              appt.patient_id
       FROM ${quoteIdentifier(DISPENSING_TABLE)} d
       LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b ON b.token_number = d.token_number AND b.billing_type = 'Pharmacy'
       LEFT JOIN appointments appt ON appt.id::text = d.token_number::text
       WHERE b.id IS NULL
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

  return {
    pendingConsultations: consultationsRes.rows,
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

    const result = await client.query(
      `INSERT INTO ${quoteIdentifier(INVOICE_TABLE)} (
         invoice_number, patient_name, patient_phone, token_number, billing_type,
         subtotal, registration_fee, tax_amount, discount_amount, payable_amount,
         payment_status, payment_method, transaction_id, doctor_name, details,
         remarks, patient_id
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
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
      ],
    );

    const newInvoice = result.rows[0];
    await syncRelatedBillingStatus(
      client,
      billingType,
      paymentStatus || "Pending",
      tokenNumber,
    );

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

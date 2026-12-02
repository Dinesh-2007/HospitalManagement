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
const PAYMENT_TXN_TABLE = "billing_payment_transactions";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function assertNonNegativeAmount(val: unknown, fieldLabel: string): number {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num) || num < 0) {
    throw new ValidationError(`${fieldLabel} must be a valid non-negative number.`);
  }
  return round2(num);
}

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
  invoiceNumber?: string | null,
) {
  if (billingType === "Pharmacy") {
    const nextPharmacyStatus =
      paymentStatus === "Cancelled" ? "Pending" : paymentStatus;
    await client
      .query(
        `UPDATE ${quoteIdentifier(DISPENSING_TABLE)} SET payment_status = $1 WHERE token_number = $2`,
        [nextPharmacyStatus, tokenNumber],
      )
      .catch(() => {});
  }

  if (billingType === "Consultation") {
    await client
      .query(
        `UPDATE ${quoteIdentifier(CONSULTATION_TABLE)} SET billing_status = $1 WHERE token_number = $2`,
        [paymentStatus === "Paid" ? "Billed" : "Unbilled", tokenNumber],
      )
      .catch(() => {});
  }

  if (
    (billingType === "Discharge" || billingType === "IP Admission") &&
    paymentStatus === "Cancelled" &&
    invoiceNumber
  ) {
    await client
      .query(
        `UPDATE bed_billing_line SET admission_ref = NULL, updated_at = NOW() WHERE admission_ref = $1`,
        [invoiceNumber],
      )
      .catch(() => {});
  }
}

export type BillingListFilters = {
  search?: string | null;
  billingType?: string | null;
  status?: string | null;
  patientName?: string | null;
  patientPhone?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  limit?: number;
  offset?: number;
};

function clampLimit(val?: number, fallback = 100): number {
  return val && Number.isFinite(val) && val > 0
    ? Math.min(Math.floor(val), 500)
    : fallback;
}

function clampOffset(val?: number): number {
  return val && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
}

function appendBillingTypeClause(
  billingType: string | null | undefined,
  paramsArr: unknown[],
  nextParam: number,
): { clause: string; nextParam: number } {
  const clean = billingType?.trim();
  if (!clean) return { clause: "", nextParam };
  if (clean === "Discharge") {
    return {
      clause: ` AND billing_type IN ('Discharge', 'IP Admission')`,
      nextParam,
    };
  }
  paramsArr.push(clean);
  return {
    clause: ` AND billing_type = $${nextParam}`,
    nextParam: nextParam + 1,
  };
}

function appendDateRangeClauses(
  filters: BillingListFilters,
  timezone: string,
  paramsArr: unknown[],
  nextParam: number,
): { clause: string; nextParam: number } {
  let clause = "";
  let idx = nextParam;

  if (filters.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate)) {
    clause += ` AND (created_at AT TIME ZONE $${idx})::date >= $${idx + 1}::date`;
    paramsArr.push(timezone, filters.fromDate);
    idx += 2;
  }
  if (filters.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)) {
    clause += ` AND (created_at AT TIME ZONE $${idx})::date <= $${idx + 1}::date`;
    paramsArr.push(timezone, filters.toDate);
    idx += 2;
  }

  return { clause, nextParam: idx };
}

export async function getBillingHistory(
  hname: string,
  filters: BillingListFilters,
) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  let queryStr = `SELECT * FROM ${quoteIdentifier(INVOICE_TABLE)} WHERE 1=1`;
  const paramsArr: unknown[] = [];
  let nextParam = 1;

  const typePart = appendBillingTypeClause(
    filters.billingType,
    paramsArr,
    nextParam,
  );
  queryStr += typePart.clause;
  nextParam = typePart.nextParam;

  if (filters.status && filters.status.trim()) {
    queryStr += ` AND payment_status = $${nextParam}`;
    paramsArr.push(filters.status.trim());
    nextParam++;
  }

  if (filters.search && filters.search.trim()) {
    queryStr += ` AND (
      LOWER(invoice_number) LIKE LOWER($${nextParam})
      OR LOWER(patient_name) LIKE LOWER($${nextParam})
      OR COALESCE(patient_phone, '') LIKE $${nextParam}
      OR LOWER(COALESCE(doctor_name, '')) LIKE LOWER($${nextParam})
      OR LOWER(COALESCE(patient_id, '')) LIKE LOWER($${nextParam})
      OR LOWER(COALESCE(token_number, '')) LIKE LOWER($${nextParam})
    )`;
    paramsArr.push(`%${filters.search.trim()}%`);
    nextParam++;
  } else if (filters.patientName || filters.patientPhone) {
    queryStr += ` AND (LOWER(patient_name) = LOWER($${nextParam}) OR patient_phone = $${nextParam + 1})`;
    paramsArr.push(filters.patientName || "", filters.patientPhone || "");
    nextParam += 2;
  }

  const datePart = appendDateRangeClauses(
    filters,
    tz.timezone,
    paramsArr,
    nextParam,
  );
  queryStr += datePart.clause;
  nextParam = datePart.nextParam;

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
  excludeConsultationId?: number | null,
  excludeToken?: string | null,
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

  let queryStr = `SELECT id, created_at, token_number
     FROM ${quoteIdentifier(CONSULTATION_TABLE)}
     WHERE LOWER(patient_details) = LOWER($1)
       AND LOWER(doctor) = LOWER($2)
       AND LOWER(diagnosis_name) = LOWER($3)
       AND status = 'Completed'`;
  const paramsArr: unknown[] = [
    patientName.trim(),
    doctor.trim(),
    diagnosis.trim(),
  ];
  let nextParam = 4;

  if (
    excludeConsultationId !== null &&
    excludeConsultationId !== undefined &&
    Number.isFinite(excludeConsultationId) &&
    excludeConsultationId > 0
  ) {
    queryStr += ` AND id <> $${nextParam}`;
    paramsArr.push(excludeConsultationId);
    nextParam++;
  }

  if (excludeToken && excludeToken.trim()) {
    queryStr += ` AND COALESCE(token_number, '') <> $${nextParam}`;
    paramsArr.push(excludeToken.trim());
    nextParam++;
  }

  queryStr += ` ORDER BY created_at ASC`;

  const pastConsultations = await pool.query(queryStr, paramsArr);
  const isFollowUp = (pastConsultations.rowCount ?? 0) > 0;
  const originalVisit = isFollowUp ? pastConsultations.rows[0] : null;

  return {
    isFollowUp,
    originalVisitDate: originalVisit ? originalVisit.created_at : null,
    pastVisitsCount: pastConsultations.rowCount ?? 0,
  };
}

export async function checkVisitDiscount(hname: string, tokenNumber: string | null) {
  const cleanToken = tokenNumber?.trim();
  if (!cleanToken) {
    return {
      hasDiscount: false,
      invoiceNumber: null as string | null,
      billingType: null as string | null,
      discountAmount: 0,
    };
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<{
    invoice_number: string;
    billing_type: string;
    discount_amount: string | number;
  }>(
    `SELECT invoice_number, billing_type, discount_amount
     FROM ${quoteIdentifier(INVOICE_TABLE)}
     WHERE token_number = $1
       AND COALESCE(discount_amount, 0) > 0
       AND payment_status <> 'Cancelled'
     ORDER BY created_at DESC
     LIMIT 1`,
    [cleanToken],
  );

  const existing = res.rows[0];
  if (!existing) {
    return {
      hasDiscount: false,
      invoiceNumber: null as string | null,
      billingType: null as string | null,
      discountAmount: 0,
    };
  }

  return {
    hasDiscount: true,
    invoiceNumber: existing.invoice_number,
    billingType: existing.billing_type,
    discountAmount: Number(existing.discount_amount ?? 0),
  };
}

type PendingBedBillingLine = {
  id: number;
  patient_id: string;
  bed_name: string | null;
  room_name: string | null;
  ward_name: string | null;
  rate_per_day: string | number;
  start_at: string;
  end_at: string | null;
  days_count: number | null;
  total_amount: string | number | null;
  status: string;
  computed_days: number;
  computed_amount: string | number;
};

export async function getPendingBillings(hname: string) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const [hasConsultationTable, hasBedAllocationTable, hasBedBillingLineTable] =
    await Promise.all([
      tableExists(pool, CONSULTATION_TABLE),
      tableExists(pool, "bed_allocation"),
      tableExists(pool, "bed_billing_line"),
    ]);

  const [consultationsRes, dispensingsRes, dischargesRes, openBedLinesRes] =
    await Promise.all([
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
             LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b
               ON b.token_number = c.token_number
              AND b.billing_type = 'Consultation'
              AND b.payment_status <> 'Cancelled'
             WHERE c.status = 'Completed'
               AND (c.billing_status = 'Unbilled' OR c.billing_status IS NULL)
               AND b.id IS NULL
             ORDER BY c.created_at DESC`,
            [tz.timezone],
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      pool.query(
        `SELECT d.*,
                COALESCE(NULLIF(d.patient_phone, ''), appt.patient_phone) AS patient_phone,
                appt.patient_id
         FROM ${quoteIdentifier(DISPENSING_TABLE)} d
         LEFT JOIN ${quoteIdentifier(INVOICE_TABLE)} b
           ON b.token_number = d.token_number
          AND b.billing_type = 'Pharmacy'
          AND b.payment_status <> 'Cancelled'
         LEFT JOIN appointments appt ON appt.id::text = d.token_number::text
         WHERE b.id IS NULL
           AND COALESCE(d.dispense_status, 'Dispensed') NOT IN ('Returned', 'Cancelled')
         ORDER BY d.created_at DESC`,
      ),
      hasBedAllocationTable
        ? pool.query<Record<string, unknown>>(
            `SELECT latest.*,
                    COALESCE(appt.patient_phone, '') AS patient_phone
             FROM (
               SELECT DISTINCT ON (ba.patient_id) ba.*
               FROM bed_allocation ba
               WHERE ba.status IN ('Discharged', 'Active')
                 AND ba.patient_id IS NOT NULL
                 AND ba.patient_id <> ''
               ORDER BY ba.patient_id, ba.allocated_at DESC
             ) latest
             LEFT JOIN (
               SELECT DISTINCT ON (patient_id) patient_id, patient_phone
               FROM appointments
               WHERE patient_id IS NOT NULL
               ORDER BY patient_id, created_at DESC
             ) appt ON appt.patient_id = latest.patient_id
             WHERE NOT EXISTS (
               SELECT 1
               FROM ${quoteIdentifier(INVOICE_TABLE)} b
               WHERE (b.patient_id = latest.patient_id OR b.token_number = latest.patient_id)
                 AND b.billing_type IN ('Discharge', 'IP Admission')
                 AND b.payment_status <> 'Cancelled'
                 AND b.created_at >= latest.allocated_at - INTERVAL '1 minute'
             )
             ORDER BY latest.allocated_at DESC`,
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      hasBedBillingLineTable
        ? pool.query<PendingBedBillingLine>(
            `SELECT id,
                    patient_id,
                    bed_name,
                    room_name,
                    ward_name,
                    COALESCE(rate_per_day, 0) AS rate_per_day,
                    start_at,
                    end_at,
                    days_count,
                    total_amount,
                    status,
                    CASE
                      WHEN status = 'Closed' AND days_count IS NOT NULL THEN days_count
                      ELSE GREATEST(1, CEIL(EXTRACT(EPOCH FROM (COALESCE(end_at, NOW()) - start_at)) / 86400.0))::int
                    END AS computed_days,
                    CASE
                      WHEN status = 'Closed' AND total_amount IS NOT NULL THEN total_amount
                      ELSE COALESCE(rate_per_day, 0) * GREATEST(1, CEIL(EXTRACT(EPOCH FROM (COALESCE(end_at, NOW()) - start_at)) / 86400.0))
                    END AS computed_amount
             FROM bed_billing_line
             WHERE admission_ref IS NULL
             ORDER BY start_at ASC`,
          )
        : Promise.resolve({ rows: [] as PendingBedBillingLine[] }),
    ]);

  // Group unbilled bed_billing_line rows by patient_id
  const bedLinesByPatient = new Map<
    string,
    Array<{
      id: number;
      bedName: string;
      roomName: string;
      wardName: string;
      ratePerDay: number;
      startAt: string;
      endAt: string | null;
      daysCount: number;
      totalAmount: number;
      status: string;
    }>
  >();

  for (const row of openBedLinesRes.rows) {
    const pid = String(row.patient_id ?? "").trim();
    if (!pid) continue;
    const list = bedLinesByPatient.get(pid) ?? [];
    list.push({
      id: row.id,
      bedName: String(row.bed_name ?? "Bed"),
      roomName: String(row.room_name ?? ""),
      wardName: String(row.ward_name ?? ""),
      ratePerDay: round2(Number(row.rate_per_day ?? 0)),
      startAt: row.start_at,
      endAt: row.end_at,
      daysCount: Number(row.computed_days ?? 1),
      totalAmount: round2(Number(row.computed_amount ?? 0)),
      status: String(row.status ?? "Open"),
    });
    bedLinesByPatient.set(pid, list);
  }

  const enrichedDischarges = dischargesRes.rows.map((row) => {
    const pid = String(row.patient_id ?? "").trim();
    const lines = bedLinesByPatient.get(pid) ?? [];
    const totalAmount = round2(
      lines.reduce((acc, item) => acc + item.totalAmount, 0),
    );
    return {
      ...row,
      billing_amount: totalAmount,
      billing_lines: lines,
      stay_status: String(row.status ?? "Active"),
    };
  });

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
    pendingDischarges: enrichedDischarges,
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
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  let queryStr = `SELECT * FROM ${quoteIdentifier(INVOICE_TABLE)} WHERE 1=1`;
  const paramsArr: unknown[] = [];
  let nextParam = 1;

  const typePart = appendBillingTypeClause(
    filters.billingType,
    paramsArr,
    nextParam,
  );
  queryStr += typePart.clause;
  nextParam = typePart.nextParam;

  if (filters.status && filters.status.trim()) {
    queryStr += ` AND payment_status = $${nextParam}`;
    paramsArr.push(filters.status.trim());
    nextParam++;
  }

  if (filters.search && filters.search.trim()) {
    queryStr += ` AND (
      LOWER(invoice_number) LIKE LOWER($${nextParam})
      OR LOWER(patient_name) LIKE LOWER($${nextParam})
      OR COALESCE(patient_phone, '') LIKE $${nextParam}
      OR LOWER(COALESCE(doctor_name, '')) LIKE LOWER($${nextParam})
      OR LOWER(COALESCE(patient_id, '')) LIKE LOWER($${nextParam})
      OR LOWER(COALESCE(token_number, '')) LIKE LOWER($${nextParam})
    )`;
    paramsArr.push(`%${filters.search.trim()}%`);
    nextParam++;
  }

  const datePart = appendDateRangeClauses(
    filters,
    tz.timezone,
    paramsArr,
    nextParam,
  );
  queryStr += datePart.clause;
  nextParam = datePart.nextParam;

  const limit = clampLimit(filters.limit);
  const offset = clampOffset(filters.offset);
  queryStr += ` ORDER BY created_at DESC LIMIT $${nextParam} OFFSET $${nextParam + 1}`;
  paramsArr.push(limit, offset);

  const result = await pool.query(queryStr, paramsArr);
  return result.rows;
}

export type CreateInvoiceInput = {
  patientName?: string;
  patientPhone?: string | null;
  tokenNumber?: string;
  billingType?: string;
  subtotal?: number;
  registrationFee?: number;
  taxAmount?: number;
  discountAmount?: number;
  payableAmount?: number;
  paymentStatus?: string;
  paymentMethod?: string | null;
  transactionId?: string | null;
  doctorName?: string | null;
  consultationType?: string | null;
  consultationFee?: number;
  feeMasterId?: number | null;
  consultationDate?: string | null;
  details?: unknown;
  remarks?: string | null;
  patientId?: string | null;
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
    !patientName?.trim() ||
    !tokenNumber?.trim() ||
    !billingType?.trim() ||
    subtotal === undefined ||
    payableAmount === undefined
  ) {
    throw new ValidationError("Missing required billing details.");
  }

  const cleanSubtotal = assertNonNegativeAmount(subtotal, "Subtotal");
  const cleanRegFee = assertNonNegativeAmount(
    registrationFee ?? 0,
    "Registration / additional fee",
  );
  const cleanTax = assertNonNegativeAmount(taxAmount ?? 0, "Tax amount");
  const cleanDiscount = assertNonNegativeAmount(
    discountAmount ?? 0,
    "Discount amount",
  );
  const cleanPayable = assertNonNegativeAmount(payableAmount, "Payable amount");
  const cleanStatus = paymentStatus || "Pending";

  if (!["Paid", "Pending", "Cancelled"].includes(cleanStatus)) {
    throw new ValidationError("Invalid payment status.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const resultInvoice = await withTransaction(pool, async (client) => {
    // Prevent duplicate active (non-cancelled) invoices for the same token + billing type
    if (
      billingType === "Consultation" ||
      billingType === "Pharmacy" ||
      billingType === "Discharge"
    ) {
      const dupQuery =
        billingType === "Discharge"
          ? `SELECT invoice_number FROM ${quoteIdentifier(INVOICE_TABLE)}
             WHERE token_number = $1
               AND billing_type IN ('Discharge', 'IP Admission')
               AND payment_status <> 'Cancelled'
               AND created_at >= NOW() - INTERVAL '30 days'
             LIMIT 1`
          : `SELECT invoice_number FROM ${quoteIdentifier(INVOICE_TABLE)}
             WHERE token_number = $1
               AND billing_type = $2
               AND payment_status <> 'Cancelled'
             LIMIT 1`;
      const dupParams =
        billingType === "Discharge"
          ? [tokenNumber.trim()]
          : [tokenNumber.trim(), billingType];
      const existingInv = await client.query<{ invoice_number: string }>(
        dupQuery,
        dupParams,
      );
      if ((existingInv.rowCount ?? 0) > 0) {
        throw new ConflictError(
          `A ${billingType.toLowerCase()} invoice (${existingInv.rows[0].invoice_number}) already exists for Token ${tokenNumber}.`,
        );
      }
    }

    if (cleanDiscount > 0) {
      const existingDiscountResult = await client.query<{
        invoice_number: string;
        billing_type: string;
      }>(
        `SELECT invoice_number, billing_type
         FROM ${quoteIdentifier(INVOICE_TABLE)}
         WHERE token_number = $1
           AND COALESCE(discount_amount, 0) > 0
           AND payment_status <> 'Cancelled'
         LIMIT 1`,
        [tokenNumber.trim()],
      );
      if ((existingDiscountResult.rowCount ?? 0) > 0) {
        const dup = existingDiscountResult.rows[0];
        throw new ValidationError(
          `A visit-level discount has already been applied on ${dup.billing_type} invoice ${dup.invoice_number} for Token ${tokenNumber}. To prevent double-discounting, remove the discount before saving.`,
        );
      }
    }

    const invoiceNumber = await generateInvoiceNumber(client, tz.timezone);
    const snapshotFee =
      billingType === "Consultation"
        ? assertNonNegativeAmount(consultationFee ?? cleanSubtotal, "Consultation fee")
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
        patientName.trim(),
        patientPhone?.trim() || null,
        tokenNumber.trim(),
        billingType.trim(),
        cleanSubtotal,
        cleanRegFee,
        cleanTax,
        cleanDiscount,
        cleanPayable,
        cleanStatus,
        cleanStatus === "Paid" ? paymentMethod?.trim() || "Cash" : null,
        cleanStatus === "Paid" ? transactionId?.trim() || null : null,
        doctorName?.trim() || null,
        typeof details === "object" && details !== null
          ? JSON.stringify(details)
          : details || null,
        remarks?.trim() || null,
        patientId?.trim() || null,
        billingType === "Consultation"
          ? consultationType?.trim() || "General Consultation"
          : null,
        snapshotFee,
        billingType === "Consultation" ? feeMasterId ?? null : null,
        billingType === "Consultation" ? validConsDate : null,
      ],
    );

    const newInvoice = result.rows[0];
    if (cleanStatus === "Paid" && cleanPayable > 0) {
      await client.query(
        `INSERT INTO ${quoteIdentifier(PAYMENT_TXN_TABLE)} (
           invoice_id, invoice_number, transaction_type, amount, payment_method, transaction_ref, transacted_at
         )
         VALUES ($1, $2, 'Payment', $3, $4, $5, NOW())`,
        [
          newInvoice.id,
          invoiceNumber,
          cleanPayable,
          paymentMethod?.trim() || "Cash",
          transactionId?.trim() || null,
        ],
      );
    }

    await syncRelatedBillingStatus(
      client,
      billingType,
      cleanStatus,
      tokenNumber.trim(),
      invoiceNumber,
    );

    if (billingType === "Discharge" && patientId?.trim()) {
      await client
        .query(
          `UPDATE bed_billing_line
           SET admission_ref = $1, updated_at = NOW()
           WHERE patient_id = $2 AND status = 'Closed' AND admission_ref IS NULL`,
          [invoiceNumber, patientId.trim()],
        )
        .catch(() => {});
    }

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
            tokenNumber.trim(),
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
            tokenNumber.trim(),
          ],
        )
        .catch(() => {});
    }

    return newInvoice;
  });

  publishTenantEvent(
    hname,
    billingType === "Discharge"
      ? ["billing", "infrastructure"]
      : ["billing", "consultations", "pharmacy"],
  );
  return resultInvoice;
}

export async function updateInvoicePayment(
  hname: string,
  body: {
    id?: number;
    paymentStatus?: string;
    paymentMethod?: string | null;
    transactionId?: string | null;
  },
) {
  const { id, paymentStatus, paymentMethod, transactionId } = body;
  if (!id || !paymentStatus) {
    throw new ValidationError("Invoice ID and paymentStatus are required.");
  }

  if (!["Paid", "Pending", "Cancelled"].includes(paymentStatus)) {
    throw new ValidationError("Invalid paymentStatus value.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const resultInvoice = await withTransaction(pool, async (client) => {
    const existingRes = await client.query<{
      id: number;
      invoice_number: string;
      billing_type: string;
      token_number: string;
      payment_status: string;
      payable_amount: string | number;
    }>(
      `SELECT id, invoice_number, billing_type, token_number, payment_status, payable_amount
       FROM ${quoteIdentifier(INVOICE_TABLE)}
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );

    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError("Invoice not found.");
    }

    if (existing.payment_status === "Paid") {
      throw new ConflictError(
        `Invoice ${existing.invoice_number} is already marked Paid and cannot be modified.`,
      );
    }

    if (existing.payment_status === "Cancelled") {
      throw new ConflictError(
        `Invoice ${existing.invoice_number} is already Cancelled and cannot be modified.`,
      );
    }

    const result = await client.query(
      `UPDATE ${quoteIdentifier(INVOICE_TABLE)}
       SET payment_status = $1,
           payment_method = CASE WHEN $1 = 'Paid' THEN COALESCE($2, payment_method, 'Cash') ELSE payment_method END,
           transaction_id = CASE WHEN $1 = 'Paid' THEN COALESCE($3, transaction_id) ELSE transaction_id END,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [paymentStatus, paymentMethod?.trim() || null, transactionId?.trim() || null, id],
    );

    const updatedInvoice = result.rows[0];
    if (paymentStatus === "Paid") {
      const paidAmt = round2(Number(existing.payable_amount ?? 0));
      if (paidAmt > 0) {
        await client.query(
          `INSERT INTO ${quoteIdentifier(PAYMENT_TXN_TABLE)} (
             invoice_id, invoice_number, transaction_type, amount, payment_method, transaction_ref, transacted_at
           )
           VALUES ($1, $2, 'Payment', $3, $4, $5, NOW())`,
          [
            existing.id,
            existing.invoice_number,
            paidAmt,
            paymentMethod?.trim() || "Cash",
            transactionId?.trim() || null,
          ],
        );
      }
    }

    await syncRelatedBillingStatus(
      client,
      updatedInvoice.billing_type,
      paymentStatus,
      updatedInvoice.token_number,
      updatedInvoice.invoice_number,
    );

    return updatedInvoice;
  });

  publishTenantEvent(hname, [
    "billing",
    "consultations",
    "pharmacy",
    "infrastructure",
  ]);
  return resultInvoice;
}

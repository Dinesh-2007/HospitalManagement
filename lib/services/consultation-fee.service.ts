import type { Pool, PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { tableExists } from "@/lib/db/helpers";
import { ensureTenantSchema } from "@/lib/db/schema";
import { quoteIdentifier } from "@/lib/master-form-table";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import { NotFoundError, ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";

const DOCTOR_TABLE = "consultant_doctor_master";
const FEE_TABLE = "consultation_fee_master";
const BILLING_TABLE = "billing_invoice";

export const STANDARD_CONSULTATION_TYPES = [
  "General Consultation",
  "Follow-up",
  "Specialist Consultation",
  "Emergency Consultation",
  "Walk-in Consultation",
  "Online Consultation",
] as const;

export type EffectiveFeeStatus = "Active" | "Scheduled" | "Expired" | "Inactive";

export type DoctorMasterOption = {
  id: number;
  code: string;
  name: string;
  department: string;
  specialization: string;
};

export type ConsultationFeeRecord = {
  id: number;
  doctor_id: number;
  doctor_code: string;
  doctor_name: string;
  department: string;
  consultation_type: string;
  consultation_fee: number;
  active_from: string;
  inactive_from: string | null;
  stored_status: string;
  status: EffectiveFeeStatus;
  remarks: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  billed_count: number;
};

export type ConsultationFeeListFilters = {
  search?: string | null;
  department?: string | null;
  status?: string | null;
  effectiveDate?: string | null;
  doctorId?: number | null;
  consultationType?: string | null;
  sortBy?: string | null;
  sortDir?: string | null;
  page?: number;
  pageSize?: number;
};

export type ConsultationFeeSaveInput = {
  id?: number;
  doctorId?: number | string;
  consultationType?: string;
  consultationFee?: number | string;
  activeFrom?: string;
  inactiveFrom?: string | null;
  status?: string;
  remarks?: string | null;
  supersedeOpenEnded?: boolean;
};

export type ResolvedConsultationFee = {
  found: boolean;
  feeMasterId: number | null;
  doctorId: number | null;
  doctorCode: string | null;
  doctorName: string | null;
  department: string | null;
  consultationType: string;
  consultationDate: string;
  consultationFee: number | null;
  activeFrom: string | null;
  inactiveFrom: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function normalizeDateStr(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(value).trim();
  const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

export function computeEffectiveFeeStatus(
  storedStatus: string | null | undefined,
  activeFrom: string,
  inactiveFrom: string | null,
  todayDate: string,
): EffectiveFeeStatus {
  if (String(storedStatus ?? "").trim().toLowerCase() === "inactive") {
    return "Inactive";
  }
  if (todayDate < activeFrom) {
    return "Scheduled";
  }
  if (inactiveFrom && todayDate >= inactiveFrom) {
    return "Expired";
  }
  return "Active";
}

function rangesOverlap(
  aStart: string,
  aEnd: string | null,
  bStart: string,
  bEnd: string | null,
): boolean {
  const aBeforeBEnd = bEnd === null || aStart < bEnd;
  const bBeforeAEnd = aEnd === null || bStart < aEnd;
  return aBeforeBEnd && bBeforeAEnd;
}

function formatDateDdMmYyyy(isoDate: string | null): string {
  if (!isoDate || !DATE_RE.test(isoDate)) return "No end date";
  const [y, m, d] = isoDate.split("-");
  return `${d}-${m}-${y}`;
}

function readDoctorField(
  row: Record<string, unknown>,
  keys: string[],
): string {
  for (const k of keys) {
    const val = row[k];
    if (val !== null && val !== undefined && String(val).trim().length > 0) {
      return String(val).trim();
    }
  }
  return "";
}

export async function getConsultationFeeDoctors(
  hname: string,
): Promise<DoctorMasterOption[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  if (!(await tableExists(pool, DOCTOR_TABLE))) {
    return [];
  }

  const res = await pool.query<Record<string, unknown>>(
    `SELECT * FROM ${quoteIdentifier(DOCTOR_TABLE)} ORDER BY id ASC`,
  );

  return res.rows
    .map((row): DoctorMasterOption | null => {
      const id = Number(row.id);
      const name = readDoctorField(row, [
        "doctor_consultant_name",
        "doctorConsultantName",
        "consultant_doctor_name",
        "name",
      ]);
      if (!Number.isInteger(id) || id <= 0 || !name) return null;
      const code = readDoctorField(row, ["code", "doctor_code", "doctorCode"]);
      const department = readDoctorField(row, [
        "clinic",
        "department",
        "department_type",
        "departmentType",
      ]);
      const specialization = readDoctorField(row, ["specialization"]);
      return {
        id,
        code: code || `DOC-${String(id).padStart(3, "0")}`,
        name,
        department,
        specialization,
      };
    })
    .filter((d): d is DoctorMasterOption => d !== null);
}

type RawFeeJoinedRow = {
  id: number | string;
  doctor_id: number | string;
  doctor_code: string | null;
  doctor_name: string | null;
  department: string | null;
  consultation_type: string;
  consultation_fee: string | number;
  active_from: string;
  inactive_from: string | null;
  status: string;
  remarks: string | null;
  created_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  billed_count?: number | string | null;
};

function mapFeeRow(
  row: RawFeeJoinedRow,
  todayDate: string,
): ConsultationFeeRecord {
  const id = Number(row.id);
  const doctorId = Number(row.doctor_id);
  const activeFrom = normalizeDateStr(row.active_from);
  const inactiveFrom = row.inactive_from
    ? normalizeDateStr(row.inactive_from) || null
    : null;
  const storedStatus = String(row.status || "Active").trim();

  return {
    id,
    doctor_id: doctorId,
    doctor_code:
      String(row.doctor_code ?? "").trim() ||
      `DOC-${String(doctorId).padStart(3, "0")}`,
    doctor_name: String(row.doctor_name ?? "").trim() || "Unknown Doctor",
    department: String(row.department ?? "").trim(),
    consultation_type: String(row.consultation_type ?? "").trim(),
    consultation_fee: Number(row.consultation_fee ?? 0),
    active_from: activeFrom,
    inactive_from: inactiveFrom,
    stored_status: storedStatus,
    status: computeEffectiveFeeStatus(
      storedStatus,
      activeFrom,
      inactiveFrom,
      todayDate,
    ),
    remarks: row.remarks ? String(row.remarks) : null,
    created_by: row.created_by ? String(row.created_by) : null,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? ""),
    updated_at:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at ?? ""),
    billed_count: Number(row.billed_count ?? 0) || 0,
  };
}

export async function listConsultationFees(
  hname: string,
  filters: ConsultationFeeListFilters = {},
) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const hasBilling = await tableExists(pool, BILLING_TABLE);
  const billedSubquery = hasBilling
    ? `LEFT JOIN (
         SELECT fee_master_id, COUNT(*)::int AS billed_count
         FROM ${quoteIdentifier(BILLING_TABLE)}
         WHERE fee_master_id IS NOT NULL
         GROUP BY fee_master_id
       ) b ON b.fee_master_id = cfm.id`
    : "";
  const billedSelect = hasBilling
    ? "COALESCE(b.billed_count, 0) AS billed_count"
    : "0::int AS billed_count";

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters.doctorId && Number.isInteger(filters.doctorId) && filters.doctorId > 0) {
    params.push(filters.doctorId);
    whereClauses.push(`cfm.doctor_id = $${params.length}`);
  }

  if (filters.consultationType && filters.consultationType.trim()) {
    params.push(filters.consultationType.trim());
    whereClauses.push(
      `LOWER(TRIM(cfm.consultation_type)) = LOWER(TRIM($${params.length}))`,
    );
  }

  if (filters.department && filters.department.trim() && filters.department !== "All") {
    params.push(filters.department.trim());
    whereClauses.push(
      `LOWER(TRIM(COALESCE(d.clinic, ''))) = LOWER(TRIM($${params.length}))`,
    );
  }

  if (filters.search && filters.search.trim()) {
    params.push(`%${filters.search.trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    whereClauses.push(
      `(LOWER(COALESCE(d.doctor_consultant_name, '')) LIKE ${p}
        OR LOWER(COALESCE(d.code, '')) LIKE ${p}
        OR LOWER(COALESCE(cfm.consultation_type, '')) LIKE ${p})`,
    );
  }

  if (filters.effectiveDate && isValidIsoDate(filters.effectiveDate.trim())) {
    params.push(filters.effectiveDate.trim());
    const p = `$${params.length}`;
    whereClauses.push(
      `cfm.status <> 'Inactive' AND cfm.active_from <= ${p}::date AND (cfm.inactive_from IS NULL OR ${p}::date < cfm.inactive_from)`,
    );
  }

  const sortDirSql =
    String(filters.sortDir ?? "desc").toLowerCase() === "asc" ? "ASC" : "DESC";
  let orderSql = `cfm.active_from ${sortDirSql}, cfm.id ${sortDirSql}`;
  switch (filters.sortBy) {
    case "consultation_fee":
    case "fee":
      orderSql = `cfm.consultation_fee ${sortDirSql}, cfm.active_from DESC, cfm.id DESC`;
      break;
    case "inactive_from":
      orderSql = `cfm.inactive_from ${sortDirSql} NULLS LAST, cfm.active_from DESC`;
      break;
    case "created_at":
      orderSql = `cfm.created_at ${sortDirSql}, cfm.id ${sortDirSql}`;
      break;
    case "id":
      orderSql = `cfm.id ${sortDirSql}`;
      break;
    case "active_from":
    default:
      orderSql = `cfm.active_from ${sortDirSql}, cfm.id ${sortDirSql}`;
      break;
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const res = await pool.query<RawFeeJoinedRow>(
    `
      SELECT
        cfm.id,
        cfm.doctor_id,
        d.code AS doctor_code,
        d.doctor_consultant_name AS doctor_name,
        COALESCE(NULLIF(TRIM(d.clinic), ''), '') AS department,
        cfm.consultation_type,
        cfm.consultation_fee,
        TO_CHAR(cfm.active_from, 'YYYY-MM-DD') AS active_from,
        TO_CHAR(cfm.inactive_from, 'YYYY-MM-DD') AS inactive_from,
        cfm.status,
        cfm.remarks,
        cfm.created_by,
        cfm.created_at,
        cfm.updated_at,
        ${billedSelect}
      FROM ${quoteIdentifier(FEE_TABLE)} cfm
      JOIN ${quoteIdentifier(DOCTOR_TABLE)} d ON d.id = cfm.doctor_id
      ${billedSubquery}
      ${whereSql}
      ORDER BY ${orderSql}
    `,
    params,
  );

  let mapped = res.rows.map((row) => mapFeeRow(row, todayDate));

  // Status filter is applied after computing automatic effective status
  // (Active / Scheduled / Expired / Inactive) against hospital todayDate.
  if (
    filters.status &&
    filters.status.trim() &&
    filters.status.trim().toLowerCase() !== "all"
  ) {
    const targetStatus = filters.status.trim().toLowerCase();
    mapped = mapped.filter((r) => r.status.toLowerCase() === targetStatus);
  }

  const total = mapped.length;
  const pageSize =
    filters.pageSize && Number.isFinite(filters.pageSize) && filters.pageSize > 0
      ? Math.min(Math.floor(filters.pageSize), 200)
      : 10;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page =
    filters.page && Number.isFinite(filters.page) && filters.page > 0
      ? Math.min(Math.floor(filters.page), totalPages)
      : 1;
  const startIdx = (page - 1) * pageSize;
  const pagedRows = mapped.slice(startIdx, startIdx + pageSize);

  const distinctConsultationTypes = Array.from(
    new Set([
      ...STANDARD_CONSULTATION_TYPES,
      ...mapped.map((r) => r.consultation_type).filter(Boolean),
    ]),
  );

  return {
    rows: pagedRows,
    allMatchingCount: total,
    total,
    page,
    pageSize,
    totalPages,
    todayDate,
    consultationTypes: distinctConsultationTypes,
  };
}

async function fetchSingleFeeRecord(
  db: Pool | PoolClient,
  id: number,
  todayDate: string,
): Promise<ConsultationFeeRecord> {
  const hasBilling = await tableExists(db, BILLING_TABLE);
  const billedSubquery = hasBilling
    ? `LEFT JOIN (
         SELECT fee_master_id, COUNT(*)::int AS billed_count
         FROM ${quoteIdentifier(BILLING_TABLE)}
         WHERE fee_master_id IS NOT NULL
         GROUP BY fee_master_id
       ) b ON b.fee_master_id = cfm.id`
    : "";
  const billedSelect = hasBilling
    ? "COALESCE(b.billed_count, 0) AS billed_count"
    : "0::int AS billed_count";

  const res = await db.query<RawFeeJoinedRow>(
    `
      SELECT
        cfm.id,
        cfm.doctor_id,
        d.code AS doctor_code,
        d.doctor_consultant_name AS doctor_name,
        COALESCE(NULLIF(TRIM(d.clinic), ''), '') AS department,
        cfm.consultation_type,
        cfm.consultation_fee,
        TO_CHAR(cfm.active_from, 'YYYY-MM-DD') AS active_from,
        TO_CHAR(cfm.inactive_from, 'YYYY-MM-DD') AS inactive_from,
        cfm.status,
        cfm.remarks,
        cfm.created_by,
        cfm.created_at,
        cfm.updated_at,
        ${billedSelect}
      FROM ${quoteIdentifier(FEE_TABLE)} cfm
      JOIN ${quoteIdentifier(DOCTOR_TABLE)} d ON d.id = cfm.doctor_id
      ${billedSubquery}
      WHERE cfm.id = $1
      LIMIT 1
    `,
    [id],
  );

  if (!res.rows[0]) {
    throw new NotFoundError("Consultation fee record not found.");
  }

  return mapFeeRow(res.rows[0], todayDate);
}

function validateFeeInput(input: ConsultationFeeSaveInput) {
  const doctorId = Number(input.doctorId);
  if (!Number.isInteger(doctorId) || doctorId <= 0) {
    throw new ValidationError("Doctor selection is mandatory.");
  }

  const consultationType = String(input.consultationType ?? "").trim();
  if (!consultationType) {
    throw new ValidationError("Consultation Type is mandatory.");
  }

  const consultationFee = Number(input.consultationFee);
  if (!Number.isFinite(consultationFee) || consultationFee <= 0) {
    throw new ValidationError("Consultation fee must be greater than zero.");
  }
  const roundedFee = Number(consultationFee.toFixed(2));

  const activeFrom = String(input.activeFrom ?? "").trim();
  if (!activeFrom || !isValidIsoDate(activeFrom)) {
    throw new ValidationError("Active From date is mandatory (YYYY-MM-DD).");
  }

  const rawInactive = String(input.inactiveFrom ?? "").trim();
  const inactiveFrom = rawInactive ? rawInactive : null;
  if (inactiveFrom !== null) {
    if (!isValidIsoDate(inactiveFrom)) {
      throw new ValidationError("Inactive From must be a valid date (YYYY-MM-DD).");
    }
    if (inactiveFrom <= activeFrom) {
      throw new ValidationError(
        "Inactive From date must be later than Active From date.",
      );
    }
  }

  const rawStatus = String(input.status ?? "Active").trim();
  const storedStatus =
    rawStatus.toLowerCase() === "inactive" ? "Inactive" : "Active";

  const remarks = input.remarks ? String(input.remarks).trim() : null;

  return {
    doctorId,
    consultationType,
    consultationFee: roundedFee,
    activeFrom,
    inactiveFrom,
    storedStatus,
    remarks,
    supersedeOpenEnded: Boolean(input.supersedeOpenEnded),
  };
}

async function checkAndHandleOverlaps(
  client: PoolClient,
  params: {
    excludeId?: number;
    doctorId: number;
    consultationType: string;
    activeFrom: string;
    inactiveFrom: string | null;
    storedStatus: string;
    supersedeOpenEnded: boolean;
  },
): Promise<{ supersededId: number | null }> {
  // Lock doctor row to serialize concurrent fee updates for the same doctor
  const docRes = await client.query<{ id: number; doctor_consultant_name: string | null }>(
    `SELECT id, doctor_consultant_name FROM ${quoteIdentifier(DOCTOR_TABLE)} WHERE id = $1 FOR UPDATE`,
    [params.doctorId],
  );
  if (docRes.rowCount === 0) {
    throw new NotFoundError("Selected doctor record does not exist.");
  }

  if (params.storedStatus === "Inactive") {
    return { supersededId: null };
  }

  const existingRes = await client.query<{
    id: number;
    consultation_fee: string | number;
    active_from: string;
    inactive_from: string | null;
    status: string;
  }>(
    `
      SELECT
        id,
        consultation_fee,
        TO_CHAR(active_from, 'YYYY-MM-DD') AS active_from,
        TO_CHAR(inactive_from, 'YYYY-MM-DD') AS inactive_from,
        status
      FROM ${quoteIdentifier(FEE_TABLE)}
      WHERE doctor_id = $1
        AND LOWER(TRIM(consultation_type)) = LOWER(TRIM($2))
        AND status <> 'Inactive'
        ${params.excludeId ? "AND id <> $3" : ""}
      ORDER BY active_from ASC, id ASC
      FOR UPDATE
    `,
    params.excludeId
      ? [params.doctorId, params.consultationType, params.excludeId]
      : [params.doctorId, params.consultationType],
  );

  const conflicts = existingRes.rows.filter((row) =>
    rangesOverlap(
      params.activeFrom,
      params.inactiveFrom,
      row.active_from,
      row.inactive_from,
    ),
  );

  if (conflicts.length === 0) {
    return { supersededId: null };
  }

  // If exactly one open-ended conflict exists starting strictly earlier than activeFrom
  // and supersedeOpenEnded is explicitly enabled, close that record on activeFrom
  // (half-open interval [existing.active_from, activeFrom) leaves zero overlap and zero gap).
  if (
    params.supersedeOpenEnded &&
    conflicts.length === 1 &&
    conflicts[0].inactive_from === null &&
    conflicts[0].active_from < params.activeFrom
  ) {
    const target = conflicts[0];
    await client.query(
      `UPDATE ${quoteIdentifier(FEE_TABLE)}
       SET inactive_from = $1::date, updated_at = NOW()
       WHERE id = $2`,
      [params.activeFrom, target.id],
    );
    return { supersededId: Number(target.id) };
  }

  const c = conflicts[0];
  const rangeLabel = `${formatDateDdMmYyyy(c.active_from)} to ${formatDateDdMmYyyy(c.inactive_from)}`;
  const openEndedHint =
    conflicts.length === 1 &&
    c.inactive_from === null &&
    c.active_from < params.activeFrom
      ? " You can end the existing open-ended pricing record on the new Active From date or enable supersede."
      : "";

  throw new ValidationError(
    `Overlapping or conflicting effective date range for ${params.consultationType}: conflicts with record #${c.id} (₹${Number(c.consultation_fee).toFixed(2)}, ${rangeLabel}).${openEndedHint}`,
  );
}

export async function createConsultationFee(
  hname: string,
  input: ConsultationFeeSaveInput,
  createdBy: string,
) {
  const validated = validateFeeInput(input);
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const result = await withTransaction(pool, async (client) => {
    const { supersededId } = await checkAndHandleOverlaps(client, validated);

    const inserted = await client.query<{ id: number }>(
      `
        INSERT INTO ${quoteIdentifier(FEE_TABLE)} (
          doctor_id, consultation_type, consultation_fee, active_from,
          inactive_from, status, remarks, created_by
        )
        VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8)
        RETURNING id
      `,
      [
        validated.doctorId,
        validated.consultationType,
        validated.consultationFee,
        validated.activeFrom,
        validated.inactiveFrom,
        validated.storedStatus,
        validated.remarks,
        createdBy || "system",
      ],
    );

    const row = await fetchSingleFeeRecord(
      client,
      Number(inserted.rows[0].id),
      todayDate,
    );
    return { row, supersededId };
  });

  publishTenantEvent(hname, ["consultation_fees", "appointments"]);
  return result;
}

export async function updateConsultationFee(
  hname: string,
  input: ConsultationFeeSaveInput,
) {
  const id = Number(input.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("A valid pricing record ID is required.");
  }

  const validated = validateFeeInput(input);
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const result = await withTransaction(pool, async (client) => {
    const currentRes = await client.query<{ id: number }>(
      `SELECT id FROM ${quoteIdentifier(FEE_TABLE)} WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (currentRes.rowCount === 0) {
      throw new NotFoundError("Consultation fee record not found.");
    }

    const { supersededId } = await checkAndHandleOverlaps(client, {
      ...validated,
      excludeId: id,
    });

    await client.query(
      `
        UPDATE ${quoteIdentifier(FEE_TABLE)}
        SET doctor_id = $1,
            consultation_type = $2,
            consultation_fee = $3,
            active_from = $4::date,
            inactive_from = $5::date,
            status = $6,
            remarks = $7,
            updated_at = NOW()
        WHERE id = $8
      `,
      [
        validated.doctorId,
        validated.consultationType,
        validated.consultationFee,
        validated.activeFrom,
        validated.inactiveFrom,
        validated.storedStatus,
        validated.remarks,
        id,
      ],
    );

    // Count historical billed invoices that snapshot-referenced this fee record.
    // Those historical billing_invoice rows remain untouched (immutable snapshot).
    let billedInvoicesPreserved = 0;
    if (await tableExists(client, BILLING_TABLE)) {
      const billedRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM ${quoteIdentifier(BILLING_TABLE)} WHERE fee_master_id = $1`,
        [id],
      );
      billedInvoicesPreserved = Number(billedRes.rows[0]?.cnt ?? 0);
    }

    const row = await fetchSingleFeeRecord(client, id, todayDate);
    return { row, supersededId, billedInvoicesPreserved };
  });

  publishTenantEvent(hname, ["consultation_fees", "appointments"]);
  return result;
}

export async function toggleConsultationFeeStatus(
  hname: string,
  id: number,
  targetStatus: "Active" | "Inactive",
) {
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("A valid pricing record ID is required.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const row = await withTransaction(pool, async (client) => {
    const existingRes = await client.query<{
      id: number;
      doctor_id: number;
      consultation_type: string;
      active_from: string;
      inactive_from: string | null;
      status: string;
    }>(
      `
        SELECT id, doctor_id, consultation_type,
               TO_CHAR(active_from, 'YYYY-MM-DD') AS active_from,
               TO_CHAR(inactive_from, 'YYYY-MM-DD') AS inactive_from,
               status
        FROM ${quoteIdentifier(FEE_TABLE)}
        WHERE id = $1
        FOR UPDATE
      `,
      [id],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError("Consultation fee record not found.");
    }

    if (targetStatus === "Active") {
      await checkAndHandleOverlaps(client, {
        excludeId: id,
        doctorId: Number(existing.doctor_id),
        consultationType: existing.consultation_type,
        activeFrom: existing.active_from,
        inactiveFrom: existing.inactive_from,
        storedStatus: "Active",
        supersedeOpenEnded: false,
      });
    }

    await client.query(
      `UPDATE ${quoteIdentifier(FEE_TABLE)} SET status = $1, updated_at = NOW() WHERE id = $2`,
      [targetStatus, id],
    );

    return fetchSingleFeeRecord(client, id, todayDate);
  });

  publishTenantEvent(hname, ["consultation_fees", "appointments"]);
  return row;
}

async function resolveDoctorMasterRow(
  db: Pool | PoolClient,
  params: {
    doctorId?: number | string | null;
    doctorCode?: string | null;
    doctorName?: string | null;
  },
): Promise<{ id: number; code: string; name: string; department: string } | null> {
  if (!(await tableExists(db, DOCTOR_TABLE))) {
    return null;
  }

  const numericId = Number(params.doctorId ?? 0);
  if (Number.isInteger(numericId) && numericId > 0) {
    const byId = await db.query<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier(DOCTOR_TABLE)} WHERE id = $1 LIMIT 1`,
      [numericId],
    );
    if (byId.rows[0]) {
      const r = byId.rows[0];
      return {
        id: Number(r.id),
        code: readDoctorField(r, ["code", "doctor_code", "doctorCode"]),
        name: readDoctorField(r, ["doctor_consultant_name", "doctorConsultantName", "name"]),
        department: readDoctorField(r, ["clinic", "department"]),
      };
    }
  }

  const doctorCode = String(params.doctorCode ?? "").trim();
  if (doctorCode) {
    const byCode = await db.query<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier(DOCTOR_TABLE)} WHERE LOWER(TRIM(COALESCE(code, ''))) = LOWER(TRIM($1)) LIMIT 1`,
      [doctorCode],
    );
    if (byCode.rows[0]) {
      const r = byCode.rows[0];
      return {
        id: Number(r.id),
        code: readDoctorField(r, ["code", "doctor_code", "doctorCode"]),
        name: readDoctorField(r, ["doctor_consultant_name", "doctorConsultantName", "name"]),
        department: readDoctorField(r, ["clinic", "department"]),
      };
    }
  }

  const doctorName = String(params.doctorName ?? "").trim();
  if (doctorName) {
    const cleanName = doctorName.replace(/^dr\.?\s*/i, "").trim();
    const byName = await db.query<Record<string, unknown>>(
      `
        SELECT *
        FROM ${quoteIdentifier(DOCTOR_TABLE)}
        WHERE LOWER(TRIM(COALESCE(doctor_consultant_name, ''))) = LOWER(TRIM($1))
           OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(doctor_consultant_name, '')), '^dr\\.?\\s*', '', 'i')) = LOWER($2)
           OR LOWER(TRIM(COALESCE(code, ''))) = LOWER(TRIM($1))
        ORDER BY id DESC
        LIMIT 1
      `,
      [doctorName, cleanName],
    );
    if (byName.rows[0]) {
      const r = byName.rows[0];
      return {
        id: Number(r.id),
        code: readDoctorField(r, ["code", "doctor_code", "doctorCode"]),
        name: readDoctorField(r, ["doctor_consultant_name", "doctorConsultantName", "name"]),
        department: readDoctorField(r, ["clinic", "department"]),
      };
    }
  }

  return null;
}

/**
 * Automatic Effective-Date Pricing Engine (transactional / PoolClient compatible).
 *
 * Uses half-open interval rule:
 *   active_from <= consultation_date < inactive_from (or inactive_from IS NULL)
 */
export async function resolveConsultationFeeWithClient(
  db: Pool | PoolClient,
  params: {
    doctorId?: number | string | null;
    doctorCode?: string | null;
    doctorName?: string | null;
    consultationType?: string | null;
    consultationDate: string;
  },
): Promise<ResolvedConsultationFee> {
  const consultationType =
    String(params.consultationType ?? "").trim() || "General Consultation";
  const consultationDate = normalizeDateStr(params.consultationDate);

  if (!consultationDate || !isValidIsoDate(consultationDate)) {
    return {
      found: false,
      feeMasterId: null,
      doctorId: null,
      doctorCode: null,
      doctorName: params.doctorName ?? null,
      department: null,
      consultationType,
      consultationDate: consultationDate || "",
      consultationFee: null,
      activeFrom: null,
      inactiveFrom: null,
    };
  }

  const doctor = await resolveDoctorMasterRow(db, params);
  if (!doctor || !(await tableExists(db, FEE_TABLE))) {
    return {
      found: false,
      feeMasterId: null,
      doctorId: doctor?.id ?? null,
      doctorCode: doctor?.code || null,
      doctorName: doctor?.name || params.doctorName || null,
      department: doctor?.department || null,
      consultationType,
      consultationDate,
      consultationFee: null,
      activeFrom: null,
      inactiveFrom: null,
    };
  }

  const feeRes = await db.query<{
    id: number | string;
    consultation_fee: string | number;
    consultation_type: string;
    active_from: string;
    inactive_from: string | null;
  }>(
    `
      SELECT
        id,
        consultation_fee,
        consultation_type,
        TO_CHAR(active_from, 'YYYY-MM-DD') AS active_from,
        TO_CHAR(inactive_from, 'YYYY-MM-DD') AS inactive_from
      FROM ${quoteIdentifier(FEE_TABLE)}
      WHERE doctor_id = $1
        AND LOWER(TRIM(consultation_type)) = LOWER(TRIM($2))
        AND status <> 'Inactive'
        AND active_from <= $3::date
        AND (inactive_from IS NULL OR $3::date < inactive_from)
      ORDER BY active_from DESC, id DESC
      LIMIT 1
    `,
    [doctor.id, consultationType, consultationDate],
  );

  const match = feeRes.rows[0];
  if (!match) {
    return {
      found: false,
      feeMasterId: null,
      doctorId: doctor.id,
      doctorCode: doctor.code || null,
      doctorName: doctor.name,
      department: doctor.department || null,
      consultationType,
      consultationDate,
      consultationFee: null,
      activeFrom: null,
      inactiveFrom: null,
    };
  }

  return {
    found: true,
    feeMasterId: Number(match.id),
    doctorId: doctor.id,
    doctorCode: doctor.code || null,
    doctorName: doctor.name,
    department: doctor.department || null,
    consultationType: match.consultation_type,
    consultationDate,
    consultationFee: Number(match.consultation_fee),
    activeFrom: match.active_from,
    inactiveFrom: match.inactive_from,
  };
}

export async function resolveConsultationFee(
  hname: string,
  params: {
    doctorId?: number | string | null;
    doctorCode?: string | null;
    doctorName?: string | null;
    consultationType?: string | null;
    date?: string | null;
  },
): Promise<ResolvedConsultationFee> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const consultationDate =
    params.date && isValidIsoDate(params.date.trim())
      ? params.date.trim()
      : getTodayInTimezone(tz.timezone);

  return resolveConsultationFeeWithClient(pool, {
    doctorId: params.doctorId,
    doctorCode: params.doctorCode,
    doctorName: params.doctorName,
    consultationType: params.consultationType,
    consultationDate,
  });
}

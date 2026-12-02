import type { Pool } from "pg";
import bcrypt from "bcrypt";
import { getTenantDB } from "@/lib/db";
import { getPublicTables, invalidateSchemaHelperCache, tableExists } from "@/lib/db/helpers";
import {
  ensureDynamicMasterTable,
  ensureTenantSchema,
  type DynamicFormField,
} from "@/lib/db/schema";
import {
  columnNameFromFieldId,
  ensureSafeIdentifier,
  quoteIdentifier,
  tableNameFromCardTitle,
} from "@/lib/master-form-table";
import { splitPhoneNumber } from "@/lib/phone";
import { getCurrentUserRole } from "@/app/actions/user";
import { NotFoundError, ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { parsePagination } from "@/lib/validation/parse";

const DEFAULT_PATIENT_TYPE = "Walk in";

export const PUBLIC_READONLY_MASTER_TABLES = new Set([
  "department_master",
  "consultant_doctor_master",
  "consultant_doctor_schedule",
  "relationship",
  "service_master",
  "holiday_master",
  "holiday_type",
]);

function resolveTableName(routeTable: string, cardTitle?: string): string {
  const safeRouteTable = ensureSafeIdentifier(routeTable, "table");
  if (!cardTitle) return safeRouteTable;
  const derivedTable = tableNameFromCardTitle(cardTitle);
  if (derivedTable !== safeRouteTable) {
    throw new ValidationError("Table name does not match card title.");
  }
  return safeRouteTable;
}

function normalizeValue(field: DynamicFormField, rawValue: unknown) {
  if (field.type === "multiselect" || field.type === "checkbox") {
    const values = Array.isArray(rawValue)
      ? rawValue.filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0,
      )
      : [];
    return values.length > 0 ? JSON.stringify(values) : null;
  }

  if (typeof rawValue !== "string") {
    return null;
  }

  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (field.type === "number") {
    return Number(trimmed);
  }

  return trimmed;
}

async function syncConsultantDoctorAccountAndProfile(
  pool: Pool,
  hname: string,
  row: Record<string, unknown> | undefined,
  values: Record<string, unknown>,
  updateRoleOnConflict: boolean,
) {
  if (!values.username) return;

  const creatorRole = await getCurrentUserRole(hname);
  if (creatorRole?.toLowerCase() !== "admin") return;

  const username = String(values.username).trim();
  const role = String(values.type ?? "Doctor").trim();
  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(username, salt);

  await pool.query(
    updateRoleOnConflict
      ? `INSERT INTO users (username, password, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role`
      : `INSERT INTO users (username, password, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (username) DO NOTHING`,
    [username, hashedPassword, role],
  );

  if (!row) return;

  await pool.query(
    `INSERT INTO doctor_profile (
       username, doctor_code, first_name, mobile_number, alternate_mobile_number,
       email_id, address, country, state, city, pincode, registration_number,
       specialization, department, designation, account_number, ifsc_code, bank_name
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT (username) DO UPDATE SET
       doctor_code = EXCLUDED.doctor_code,
       first_name = EXCLUDED.first_name,
       mobile_number = EXCLUDED.mobile_number,
       alternate_mobile_number = EXCLUDED.alternate_mobile_number,
       email_id = EXCLUDED.email_id,
       address = EXCLUDED.address,
       country = EXCLUDED.country,
       state = EXCLUDED.state,
       city = EXCLUDED.city,
       pincode = EXCLUDED.pincode,
       registration_number = EXCLUDED.registration_number,
       specialization = EXCLUDED.specialization,
       department = EXCLUDED.department,
       designation = EXCLUDED.designation,
       account_number = EXCLUDED.account_number,
       ifsc_code = EXCLUDED.ifsc_code,
       bank_name = EXCLUDED.bank_name,
       updated_at = NOW()`,
    [
      username,
      String(row.code ?? "").trim(),
      String(
        row.doctor_consultant_name ?? row.doctorConsultantName ?? row.name ?? "",
      ).trim(),
      String(row.mobile ?? "").trim(),
      String(
        row.phone_office ?? row.phoneOffice ?? row.phone_resi ?? row.phoneResi ?? "",
      ).trim(),
      String(row.email ?? "").trim(),
      String(row.address ?? "").trim(),
      String(row.country ?? "").trim(),
      String(row.state ?? "").trim(),
      String(row.city ?? "").trim(),
      String(row.zip_code ?? row.zipCode ?? "").trim(),
      String(row.registration_number ?? row.registrationNumber ?? "").trim(),
      String(row.specialization ?? "").trim(),
      String(row.clinic ?? row.department ?? "").trim(),
      String(row.type ?? "").trim(),
      String(row.bank_account_number ?? row.bankAccountNumber ?? "").trim(),
      String(row.bank_branch_code ?? row.bankBranchCode ?? "").trim(),
      String(row.bank_branch ?? row.bankBranch ?? "").trim(),
    ],
  );
}

function isUndefinedTableError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as { code?: string }).code === "42P01"
  );
}

export async function listFormRows(
  hname: string,
  table: string,
  searchParams: URLSearchParams,
) {
  let tableName: string;
  try {
    tableName = ensureSafeIdentifier(table, "table");
  } catch {
    return [];
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  try {
    const recordId = Number(searchParams.get("id") ?? 0);
    if (Number.isInteger(recordId) && recordId > 0) {
      const rowResult = await pool.query(
        `SELECT * FROM ${quoteIdentifier(tableName)} WHERE id = $1 LIMIT 1`,
        [recordId],
      );
      if (rowResult.rowCount && rowResult.rowCount > 0) {
        return rowResult.rows;
      }
    }

    // If patient_registration and searching by id (which may be a phone or patient_id)
    if (tableName === "patient_registration") {
      const rawId = searchParams.get("id") || searchParams.get("mobile") || searchParams.get("patient_id");
      if (rawId) {
        const cleanDigits = rawId.replace(/\D/g, "");
        const last10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : "";
        const pRows = await pool.query(
          `SELECT * FROM patient_registration
           WHERE patient_id = $1
              OR mobile = $1
              ${cleanDigits ? `OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = '${cleanDigits}'` : ""}
              ${last10 ? `OR (length(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = '${last10}')` : ""}
           ORDER BY id DESC LIMIT 1`,
          [rawId],
        );
        if (pRows.rowCount && pRows.rowCount > 0) {
          return pRows.rows;
        }
      }
    }

    const { limit, offset } = parsePagination(searchParams, {
      defaultLimit: 100,
      maxLimit: 500,
    });

    const filterClauses: string[] = [];
    const filterValues: unknown[] = [];
    let paramIndex = 1;

    searchParams.forEach((value, key) => {
      if (
        key === "id" ||
        key === "Hname" ||
        key === "limit" ||
        key === "offset" ||
        key === "page" ||
        key === "pageSize" ||
        key === "sortBy" ||
        key === "sortDir"
      ) {
        return;
      }
      filterClauses.push(
        `${quoteIdentifier(columnNameFromFieldId(key))} = $${paramIndex}`,
      );
      filterValues.push(value);
      paramIndex++;
    });

    if (tableName === "doctor_consultation_entry") {
      const prefixed = filterClauses.map((clause) => `dce.${clause}`);
      const dceWhere =
        prefixed.length > 0 ? `WHERE ${prefixed.join(" AND ")}` : "";
      const limitIdx = filterValues.length + 1;
      const offsetIdx = filterValues.length + 2;
      const rowsResult = await pool.query(
        `SELECT dce.*,
        appt.check_in_time,
        appt.patient_type AS appt_patient_type,
        appt.patient_id AS appt_patient_id,
        appt.patient_phone AS appt_patient_phone,
        appt.patient_name AS appt_patient_name,
        appt.appointment_date,
        appt.appointment_time
         FROM doctor_consultation_entry dce
         LEFT JOIN appointments appt ON appt.id:: text = dce.token_number:: text
         ${ dceWhere }
         ORDER BY dce.id DESC LIMIT $${ limitIdx } OFFSET $${ offsetIdx }`,
        [...filterValues, limit, offset],
      );
      return rowsResult.rows;
    }

    if (tableName === "pharmacy_dispensing") {
      const prefixed = filterClauses.map((clause) => `pd.${ clause }`);
      const pdWhere =
        prefixed.length > 0 ? `WHERE ${ prefixed.join(" AND ") }` : "";
      const limitIdx = filterValues.length + 1;
      const offsetIdx = filterValues.length + 2;
      const rowsResult = await pool.query(
        `SELECT pd.*,
        COALESCE(NULLIF(pd.patient_phone, ''), appt.patient_phone) AS patient_phone
         FROM pharmacy_dispensing pd
         LEFT JOIN appointments appt ON appt.id:: text = pd.token_number:: text
         ${ pdWhere }
         ORDER BY pd.id DESC LIMIT $${ limitIdx } OFFSET $${ offsetIdx }`,
        [...filterValues, limit, offset],
      );
      return rowsResult.rows;
    }

    const whereClause =
      filterClauses.length > 0 ? `WHERE ${ filterClauses.join(" AND ") }` : "";
    const limitIdx = filterValues.length + 1;
    const offsetIdx = filterValues.length + 2;
    const rowsResult = await pool.query(
      `SELECT * FROM ${ quoteIdentifier(tableName) } ${ whereClause } ORDER BY id ASC LIMIT $${ limitIdx } OFFSET $${ offsetIdx }`,
      [...filterValues, limit, offset],
    );
    return rowsResult.rows;
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return [];
    }
    throw error;
  }
}

const BATCH_EXCLUDED_TABLES = new Set([
  "doctor_consultation_entry",
  "pharmacy_dispensing",
]);

export async function listFormRowsBatch(
  hname: string,
  tables: string[],
  limit = 500,
): Promise<Record<string, Record<string, unknown>[]>> {
  const uniqueTables: string[] = [];
  const seen = new Set<string>();
  for (const rawTable of tables) {
    const safeTable = ensureSafeIdentifier(rawTable, "table");
    if (BATCH_EXCLUDED_TABLES.has(safeTable)) {
      throw new ValidationError(
        `Table '${safeTable}' does not support batch reads.`,
      );
    }
    if (!seen.has(safeTable)) {
      seen.add(safeTable);
      uniqueTables.push(safeTable);
    }
  }

  if (uniqueTables.length === 0 || uniqueTables.length > 15) {
    throw new ValidationError("Provide between 1 and 15 valid table names.");
  }

  const safeLimit = Math.min(Math.max(Math.floor(limit) || 500, 1), 500);
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const runBatchQuery = async () => {
    const publicTables = await getPublicTables(pool);
    const out: Record<string, Record<string, unknown>[]> = {};
    const existingTables: string[] = [];

    for (const tableName of uniqueTables) {
      if (publicTables.has(tableName)) {
        existingTables.push(tableName);
      } else {
        out[tableName] = [];
      }
    }

    if (existingTables.length === 0) {
      return out;
    }

    const params: unknown[] = [safeLimit];
    const pairsSql = existingTables
      .map((tableName, idx) => {
        params.push(tableName);
        const keyParam = `$${params.length}::text`;
        const alias = `r${idx}`;
        return `${keyParam}, COALESCE((SELECT json_agg(${alias}) FROM (SELECT * FROM ${quoteIdentifier(tableName)} ORDER BY id ASC LIMIT $1) ${alias}), '[]'::json)`;
      })
      .join(", ");

    const res = await pool.query<{
      data: Record<string, Record<string, unknown>[]>;
    }>(`SELECT json_build_object(${pairsSql}) AS data`, params);

    const data = res.rows[0]?.data ?? {};
    for (const tableName of existingTables) {
      out[tableName] = Array.isArray(data[tableName]) ? data[tableName] : [];
    }
    return out;
  };

  try {
    return await runBatchQuery();
  } catch (error) {
    if (isUndefinedTableError(error)) {
      invalidateSchemaHelperCache(pool);
      return await runBatchQuery();
    }
    throw error;
  }
}

export async function createFormRow(
  hname: string,
  table: string,
  body: {
    cardTitle?: string;
    fields?: DynamicFormField[];
    values?: Record<string, unknown>;
  },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const fields = [...(body.fields ?? [])];
  const values = { ...(body.values ?? {}) };
  const tableName = resolveTableName(table, body.cardTitle);

  if (tableName === "patient_registration" && values.mobile) {
    const parsed = splitPhoneNumber(String(values.mobile));
    values.mobile = parsed.phoneNumber;
    values.mobile_country_code = parsed.countryCode;
    if (!fields.some((f) => f.id === "mobile_country_code")) {
      fields.push({ id: "mobile_country_code", type: "text" });
    }
  }

  if (fields.length === 0) {
    throw new ValidationError("No fields were provided for this form.");
  }

  if (
    tableName === "patient_registration" &&
    fields.some((field) => field.id === "patientType")
  ) {
    const patientTypeValue = values.patientType;
    if (
      typeof patientTypeValue !== "string" ||
      patientTypeValue.trim().length === 0
    ) {
      values.patientType = DEFAULT_PATIENT_TYPE;
    }
  }

  await ensureDynamicMasterTable(pool, hname, tableName, fields);

  const insertableFields = fields.filter((field) =>
    Object.prototype.hasOwnProperty.call(values, field.id),
  );
  if (insertableFields.length === 0) {
    throw new ValidationError("No form values were provided.");
  }

  const columns = insertableFields.map((field) =>
    quoteIdentifier(columnNameFromFieldId(field.id)),
  );
  const placeholders = insertableFields.map((_, index) => `$${ index + 1} `);
  const insertValues = insertableFields.map((field) =>
    normalizeValue(field, values[field.id]),
  );

  const insertResult = await pool.query(
    `INSERT INTO ${ quoteIdentifier(tableName) } (${ columns.join(", ") })
  VALUES(${ placeholders.join(", ") })
  RETURNING * `,
    insertValues,
  );

  if (tableName === "consultant_doctor_master") {
    await syncConsultantDoctorAccountAndProfile(
      pool,
      hname,
      insertResult.rows[0],
      values,
      false,
    );
  }

  if (tableName === "pharmacy_dispensing" && values.tokenNumber) {
    const apptId = Number(values.tokenNumber);
    if (Number.isInteger(apptId) && apptId > 0) {
      await pool.query(
        `UPDATE appointments SET status = 'Pharmacy', updated_at = NOW() WHERE id = $1`,
        [apptId],
      );
    }
  }

  if (tableName === "doctor_consultation_entry") {
    if (values.tokenNumber) {
      const tokenStr = String(values.tokenNumber).trim();
      const isCompleted = String(values.status ?? "").trim().toLowerCase() === "completed";
      if (tokenStr) {
        await pool
          .query(
            isCompleted
              ? `UPDATE appointments
                 SET consultation_started_at = COALESCE(consultation_started_at, NOW()),
                     consultation_ended_at = COALESCE(consultation_ended_at, NOW()),
                     updated_at = NOW()
                 WHERE id::text = $1 OR appointment_id_display = $1`
              : `UPDATE appointments
                 SET consultation_started_at = COALESCE(consultation_started_at, NOW()),
                     updated_at = NOW()
                 WHERE id::text = $1 OR appointment_id_display = $1`,
            [tokenStr],
          )
          .catch(() => {});
      }
    }
    publishTenantEvent(hname, ["consultations", "appointments", "care_plans", "pharmacy", "billing"]);
  } else if (tableName === "pharmacy_dispensing") {
    publishTenantEvent(hname, ["pharmacy", "billing"]);
  }

  return { row: insertResult.rows[0], tableName };
}

export async function updateFormRow(
  hname: string,
  table: string,
  body: {
    id?: number;
    cardTitle?: string;
    fields?: DynamicFormField[];
    values?: Record<string, unknown>;
  },
) {
  const id = body.id !== undefined && body.id !== null ? Number(body.id) : NaN;
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("A valid record id is required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const fields = [...(body.fields ?? [])];
  const values = { ...(body.values ?? {}) };
  const tableName = resolveTableName(table, body.cardTitle);

  if (tableName === "patient_registration" && values.mobile) {
    const parsed = splitPhoneNumber(String(values.mobile));
    values.mobile = parsed.phoneNumber;
    values.mobile_country_code = parsed.countryCode;
    if (!fields.some((f) => f.id === "mobile_country_code")) {
      fields.push({ id: "mobile_country_code", type: "text" });
    }
  }

  if (fields.length === 0) {
    throw new ValidationError("No fields were provided for this form.");
  }

  if (!(await tableExists(pool, tableName))) {
    throw new NotFoundError("Table does not exist.");
  }

  await ensureDynamicMasterTable(pool, hname, tableName, fields);

  const updatableFields = fields.filter((field) =>
    Object.prototype.hasOwnProperty.call(values, field.id),
  );
  if (updatableFields.length === 0) {
    throw new ValidationError("No form values were provided.");
  }

  const assignments = updatableFields.map(
    (field, index) =>
      `${ quoteIdentifier(columnNameFromFieldId(field.id)) } = $${ index + 1 } `,
  );
  const updateValues = updatableFields.map((field) =>
    normalizeValue(field, values[field.id]),
  );

  const updateResult = await pool.query(
    `UPDATE ${ quoteIdentifier(tableName) }
     SET ${ assignments.join(", ") }, updated_at = NOW()
     WHERE id = $${ updatableFields.length + 1 }
  RETURNING * `,
    [...updateValues, id],
  );

  if (updateResult.rowCount === 0) {
    throw new NotFoundError("Record not found.");
  }

  if (tableName === "consultant_doctor_master") {
    await syncConsultantDoctorAccountAndProfile(
      pool,
      hname,
      updateResult.rows[0],
      values,
      true,
    );
  }

  if (tableName === "doctor_consultation_entry") {
    if (values.tokenNumber) {
      const tokenStr = String(values.tokenNumber).trim();
      const isCompleted = String(values.status ?? "").trim().toLowerCase() === "completed";
      if (tokenStr) {
        await pool
          .query(
            isCompleted
              ? `UPDATE appointments
                 SET consultation_started_at = COALESCE(consultation_started_at, NOW()),
                     consultation_ended_at = COALESCE(consultation_ended_at, NOW()),
                     updated_at = NOW()
                 WHERE id::text = $1 OR appointment_id_display = $1`
              : `UPDATE appointments
                 SET consultation_started_at = COALESCE(consultation_started_at, NOW()),
                     updated_at = NOW()
                 WHERE id::text = $1 OR appointment_id_display = $1`,
            [tokenStr],
          )
          .catch(() => {});
      }
    }
    publishTenantEvent(hname, ["consultations", "appointments", "care_plans", "pharmacy", "billing"]);
  } else if (tableName === "pharmacy_dispensing") {
    publishTenantEvent(hname, ["pharmacy", "billing"]);
  }

  return { row: updateResult.rows[0], tableName };
}

export async function deleteFormRow(
  hname: string,
  table: string,
  idInput: number | undefined,
) {
  const id = idInput !== undefined ? Number(idInput) : NaN;
  const tableName = ensureSafeIdentifier(table, "table");

  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("A valid record id is required.");
  }

  const pool = await getTenantDB(hname);
  if (!(await tableExists(pool, tableName))) {
    throw new NotFoundError("Table does not exist.");
  }

  const deleteResult = await pool.query(
    `DELETE FROM ${ quoteIdentifier(tableName) } WHERE id = $1 RETURNING id`,
    [id],
  );
  if (deleteResult.rowCount === 0) {
    throw new NotFoundError("Record not found.");
  }

  if (tableName === "doctor_consultation_entry") {
    publishTenantEvent(hname, ["consultations", "appointments", "care_plans", "pharmacy", "billing"]);
  } else if (tableName === "pharmacy_dispensing") {
    publishTenantEvent(hname, ["pharmacy", "billing"]);
  }

  return { success: true, id };
}

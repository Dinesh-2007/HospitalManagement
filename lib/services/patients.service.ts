import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ensureSharedFamilyMobileAllowed } from "@/lib/db/schema/patients";
import { isColumnGenerated, tableExists } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import { splitPhoneNumber } from "@/lib/phone";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/api/response";

const TABLE_NAME = "patient_registration";
const CONSULTATION_TABLE = "doctor_consultation_entry";
const APPOINTMENTS_TABLE = "appointments";

function normalizePhone(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").trim();
}

function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

async function generatePatientId(
  pool: Awaited<ReturnType<typeof getTenantDB>>,
): Promise<string> {
  const result = await pool.query<{ max_num: string | null }>(
    `SELECT MAX(CAST(SUBSTRING(patient_id FROM 'PID-(\\d+)') AS BIGINT)) AS max_num
     FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE patient_id ~ '^PID-\\d+$'`,
  );
  const next = (Number(result.rows[0]?.max_num) || 0) + 1;
  return `PID-${String(next).padStart(4, "0")}`;
}

export async function signInPatient(
  hname: string,
  input: { phone?: string; name?: string },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const parsed = splitPhoneNumber(input.phone);
  const phone = parsed.phoneNumber;
  const countryCode = parsed.countryCode;
  const name = normalizeText(input.name);

  if (!input.phone && !name) {
    throw new ValidationError("Phone number is required.");
  }

  const result = input.phone
    ? await pool.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
         WHERE (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = '' OR $2 = ''))
            OR (COALESCE(mobile_country_code, '') || COALESCE(mobile, '')) = $3
            OR mobile = $3
            OR (
              length(regexp_replace($3, '\\D', '', 'g')) >= 10
              AND length(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g')) >= 10
              AND RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = RIGHT(regexp_replace($3, '\\D', '', 'g'), 10)
            )
         ORDER BY (CASE WHEN linked_patient_id IS NULL OR TRIM(linked_patient_id) = '' THEN 0 ELSE 1 END), id ASC
         LIMIT 1`,
        [phone, countryCode, input.phone],
      )
    : await pool.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
         WHERE LOWER(TRIM(COALESCE(patient_name, TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))))) = LOWER($1)
         ORDER BY (CASE WHEN linked_patient_id IS NULL OR TRIM(linked_patient_id) = '' THEN 0 ELSE 1 END), id ASC
         LIMIT 1`,
        [name],
      );

  return {
    exists: (result.rowCount ?? 0) > 0,
    row: result.rows[0] ?? null,
    patientId: result.rows[0]?.id ?? null,
  };
}

export async function signUpPatient(
  hname: string,
  input: { phone?: string; name?: string; patient?: Record<string, unknown> },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const parsed = splitPhoneNumber(input.phone);
  const phone = parsed.phoneNumber;
  const countryCode = parsed.countryCode;
  const name = normalizeText(input.name);

  if (!input.phone && !name) {
    throw new ValidationError("Phone number is required.");
  }

  const patient = input.patient ?? {};
  const linkedPatientId = normalizeText(
    patient.linkedPatientId ?? patient.linked_patient_id,
  );
  const isFamilyMember = Boolean(linkedPatientId);

  if (!isFamilyMember) {
    const existing = await pool.query(
      `SELECT id FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE (linked_patient_id IS NULL OR TRIM(linked_patient_id) = '')
         AND (
           (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = '' OR $2 = ''))
           OR (COALESCE(mobile_country_code, '') || COALESCE(mobile, '')) = $3
           OR mobile = $3
         )
       LIMIT 1`,
      [phone, countryCode, input.phone],
    );

    if ((existing.rowCount ?? 0) > 0) {
      throw new ConflictError("Phone number already exists.");
    }
  }

  let resolvedPatientId = normalizeText(
    patient.patientId || patient.patient_id,
  );
  if (!resolvedPatientId) {
    resolvedPatientId = await generatePatientId(pool);
  }
  const firstName = normalizeText(patient.firstName ?? patient.patientName);
  const lastName = normalizeText(patient.lastName);
  const fullName = `${firstName} ${lastName}`.trim();
  const patientNameIsGenerated = await isColumnGenerated(
    pool,
    TABLE_NAME,
    "patient_name",
  );

  const columns = [
    "patient_id",
    "first_name",
    "last_name",
    ...(patientNameIsGenerated ? [] : ["patient_name"]),
    "dob",
    "gender",
    "address",
    "country",
    "state",
    "city",
    "zip_code",
    "email",
    "phone_office",
    "phone_resi",
    "mobile",
    "mobile_country_code",
    "hn_number",
    "number_of_visits",
    "last_visit_date_time",
    "last_visit_doctor_name",
    "profession",
    "patient_type",
    "preferred_payment_type",
    "mediclaim_policy_available",
    "policy_details",
    "linked_patient_id",
    "relationship_ship_linked_patient",
    "active_from",
    "inactive_from",
    "inactive_reason",
  ];

  const params: unknown[] = [
    resolvedPatientId || null,
    firstName,
    lastName,
    ...(patientNameIsGenerated ? [] : [fullName]),
    normalizeText(patient.dob) || null,
    normalizeText(patient.gender),
    normalizeText(patient.address),
    normalizeText(patient.country),
    normalizeText(patient.state),
    normalizeText(patient.city),
    normalizeText(patient.zipCode),
    normalizeText(patient.email),
    normalizeText(patient.phoneOffice),
    normalizeText(patient.phoneResi),
    phone,
    countryCode,
    normalizeText(patient.hnNumber),
    patient.numberOfVisits ? Number(patient.numberOfVisits) : null,
    normalizeText(patient.lastVisitDateTime) || null,
    normalizeText(patient.lastVisitDoctorName),
    normalizeText(patient.profession),
    normalizeText(patient.patientType),
    normalizeText(patient.preferredPaymentType),
    normalizeText(patient.mediclaimPolicyAvailable),
    normalizeText(patient.policyDetails),
    normalizeText(patient.linkedPatientId),
    normalizeText(patient.relationshipShipLinkedPatient),
    normalizeText(patient.activeFrom) || null,
    normalizeText(patient.inactiveFrom) || null,
    normalizeText(patient.inactiveReason),
  ];

  const placeholders = params.map((_, idx) => `$${idx + 1}`).join(",");
  let inserted;
  try {
    inserted = await pool.query(
      `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (${columns.join(", ")})
       VALUES (${placeholders})
       RETURNING *`,
      params,
    );
  } catch (err) {
    const pgErr = err as { code?: string; constraint?: string };
    if (
      isFamilyMember &&
      pgErr?.code === "23505" &&
      String(pgErr?.constraint ?? "").includes("mobile")
    ) {
      await ensureSharedFamilyMobileAllowed(pool);
      inserted = await pool.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (${columns.join(", ")})
         VALUES (${placeholders})
         RETURNING *`,
        params,
      );
    } else {
      throw err;
    }
  }

  return {
    exists: true,
    row: inserted.rows[0],
    patientId: inserted.rows[0]?.id ?? null,
  };
}

export async function addFamilyMember(
  hname: string,
  input: {
    parentPhone: string;
    parentName?: string;
    parentPatientId?: string;
    memberName: string;
    relation: string;
    dob: string;
    gender?: string;
  },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const memberName = normalizeText(input.memberName);
  const relation = normalizeText(input.relation);
  const dob = normalizeText(input.dob);
  const gender = normalizeText(input.gender);
  const parentPhoneRaw = normalizeText(input.parentPhone);
  const parentPhoneDigits = normalizePhone(parentPhoneRaw);

  if (!parentPhoneRaw && !parentPhoneDigits) {
    throw new ValidationError("Primary patient phone number is required.");
  }
  if (!memberName) {
    throw new ValidationError("Family member name is required.");
  }
  if (!relation) {
    throw new ValidationError("Relationship is required.");
  }
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    throw new ValidationError("A valid Date of Birth is required.");
  }

  const parsed = splitPhoneNumber(parentPhoneRaw);
  const phone = parsed.phoneNumber;
  const countryCode = parsed.countryCode;
  const linkedKey =
    parentPhoneDigits ||
    normalizeText(input.parentPatientId) ||
    normalizeText(input.parentName);

  // Prevent duplicate family member with same name + DOB on the same phone
  const dup = await pool.query(
    `SELECT id FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE (
       (linked_patient_id IS NOT NULL AND TRIM(linked_patient_id) <> '' AND (
         regexp_replace(linked_patient_id, '\\D', '', 'g') = $1
         OR ($4 <> '' AND LOWER(TRIM(linked_patient_id)) = LOWER($4))
       ))
       OR (length($1) >= 10 AND RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = RIGHT($1, 10)
           AND linked_patient_id IS NOT NULL AND TRIM(linked_patient_id) <> '')
     )
     AND LOWER(TRIM(COALESCE(patient_name, TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))))) = LOWER($2)
     AND LEFT(COALESCE(dob::text, ''), 10) = $3
     LIMIT 1`,
    [parentPhoneDigits, memberName, dob, normalizeText(input.parentName)],
  );
  if ((dup.rowCount ?? 0) > 0) {
    throw new ConflictError(
      `${memberName} is already added as a family member for this phone number.`,
    );
  }

  const parts = memberName.split(/\s+/).filter(Boolean);
  const firstName = parts[0] ?? memberName;
  const lastName = parts.slice(1).join(" ");
  const generatedPid = await generatePatientId(pool);

  const patientNameIsGenerated = await isColumnGenerated(
    pool,
    TABLE_NAME,
    "patient_name",
  );

  const columns = [
    "patient_id",
    "first_name",
    "last_name",
    ...(patientNameIsGenerated ? [] : ["patient_name"]),
    "dob",
    "gender",
    "mobile",
    "mobile_country_code",
    "patient_type",
    "linked_patient_id",
    "relationship_ship_linked_patient",
  ];
  const params: unknown[] = [
    generatedPid,
    firstName,
    lastName,
    ...(patientNameIsGenerated ? [] : [memberName]),
    dob,
    gender || "",
    phone,
    countryCode,
    "Walk in",
    linkedKey,
    relation,
  ];

  const placeholders = params.map((_, idx) => `$${idx + 1}`).join(",");
  let finalPid = generatedPid;
  let inserted;
  try {
    inserted = await pool.query(
      `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (${columns.join(", ")})
       VALUES (${placeholders})
       RETURNING *`,
      params,
    );
  } catch (err) {
    const pgErr = err as { code?: string; constraint?: string; detail?: string; column?: string };
    const constraintText = String(pgErr?.constraint ?? "").toLowerCase();
    const detailText = String(pgErr?.detail ?? "").toLowerCase();
    if (
      pgErr?.code === "23505" &&
      (constraintText.includes("mobile") || detailText.includes("(mobile)"))
    ) {
      await ensureSharedFamilyMobileAllowed(pool);
      try {
        inserted = await pool.query(
          `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (${columns.join(", ")})
           VALUES (${placeholders})
           RETURNING *`,
          params,
        );
      } catch (retryErr) {
        const retryPg = retryErr as { code?: string; constraint?: string; detail?: string };
        if (retryPg?.code === "23505") {
          throw new ConflictError(
            `Unable to save family member due to unique constraint (${retryPg.constraint ?? "duplicate value"}).`,
          );
        }
        throw retryErr;
      }
    } else if (
      pgErr?.code === "23505" &&
      (constraintText.includes("patient_id") || detailText.includes("(patient_id)"))
    ) {
      finalPid = await generatePatientId(pool);
      const retryParams = [finalPid, ...params.slice(1)];
      inserted = await pool.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (${columns.join(", ")})
         VALUES (${placeholders})
         RETURNING *`,
        retryParams,
      );
    } else if (pgErr?.code === "23505") {
      throw new ConflictError(
        `Family member record conflicts with an existing record (${pgErr.constraint ?? "duplicate value"}).`,
      );
    } else if (pgErr?.code === "23502" && pgErr.column) {
      throw new ValidationError(
        `Missing required patient field: ${pgErr.column}.`,
      );
    } else {
      throw err;
    }
  }

  return {
    row: inserted.rows[0],
    patientId: finalPid,
  };
}

export async function listFamilyMembers(
  hname: string,
  parentPhoneRaw: string | null,
  parentNameRaw: string | null,
  parentPatientIdRaw?: string | null,
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const parentPhone = normalizePhone(parentPhoneRaw);
  const parentName = normalizeText(parentNameRaw);
  const parentPatientId = normalizeText(parentPatientIdRaw);

  if (!parentPhone && !parentName && !parentPatientId) {
    return [];
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (parentPhone) {
    params.push(parentPhone);
    const pIdx = `$${params.length}`;
    conditions.push(`regexp_replace(COALESCE(linked_patient_id, ''), '\\D', '', 'g') = ${pIdx}`);
    if (parentPhone.length >= 10) {
      params.push(parentPhone.slice(-10));
      const p10Idx = `$${params.length}`;
      conditions.push(
        `(length(regexp_replace(COALESCE(linked_patient_id, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(COALESCE(linked_patient_id, ''), '\\D', '', 'g'), 10) = ${p10Idx})`,
      );
      conditions.push(
        `RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = ${p10Idx}`,
      );
    }
  }

  if (parentName) {
    params.push(parentName);
    conditions.push(`LOWER(TRIM(COALESCE(linked_patient_id, ''))) = LOWER($${params.length})`);
  }

  if (parentPatientId) {
    params.push(parentPatientId);
    conditions.push(`LOWER(TRIM(COALESCE(linked_patient_id, ''))) = LOWER($${params.length})`);
  }

  const result = await pool.query(
    `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE linked_patient_id IS NOT NULL
       AND TRIM(linked_patient_id) <> ''
       AND (${conditions.join(" OR ")})
     ORDER BY created_at DESC, id DESC`,
    params,
  );

  return result.rows ?? [];
}

export async function updatePatientProfile(
  hname: string,
  input: {
    phone?: string;
    name?: string;
    id?: number;
    patient?: Record<string, unknown>;
  },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const phone = normalizePhone(input.phone);
  const name = normalizeText(input.name);
  const id = Number(input.id);
  const patient = input.patient ?? {};

  if (!phone && !name && !Number.isInteger(id)) {
    throw new ValidationError("Phone number is required.");
  }

  const existing = Number.isInteger(id)
    ? await pool.query(
        `SELECT id, patient_id FROM ${quoteIdentifier(TABLE_NAME)} WHERE id = $1 LIMIT 1`,
        [id],
      )
    : phone
      ? await pool.query(
          `SELECT id, patient_id FROM ${quoteIdentifier(TABLE_NAME)} WHERE mobile = $1 LIMIT 1`,
          [phone],
        )
      : await pool.query(
          `SELECT id, patient_id FROM ${quoteIdentifier(TABLE_NAME)}
           WHERE LOWER(TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))) = LOWER($1)
           LIMIT 1`,
          [name],
        );

  if ((existing.rowCount ?? 0) === 0) {
    throw new NotFoundError("Patient not found.");
  }

  let resolvedPatientId = normalizeText(patient.patientId || patient.patient_id);
  if (!resolvedPatientId) {
    resolvedPatientId = String(existing.rows[0]?.patient_id ?? "").trim();
  }

  const firstName = normalizeText(patient.firstName ?? patient.patientName);
  const lastName = normalizeText(patient.lastName);
  const fullName = `${firstName} ${lastName}`.trim();
  const patientNameIsGenerated = await isColumnGenerated(
    pool,
    TABLE_NAME,
    "patient_name",
  );

  const assignments = [
    "patient_id = $1",
    "first_name = $2",
    "last_name = $3",
    "dob = $4",
    "gender = $5",
    "address = $6",
    "country = $7",
    "state = $8",
    "city = $9",
    "zip_code = $10",
    "email = $11",
    "phone_office = $12",
    "phone_resi = $13",
    "hn_number = $14",
    "number_of_visits = $15",
    "last_visit_date_time = $16",
    "last_visit_doctor_name = $17",
    "profession = $18",
    "patient_type = $19",
    "preferred_payment_type = $20",
    "mediclaim_policy_available = $21",
    "policy_details = $22",
    "linked_patient_id = $23",
    "relationship_ship_linked_patient = $24",
    "active_from = $25",
    "inactive_from = $26",
    "inactive_reason = $27",
    ...(patientNameIsGenerated ? [] : ["patient_name = $29"]),
  ];

  const whereExpr = Number.isInteger(id)
    ? "id = $28"
    : phone
      ? "mobile = $28"
      : "LOWER(TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))) = LOWER($28)";

  const values: unknown[] = [
    resolvedPatientId || null,
    firstName,
    lastName,
    normalizeText(patient.dob) || null,
    normalizeText(patient.gender),
    normalizeText(patient.address),
    normalizeText(patient.country),
    normalizeText(patient.state),
    normalizeText(patient.city),
    normalizeText(patient.zipCode),
    normalizeText(patient.email),
    normalizeText(patient.phoneOffice),
    normalizeText(patient.phoneResi),
    normalizeText(patient.hnNumber),
    patient.numberOfVisits ? Number(patient.numberOfVisits) : null,
    normalizeText(patient.lastVisitDateTime) || null,
    normalizeText(patient.lastVisitDoctorName),
    normalizeText(patient.profession),
    normalizeText(patient.patientType),
    normalizeText(patient.preferredPaymentType),
    normalizeText(patient.mediclaimPolicyAvailable),
    normalizeText(patient.policyDetails),
    normalizeText(patient.linkedPatientId),
    normalizeText(patient.relationshipShipLinkedPatient),
    normalizeText(patient.activeFrom) || null,
    normalizeText(patient.inactiveFrom) || null,
    normalizeText(patient.inactiveReason),
    Number.isInteger(id) ? id : phone || name,
    ...(patientNameIsGenerated ? [] : [fullName]),
  ];

  const updated = await pool.query(
    `UPDATE ${quoteIdentifier(TABLE_NAME)}
     SET ${assignments.join(", ")}, updated_at = NOW()
     WHERE ${whereExpr}
     RETURNING *`,
    values,
  );

  return {
    exists: true,
    row: updated.rows[0] ?? null,
    patientId: updated.rows[0]?.id ?? null,
  };
}

export async function deletePatientById(
  hname: string,
  id: number,
): Promise<void> {
  if (!Number.isInteger(id)) {
    throw new ValidationError("Record id is required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const result = await pool.query(
    `DELETE FROM ${quoteIdentifier(TABLE_NAME)} WHERE id = $1 RETURNING id`,
    [id],
  );

  if ((result.rowCount ?? 0) === 0) {
    throw new NotFoundError("Patient not found.");
  }
}

export async function assertPatientCanAccessRecord(
  hname: string,
  session: { patientId: string; phone: string },
  target: { id?: number; phone?: string; name?: string },
): Promise<void> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const id = Number(target.id);
  const phone = normalizePhone(target.phone);
  const name = normalizeText(target.name);

  let rowRes;
  if (Number.isInteger(id) && id > 0) {
    rowRes = await pool.query<{
      id: number;
      patient_id: string | null;
      mobile: string | null;
      mobile_country_code: string | null;
      linked_patient_id: string | null;
    }>(
      `SELECT id, patient_id, mobile, mobile_country_code, linked_patient_id
       FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
  } else if (phone) {
    const parsed = splitPhoneNumber(target.phone);
    rowRes = await pool.query<{
      id: number;
      patient_id: string | null;
      mobile: string | null;
      mobile_country_code: string | null;
      linked_patient_id: string | null;
    }>(
      `SELECT id, patient_id, mobile, mobile_country_code, linked_patient_id
       FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = '' OR $2 = ''))
          OR regexp_replace(COALESCE(mobile_country_code, '') || COALESCE(mobile, ''), '\\D', '', 'g') = $3
          OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = $3
       LIMIT 1`,
      [parsed.phoneNumber, parsed.countryCode, phone],
    );
  } else if (name) {
    rowRes = await pool.query<{
      id: number;
      patient_id: string | null;
      mobile: string | null;
      mobile_country_code: string | null;
      linked_patient_id: string | null;
    }>(
      `SELECT id, patient_id, mobile, mobile_country_code, linked_patient_id
       FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE LOWER(TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))) = LOWER($1)
       LIMIT 1`,
      [name],
    );
  } else {
    throw new ForbiddenError(
      "You can only access your own or your family members' records.",
    );
  }

  const row = rowRes.rows[0];
  if (!row) {
    throw new NotFoundError("Patient not found.");
  }

  const sessionPid = normalizeText(session.patientId);
  const sessionPhone = normalizePhone(session.phone);
  const rowPid = normalizeText(row.patient_id);
  const rowMobile = normalizePhone(row.mobile);
  const rowFullMobile = normalizePhone(
    `${row.mobile_country_code ?? ""}${row.mobile ?? ""}`,
  );
  const rowLinked = normalizePhone(row.linked_patient_id);

  const matchesPid =
    Boolean(sessionPid) &&
    (sessionPid === rowPid || sessionPid === String(row.id));
  const matchesPhone =
    Boolean(sessionPhone) &&
    (sessionPhone === rowMobile ||
      sessionPhone === rowFullMobile ||
      sessionPhone === rowLinked ||
      (sessionPhone.length >= 10 &&
        rowMobile.length >= 10 &&
        sessionPhone.slice(-10) === rowMobile.slice(-10)));

  if (!matchesPid && !matchesPhone) {
    throw new ForbiddenError(
      "You can only access your own or your family members' records.",
    );
  }
}

export async function searchPatients(hname: string, queryText: string) {
  const q = queryText.trim();
  if (!q) {
    return [];
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const digitsOnly = q.replace(/\D/g, "");
  const params: unknown[] = [`${q}%`, `%${q}%`];
  let phoneCondition = "";

  if (digitsOnly.length > 0) {
    params.push(digitsOnly);
    const digitIdx = `$${params.length}`;
    phoneCondition = `
        OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') LIKE '%' || ${digitIdx} || '%'
        OR ${digitIdx} LIKE '%' || NULLIF(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), '') || '%'`;
  }

  const result = await pool.query(
    `SELECT patient_id, first_name, last_name, patient_name, mobile, phone_office, phone_resi, dob, patient_type
     FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE
       LOWER(COALESCE(patient_id, '')) LIKE LOWER($1)
       ${phoneCondition}
       OR LOWER(COALESCE(first_name, '')) LIKE LOWER($2)
       OR LOWER(COALESCE(last_name, '')) LIKE LOWER($2)
       OR LOWER(TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))) LIKE LOWER($2)
       OR LOWER(COALESCE(patient_name, '')) LIKE LOWER($2)
     ORDER BY patient_id
     LIMIT 20`,
    params,
  );

  return result.rows;
}

export async function getPatientRecords(
  hname: string,
  filters: {
    page?: number;
    pageSize?: number;
    doctor?: string;
    department?: string;
    search?: string;
    patientName?: string;
  },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const page = Math.max(1, Number(filters.page ?? 1));
  const pageSize = Math.max(1, Math.min(100, Number(filters.pageSize ?? 10)));
  const doctor = filters.doctor ?? "";
  const department = filters.department ?? "";
  const search = filters.search ?? "";
  const patientNameFilter = filters.patientName ?? "";
  const offset = (page - 1) * pageSize;

  if (patientNameFilter) {
    const hasConsultationTable = await tableExists(pool, CONSULTATION_TABLE);
    const sql = hasConsultationTable
      ? `
        SELECT
          a.id as app_id,
          a.appointment_date,
          a.appointment_time,
          a.doctor as app_doctor,
          a.department as app_department,
          a.status as app_status,
          a.patient_name as app_patient_name,
          a.patient_id as app_patient_id,
          c.id as consultation_id,
          c.status as consultation_status,
          v.id as vitals_id,
          v.height_cm,
          v.weight_kg,
          v.temperature,
          v.pulse_rate,
          v.respiratory_rate,
          v.systolic_bp,
          v.diastolic_bp,
          v.spo2,
          v.blood_sugar,
          v.bmi,
          v.remarks as vitals_remarks,
          EXISTS(SELECT 1 FROM ${quoteIdentifier("pharmacy_dispensing")} ph WHERE ph.token_number = a.id::text) as has_pharmacy,
          c.*
        FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
        LEFT JOIN ${quoteIdentifier(CONSULTATION_TABLE)} c ON a.id = (CASE WHEN c.token_number ~ '^[0-9]+$' THEN CAST(c.token_number AS BIGINT) ELSE NULL END)
        LEFT JOIN ${quoteIdentifier("vitals")} v ON (v.appointment_id = a.id OR (v.appointment_id IS NULL AND v.patient_id = a.patient_id))
        WHERE a.patient_name = $1
        ORDER BY a.appointment_date DESC, a.appointment_time DESC
      `
      : `
        SELECT
          a.id as app_id,
          a.appointment_date,
          a.appointment_time,
          a.doctor as app_doctor,
          a.department as app_department,
          a.status as app_status,
          a.patient_name as app_patient_name,
          a.patient_id as app_patient_id,
          NULL::bigint as consultation_id,
          NULL::text as consultation_status,
          v.id as vitals_id,
          v.height_cm,
          v.weight_kg,
          v.temperature,
          v.pulse_rate,
          v.respiratory_rate,
          v.systolic_bp,
          v.diastolic_bp,
          v.spo2,
          v.blood_sugar,
          v.bmi,
          v.remarks as vitals_remarks,
          EXISTS(SELECT 1 FROM ${quoteIdentifier("pharmacy_dispensing")} ph WHERE ph.token_number = a.id::text) as has_pharmacy
        FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
        LEFT JOIN ${quoteIdentifier("vitals")} v ON (v.appointment_id = a.id OR (v.appointment_id IS NULL AND v.patient_id = a.patient_id))
        WHERE a.patient_name = $1
        ORDER BY a.appointment_date DESC, a.appointment_time DESC
      `;
    const result = await pool.query(sql, [patientNameFilter]);
    return { rows: result.rows };
  }

  const values: unknown[] = [];
  let whereClause = "WHERE 1=1";

  if (doctor) {
    values.push(doctor);
    whereClause += ` AND a.doctor = $${values.length}`;
  }
  if (department) {
    values.push(department);
    whereClause += ` AND a.department = $${values.length}`;
  }
  if (search) {
    values.push(`%${search.toLowerCase()}%`);
    whereClause += ` AND (LOWER(a.patient_name) LIKE $${values.length} OR LOWER(COALESCE(a.patient_id, '')) LIKE $${values.length})`;
  }

  const [countResult, mainResult] = await Promise.all([
    pool.query<{ total: string }>(
      `SELECT COUNT(DISTINCT a.patient_name) as total
       FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
       ${whereClause}`,
      values,
    ),
    pool.query(
      `SELECT
         a.patient_name,
         MAX(a.patient_id) as patient_id,
         MAX(a.patient_phone) as patient_phone,
         COUNT(a.id) as total_visits,
         MAX(a.appointment_date) as last_visit,
         MAX(a.department) as department,
         MAX(a.status) as last_appointment_status,
         MAX(a.patient_type) as patient_type
       FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
       ${whereClause}
       GROUP BY a.patient_name
       ORDER BY last_visit DESC, a.patient_name ASC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pageSize, offset],
    ),
  ]);
  const totalCount = Number(countResult.rows[0]?.total ?? 0);

  return {
    rows: mainResult.rows,
    totalCount,
    page,
    pageSize,
  };
}

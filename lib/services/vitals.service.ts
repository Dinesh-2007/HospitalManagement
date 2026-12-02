import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { isColumnGenerated, tableExists } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { ForbiddenError, ValidationError } from "@/lib/api/response";

const APPOINTMENTS_TABLE = "appointments";
const PATIENTS_TABLE = "patient_registration";
const VITALS_TABLE = "vitals";
const CONSULTATION_TABLE = "doctor_consultation_entry";

export type VitalsInput = {
  patientId?: string | number;
  patientName?: string;
  dob?: string;
  age?: string | number;
  gender?: string;
  heightCm?: string | number;
  weightKg?: string | number;
  temperature?: string | number;
  pulseRate?: string | number;
  respiratoryRate?: string | number;
  systolicBp?: string | number;
  diastolicBp?: string | number;
  spo2?: string | number;
  bloodSugar?: string | number;
  remarks?: string;
  status?: string;
  appointmentId?: string | number;
};

function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeNumber(value: unknown): number | null {
  const text = normalizeText(value);
  if (!text) return null;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeDate(value: unknown): string | null {
  const text = normalizeText(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function calculateBmi(heightCm: number | null, weightKg: number | null) {
  if (!heightCm || !weightKg || heightCm <= 0) return null;
  const heightM = heightCm / 100;
  return Number((weightKg / (heightM * heightM)).toFixed(2));
}

export async function getVitalsData(
  hname: string,
  date: string | null,
  doctor: string,
  options?: { includePendingVitals?: boolean },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  if (!doctor) {
    const doctors = date
      ? await pool.query(
        `SELECT doctor, MIN(appointment_time) AS first_time, COUNT(*)::int AS total
           FROM ${quoteIdentifier(APPOINTMENTS_TABLE)}
           WHERE appointment_date = $1
             AND status IN ('Scheduled', 'Rescheduled', 'Checked In', 'Vitals', 'Conslt', 'Lab', 'Pharmacy', 'Completed')
           GROUP BY doctor
           ORDER BY MIN(appointment_time) NULLS LAST, doctor ASC`,
        [date],
      )
      : await pool.query(
        `SELECT doctor, MIN(appointment_time) AS first_time, COUNT(*)::int AS total
           FROM ${quoteIdentifier(APPOINTMENTS_TABLE)}
           WHERE status IN ('Scheduled', 'Rescheduled', 'Checked In', 'Vitals', 'Conslt', 'Lab', 'Pharmacy', 'Completed')
           GROUP BY doctor
           ORDER BY MIN(appointment_time) NULLS LAST, doctor ASC`,
      );

    return doctors.rows;
  }

  const hasConsultationTable = await tableExists(pool, CONSULTATION_TABLE);
  const includePendingVitals = Boolean(options?.includePendingVitals);

  const dateFilter = date
    ? includePendingVitals
      ? `(
          a.appointment_date = $1::date
          OR (
            a.status IN ('Vitals', 'Checked In')
            AND a.appointment_date >= ($1::date - INTERVAL '7 days')
            AND a.appointment_date <= ($1::date + INTERVAL '7 days')
          )
        ) AND`
      : "a.appointment_date = $1 AND"
    : "";
  const doctorParamIdx = date ? "$2" : "$1";
  const orderClause = date
      ? "ORDER BY a.appointment_date DESC, a.appointment_time NULLS LAST, a.created_at DESC"
      : "ORDER BY a.appointment_date DESC, a.appointment_time NULLS LAST, a.created_at DESC";
  const queryParams = date ? [date, doctor] : [doctor];

  const consultationSelect = hasConsultationTable
    ? `dce.status AS consultation_status,
        dce.sended AS consultation_sended,
        (
          a.status IN ('Conslt', 'Pharmacy', 'Completed')
          OR LOWER(COALESCE(dce.status, '')) = 'completed'
          OR LOWER(COALESCE(dce.sended, '')) IN ('yes', 'true')
        ) AS is_vitals_locked`
    : `NULL::text AS consultation_status,
        NULL::text AS consultation_sended,
        (a.status IN ('Conslt', 'Pharmacy', 'Completed')) AS is_vitals_locked`;

  const consultationJoin = hasConsultationTable
    ? `LEFT JOIN LATERAL (
    SELECT dce.status, dce.sended
        FROM ${ quoteIdentifier(CONSULTATION_TABLE) } dce
        WHERE dce.token_number IS NOT NULL
          AND dce.token_number <> ''
  AND(
    dce.token_number:: text = a.id:: text
            OR(
      a.appointment_id_display IS NOT NULL
              AND a.appointment_id_display <> ''
              AND dce.token_number = a.appointment_id_display
    )
  )
        ORDER BY dce.id DESC
        LIMIT 1
      ) dce ON true`
    : "";

  const sql = `
    WITH appointment_rows AS (
      SELECT
        a.id AS appointment_id,
        a.appointment_date,
        a.appointment_time,
        a.time_slot_minutes,
        a.department,
        a.doctor,
        a.doctor_id AS appointment_doctor_id,
        a.consultation_type,
        a.consultation_fee,
        a.fee_master_id,
        COALESCE(NULLIF(TRIM(a.patient_id), ''), NULLIF(TRIM(p.patient_id), '')) AS appointment_patient_id,
        a.patient_name AS appointment_patient_name,
        a.patient_phone,
        a.reason,
        a.status AS appointment_status,
        a.created_at AS appointment_created_at,
        a.updated_at AS appointment_updated_at,
        a.reschedule_count,
        a.check_in_time AS appointment_check_in_time,
        a.appointment_number,
        a.appointment_id_display,
        a.queue_id,
        a.has_attendant,
        a.attendant_name,
        a.attendant_phone,
        a.attendant_gender,
        a.attendant_relation,
        p.id AS registration_id,
        p.patient_id AS registration_patient_id,
        COALESCE(NULLIF(TRIM(p.patient_name), ''), TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, ''))) AS registration_patient_name,
        COALESCE(p.mobile_country_code, '') || COALESCE(p.mobile, '') AS mobile,
        p.dob AS registration_dob,
        p.gender AS registration_gender,
        p.gender AS gender,
        a.patient_type,
        p.address,
        p.country,
        p.state,
        p.city,
        p.zip_code,
        p.email,
        p.phone_office,
        p.phone_resi,
        p.hn_number,
        p.number_of_visits,
        p.last_visit_date_time,
        p.last_visit_doctor_name,
        p.profession,
        p.preferred_payment_type,
        p.mediclaim_policy_available,
        p.policy_details,
        p.linked_patient_id,
        p.relationship_ship_linked_patient,
        p.active_from,
        p.inactive_from,
        p.inactive_reason,
        v.id AS vitals_id,
        v.dob AS dob,
        v.age AS age,
        v.registration_date,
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
        v.remarks,
        v.status AS vitals_status,
        v.created_at AS vitals_created_at,
        v.updated_at AS vitals_updated_at,
        ${consultationSelect}
      FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
      LEFT JOIN LATERAL (
        SELECT
          p.id, p.patient_id, p.patient_name, p.first_name, p.last_name,
          p.mobile_country_code, p.mobile, p.dob, p.gender, p.address,
          p.country, p.state, p.city, p.zip_code, p.email, p.phone_office,
          p.phone_resi, p.hn_number, p.number_of_visits, p.last_visit_date_time,
          p.last_visit_doctor_name, p.profession, p.preferred_payment_type,
          p.mediclaim_policy_available, p.policy_details, p.linked_patient_id,
          p.relationship_ship_linked_patient, p.active_from, p.inactive_from, p.inactive_reason
        FROM ${quoteIdentifier(PATIENTS_TABLE)} p
        WHERE (
          (a.patient_id IS NOT NULL AND a.patient_id <> '' AND a.patient_id = p.patient_id)
          OR (
            (a.patient_id IS NULL OR a.patient_id = '')
            AND (
              (
                a.patient_phone IS NOT NULL AND a.patient_phone <> ''
                AND (
                  regexp_replace(COALESCE(p.mobile_country_code, '') || COALESCE(p.mobile, ''), '\\D', '', 'g') = regexp_replace(a.patient_phone, '\\D', '', 'g')
                  OR regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g') = regexp_replace(a.patient_phone, '\\D', '', 'g')
                  OR (
                    length(regexp_replace(a.patient_phone, '\\D', '', 'g')) >= 10
                    AND length(regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g')) >= 10
                    AND RIGHT(regexp_replace(a.patient_phone, '\\D', '', 'g'), 10) = RIGHT(regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g'), 10)
                  )
                )
              )
              OR (
                a.patient_name IS NOT NULL AND a.patient_name <> ''
                AND (
                  LOWER(TRIM(a.patient_name)) = LOWER(TRIM(COALESCE(p.patient_name, '')))
                  OR LOWER(TRIM(a.patient_name)) = LOWER(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')))
                )
              )
            )
          )
        )
        ORDER BY
          (CASE WHEN a.patient_id IS NOT NULL AND a.patient_id = p.patient_id THEN 0 ELSE 1 END),
          (CASE WHEN a.patient_phone IS NOT NULL AND regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g') = regexp_replace(a.patient_phone, '\\D', '', 'g') THEN 0 ELSE 1 END),
          p.id DESC
        LIMIT 1
      ) p ON true
      LEFT JOIN ${quoteIdentifier(VITALS_TABLE)} v
        ON v.appointment_id = a.id
      ${consultationJoin}
      WHERE ${dateFilter}
        (${doctorParamIdx} = 'all' OR LOWER(TRIM(a.doctor)) = LOWER(TRIM(${doctorParamIdx})) OR LOWER(TRIM(regexp_replace(a.doctor, '^dr\\.?\\s*', '', 'i'))) = LOWER(TRIM(regexp_replace(${doctorParamIdx}, '^dr\\.?\\s*', '', 'i'))))
        AND a.status IN ('Scheduled', 'Rescheduled', 'Checked In', 'Vitals', 'Conslt', 'Lab', 'Pharmacy', 'Completed')
      ${orderClause}
      ${date ? "" : "LIMIT 500"}
    )
    SELECT * FROM appointment_rows
  `;

  const result = await pool.query(sql, queryParams);
  return result.rows;
}

export async function saveVitals(hname: string, body: VitalsInput) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  let patientId = normalizeText(body.patientId);
  const patientName = normalizeText(body.patientName);
  const dob = normalizeDate(body.dob);
  const age = normalizeNumber(body.age);
  const gender = normalizeText(body.gender);
  const heightCm = normalizeNumber(body.heightCm);
  const weightKg = normalizeNumber(body.weightKg);
  const temperature = normalizeNumber(body.temperature);
  const pulseRate = normalizeNumber(body.pulseRate);
  const respiratoryRate = normalizeNumber(body.respiratoryRate);
  const systolicBp = normalizeNumber(body.systolicBp);
  const diastolicBp = normalizeNumber(body.diastolicBp);
  const spo2 = normalizeNumber(body.spo2);
  const bloodSugar = normalizeNumber(body.bloodSugar);
  const remarks = normalizeText(body.remarks);
  const status = normalizeText(body.status) || "Active";

  if (!patientName) {
    throw new ValidationError("Patient name is required.");
  }

  const appointmentId = normalizeNumber(body.appointmentId);
  if (appointmentId || patientId) {
    const hasConsultationTable = await tableExists(pool, CONSULTATION_TABLE);
    const lockCheck = hasConsultationTable
      ? await pool.query<{
        appt_status: string;
        cons_status: string | null;
        cons_sended: string | null;
      }>(
        `SELECT a.status AS appt_status, dce.status AS cons_status, dce.sended AS cons_sended
           FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
           LEFT JOIN LATERAL (
             SELECT dce.status, dce.sended
             FROM ${quoteIdentifier(CONSULTATION_TABLE)} dce
             WHERE dce.token_number IS NOT NULL
               AND dce.token_number <> ''
               AND (
                 dce.token_number::text = a.id::text
                 OR (
                   a.appointment_id_display IS NOT NULL
                   AND a.appointment_id_display <> ''
                   AND dce.token_number = a.appointment_id_display
                 )
               )
             ORDER BY dce.id DESC
             LIMIT 1
           ) dce ON true
           WHERE ${appointmentId ? "a.id = $1" : "a.patient_id = $1"}
           LIMIT 1`,
        [appointmentId || patientId],
      )
      : await pool.query<{
        appt_status: string;
        cons_status: string | null;
        cons_sended: string | null;
      }>(
        `SELECT a.status AS appt_status, NULL::text AS cons_status, NULL::text AS cons_sended
           FROM ${quoteIdentifier(APPOINTMENTS_TABLE)} a
           WHERE ${appointmentId ? "a.id = $1" : "a.patient_id = $1"}
           LIMIT 1`,
        [appointmentId || patientId],
      );

    if (lockCheck.rows.length > 0) {
      const row = lockCheck.rows[0];
      const isLocked =
        ["Conslt", "Pharmacy", "Completed"].includes(row.appt_status) ||
        String(row.cons_status || "").toLowerCase() === "completed" ||
        ["yes", "true"].includes(String(row.cons_sended || "").toLowerCase());
      if (isLocked) {
        throw new ForbiddenError(
          "Vitals cannot be edited because the consultation is completed or sent to pharmacy.",
        );
      }
    }
  }

  if (!patientId || /^\d+$/.test(patientId)) {
    const result = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(PATIENTS_TABLE)} WHERE patient_id LIKE 'PID-%'`,
    );
    const count = Number(result.rows[0]?.cnt ?? 0);
    const generatedId = `PID-${String(count + 1).padStart(4, "0")}`;

    if (patientId && /^\d+$/.test(patientId)) {
      await pool.query(
        `UPDATE ${quoteIdentifier(PATIENTS_TABLE)} SET patient_id = $1 WHERE id = $2`,
        [generatedId, patientId],
      );
      await pool.query(
        `UPDATE ${quoteIdentifier(APPOINTMENTS_TABLE)} SET patient_id = $1 WHERE patient_id = $2`,
        [generatedId, patientId],
      );
    } else {
      const patientNameIsGenerated = await isColumnGenerated(
        pool,
        PATIENTS_TABLE,
        "patient_name",
      );
      if (patientNameIsGenerated) {
        await pool.query(
          `INSERT INTO ${quoteIdentifier(PATIENTS_TABLE)} (patient_id, first_name) VALUES ($1, $2) ON CONFLICT (patient_id) DO NOTHING`,
          [generatedId, patientName],
        );
      } else {
        await pool.query(
          `INSERT INTO ${quoteIdentifier(PATIENTS_TABLE)} (patient_id, patient_name) VALUES ($1, $2) ON CONFLICT (patient_id) DO NOTHING`,
          [generatedId, patientName],
        );
      }
    }
    patientId = generatedId;
  }

  if (appointmentId) {
    await pool.query(
      `UPDATE ${quoteIdentifier(APPOINTMENTS_TABLE)} SET status = 'Vitals', updated_at = NOW() WHERE id = $1 AND status NOT IN ('Conslt', 'Pharmacy', 'Completed')`,
      [appointmentId],
    );
  }

  const bmi = calculateBmi(heightCm, weightKg);

  const existing = appointmentId
    ? await pool.query<{ id: number }>(
      `SELECT id FROM ${quoteIdentifier(VITALS_TABLE)} WHERE appointment_id = $1 LIMIT 1`,
      [appointmentId],
    )
    : await pool.query<{ id: number }>(
      `SELECT id FROM ${quoteIdentifier(VITALS_TABLE)} WHERE patient_id = $1 AND appointment_id IS NULL LIMIT 1`,
      [patientId],
    );

  if ((existing.rowCount ?? 0) > 0) {
    const existingId = existing.rows[0].id;
    const updated = await pool.query(
      `UPDATE ${quoteIdentifier(VITALS_TABLE)}
       SET patient_name = $1, dob = $2, age = $3, gender = $4, height_cm = $5, weight_kg = $6,
           temperature = $7, pulse_rate = $8, respiratory_rate = $9, systolic_bp = $10, diastolic_bp = $11,
           spo2 = $12, blood_sugar = $13, bmi = $14, remarks = $15, status = $16,
           appointment_id = $17, patient_id = $18, updated_at = NOW()
       WHERE id = $19
       RETURNING *`,
      [
        patientName,
        dob,
        age,
        gender || null,
        heightCm,
        weightKg,
        temperature,
        pulseRate ? Math.trunc(pulseRate) : null,
        respiratoryRate ? Math.trunc(respiratoryRate) : null,
        systolicBp ? Math.trunc(systolicBp) : null,
        diastolicBp ? Math.trunc(diastolicBp) : null,
        spo2 ? Math.trunc(spo2) : null,
        bloodSugar,
        bmi,
        remarks || null,
        status,
        appointmentId || null,
        patientId,
        existingId,
      ],
    );
    publishTenantEvent(hname, ["vitals", "appointments"]);
    return { row: updated.rows[0], updated: true };
  }

  const inserted = await pool.query(
    `INSERT INTO ${quoteIdentifier(VITALS_TABLE)} (
       appointment_id, patient_id, patient_name, dob, age, gender,
       height_cm, weight_kg, temperature, pulse_rate, respiratory_rate,
       systolic_bp, diastolic_bp, spo2, blood_sugar, bmi, remarks, status
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     RETURNING *`,
    [
      appointmentId || null,
      patientId,
      patientName,
      dob,
      age,
      gender || null,
      heightCm,
      weightKg,
      temperature,
      pulseRate ? Math.trunc(pulseRate) : null,
      respiratoryRate ? Math.trunc(respiratoryRate) : null,
      systolicBp ? Math.trunc(systolicBp) : null,
      diastolicBp ? Math.trunc(diastolicBp) : null,
      spo2 ? Math.trunc(spo2) : null,
      bloodSugar,
      bmi,
      remarks || null,
      status,
    ],
  );

  publishTenantEvent(hname, ["vitals", "appointments"]);
  return { row: inserted.rows[0], updated: false };
}

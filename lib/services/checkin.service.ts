import type { Pool } from "pg";
import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { isColumnGenerated } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getHospitalTimezone,
  getNowTimeShortInTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";
import { splitPhoneNumber } from "@/lib/phone";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { ValidationError } from "@/lib/api/response";
import {
  normalizeDateStr,
  resolveConsultationFeeWithClient,
} from "@/lib/services/consultation-fee.service";

const TABLE_NAME = "appointments";
const PATIENTS_TABLE = "patient_registration";

async function generatePatientId(pool: Pool): Promise<string> {
  const result = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(PATIENTS_TABLE)} WHERE patient_id LIKE 'PID-%'`,
  );
  const count = Number(result.rows[0]?.cnt ?? 0);
  return `PID-${String(count + 1).padStart(4, "0")}`;
}

async function generateAppointmentNumber(
  pool: Pool,
  targetDate: string,
): Promise<number> {
  const result = await pool.query<{ max_num: string | null }>(
    `SELECT MAX(appointment_number) AS max_num
     FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE appointment_date = $1 AND (patient_type IS NULL OR patient_type <> 'walk-in')`,
    [targetDate],
  );
  return (Number(result.rows[0]?.max_num) || 0) + 1;
}

async function generateWalkInNumber(
  pool: Pool,
  targetDate: string,
): Promise<number> {
  const result = await pool.query<{ max_num: string | null }>(
    `SELECT MAX(appointment_number) AS max_num
     FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE appointment_date = $1 AND patient_type = 'walk-in'`,
    [targetDate],
  );
  return (Number(result.rows[0]?.max_num) || 0) + 1;
}

async function generateAppointmentDisplayId(
  pool: Pool,
  targetDate: string,
): Promise<string> {
  const dateCompact = targetDate.replace(/-/g, "");
  const result = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*) AS cnt
     FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE appointment_date = $1
       AND appointment_id_display LIKE 'APT-%'
       AND (patient_type IS NULL OR LOWER(patient_type) NOT LIKE '%walk%')`,
    [targetDate],
  );
  const seq = (Number(result.rows[0]?.cnt) || 0) + 1;
  return `APT-${dateCompact}-${String(seq).padStart(4, "0")}`;
}

async function generateQueueId(pool: Pool, targetDate: string): Promise<string> {
  const result = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(TABLE_NAME)} WHERE appointment_date = $1 AND queue_id IS NOT NULL`,
    [targetDate],
  );
  const seq = (Number(result.rows[0]?.cnt) || 0) + 1;
  return String(seq).padStart(3, "0");
}

async function insertMinimalPatient(
  pool: Pool,
  patientId: string,
  patientName: string,
  phone: string | null,
  countryCode: string | null,
) {
  const patientNameIsGenerated = await isColumnGenerated(
    pool,
    PATIENTS_TABLE,
    "patient_name",
  );
  if (patientNameIsGenerated) {
    await pool.query(
      `INSERT INTO ${quoteIdentifier(PATIENTS_TABLE)} (patient_id, first_name, mobile, mobile_country_code)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [patientId, patientName, phone, countryCode],
    );
  } else {
    await pool.query(
      `INSERT INTO ${quoteIdentifier(PATIENTS_TABLE)} (patient_id, patient_name, mobile, mobile_country_code)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [patientId, patientName, phone, countryCode],
    );
  }
}

export type CheckInInput = {
  patientName?: string;
  patientPhone?: string;
  department?: string;
  doctor?: string;
  consultationType?: string;
  patientId?: string;
  isWalkIn?: boolean;
  appointmentId?: number | string;
  appointmentDate?: string;
  appointmentTime?: string;
  hasAttendant?: boolean;
  attendantName?: string;
  attendantPhone?: string;
  attendantGender?: string;
  attendantRelation?: string;
};

export async function performCheckIn(hname: string, body: CheckInInput) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const {
    patientName,
    patientPhone,
    department,
    doctor,
    consultationType: bodyConsultationType,
    patientId: bodyPatientId,
    isWalkIn,
    appointmentId: bodyAppointmentId,
    appointmentDate,
    appointmentTime,
    hasAttendant,
    attendantName,
    attendantPhone,
    attendantGender,
    attendantRelation,
  } = body;

  if (isWalkIn) {
    if (!patientName || !department || !doctor) {
      throw new ValidationError(
        "Walk-in registration requires patientName, department, and doctor.",
      );
    }

    let resolvedPatientId = bodyPatientId;
    let existingIdByPhone: number | null = null;
    let checkedPhoneLookup = false;

    if (resolvedPatientId && /^\d+$/.test(resolvedPatientId)) {
      existingIdByPhone = Number(resolvedPatientId);
      resolvedPatientId = "";
    }

    if (patientPhone) {
      checkedPhoneLookup = true;
      const parsed = splitPhoneNumber(patientPhone);
      const existingByPhone = await pool.query<{ id: number; patient_id: string | null }>(
        `SELECT id, patient_id FROM ${quoteIdentifier(PATIENTS_TABLE)}
         WHERE (regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = $1
                AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = ''))
            OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = regexp_replace($3, '\\D', '', 'g')
         LIMIT 1`,
        [parsed.phoneNumber, parsed.countryCode, patientPhone],
      );
      if ((existingByPhone.rowCount ?? 0) > 0) {
        existingIdByPhone = existingByPhone.rows[0].id;
        const dbPatientId = existingByPhone.rows[0].patient_id;
        if (dbPatientId && !/^\d+$/.test(dbPatientId)) {
          resolvedPatientId = String(dbPatientId);
        }
      }
    }

    if (!resolvedPatientId) {
      resolvedPatientId = await generatePatientId(pool);
      if (existingIdByPhone) {
        await pool.query(
          `UPDATE ${quoteIdentifier(PATIENTS_TABLE)} SET patient_id = $1 WHERE id = $2`,
          [resolvedPatientId, existingIdByPhone],
        );
      } else {
        const parsed = splitPhoneNumber(patientPhone);
        const phone = parsed.phoneNumber;
        const countryCode = parsed.countryCode;

        if (phone && !checkedPhoneLookup) {
          const existingPhone = await pool.query<{ patient_id: string | null }>(
            `SELECT patient_id FROM ${quoteIdentifier(PATIENTS_TABLE)}
             WHERE regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
             LIMIT 1`,
            [phone],
          );
          if ((existingPhone.rowCount ?? 0) > 0) {
            if (existingPhone.rows[0].patient_id) {
              resolvedPatientId = String(existingPhone.rows[0].patient_id);
            }
          } else {
            try {
              await insertMinimalPatient(
                pool,
                resolvedPatientId,
                patientName,
                phone || null,
                countryCode || null,
              );
            } catch {
              // Ignore concurrent insert conflict
            }
          }
        } else {
          try {
            await insertMinimalPatient(
              pool,
              resolvedPatientId,
              patientName,
              phone || null,
              countryCode || null,
            );
          } catch {
            // Ignore concurrent insert conflict
          }
        }
      }
    }

    const today = appointmentDate || getTodayInTimezone(tz.timezone);
    const dayName = new Date(today).toLocaleDateString("en-US", {
      weekday: "long",
    });
    const currentTime =
      appointmentTime || getNowTimeShortInTimezone(tz.timezone);

    const walkInNum = await generateWalkInNumber(pool, today);
    const dateCompact = today.replace(/-/g, "");
    const walkInDisplayId = `WK-${dateCompact}-${String(walkInNum).padStart(4, "0")}`;
    const queueIdValue = await generateQueueId(pool, today);

    const consultationType =
      String(bodyConsultationType ?? "").trim() || "General Consultation";
    const resolvedFee = await resolveConsultationFeeWithClient(pool, {
      doctorName: doctor,
      consultationType,
      consultationDate: today,
    });

    const apptResult = await pool.query<{ id: number }>(
      `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (
         appointment_date, appointment_day, department, doctor, doctor_id,
         consultation_type, consultation_fee, fee_master_id, patient_name,
         patient_id, patient_phone, appointment_time, patient_type, check_in_time,
         appointment_number, appointment_id_display, queue_id, status,
         has_attendant, attendant_name, attendant_phone, attendant_gender, attendant_relation
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW(),$14,$15,$16,'Checked In',$17,$18,$19,$20,$21)
       RETURNING id`,
      [
        today,
        dayName,
        department,
        doctor,
        resolvedFee.doctorId,
        consultationType,
        resolvedFee.found ? resolvedFee.consultationFee : null,
        resolvedFee.feeMasterId,
        patientName,
        resolvedPatientId,
        patientPhone || null,
        currentTime,
        "walk-in",
        walkInNum,
        walkInDisplayId,
        queueIdValue,
        Boolean(hasAttendant),
        attendantName || null,
        attendantPhone || null,
        attendantGender || null,
        attendantRelation || null,
      ],
    );

    publishTenantEvent(hname, ["appointments", "vitals"]);
    return {
      success: true,
      patientId: resolvedPatientId,
      appointmentId: apptResult.rows[0]?.id,
      appointmentNumber: walkInDisplayId,
      queueId: queueIdValue,
      consultationType,
      consultationFee: resolvedFee.found ? resolvedFee.consultationFee : null,
    };
  }

  if (!patientName || !department || !doctor) {
    throw new ValidationError(
      "Patient name, department, and doctor are required for check-in check.",
    );
  }

  const today = appointmentDate || getTodayInTimezone(tz.timezone);
  type ApptRecordType = {
    id: number;
    appointment_date: string | Date | null;
    patient_id: string | null;
    patient_name: string;
    patient_phone: string | null;
    appointment_number: number | null;
    appointment_id_display: string | null;
    queue_id: string | null;
    consultation_type: string | null;
    consultation_fee: string | number | null;
    fee_master_id: number | null;
    doctor_id: number | null;
  };
  let apptRecord: ApptRecordType | null = null;

  if (bodyAppointmentId) {
    const directResult = await pool.query(
      `SELECT id, appointment_date, patient_id, patient_name, patient_phone, appointment_number, appointment_id_display, queue_id, consultation_type, consultation_fee, fee_master_id, doctor_id
       FROM ${quoteIdentifier(TABLE_NAME)} WHERE id = $1 LIMIT 1`,
      [bodyAppointmentId],
    );
    if ((directResult.rowCount ?? 0) > 0) {
      apptRecord = directResult.rows[0] as ApptRecordType;
    }
  }

  if (!apptRecord) {
    let queryStr = `
      SELECT id, appointment_date, patient_id, patient_name, patient_phone, appointment_number, appointment_id_display, queue_id, consultation_type, consultation_fee, fee_master_id, doctor_id
      FROM ${quoteIdentifier(TABLE_NAME)}
      WHERE LOWER(patient_name) = LOWER($1)
        AND appointment_date = $2
        AND LOWER(doctor) = LOWER($3)
        AND LOWER(department) = LOWER($4)
        AND status IN ('Scheduled', 'Rescheduled')
    `;
    const queryParams: unknown[] = [
      patientName.trim(),
      today,
      doctor.trim(),
      department.trim(),
    ];

    if (patientPhone && patientPhone.trim()) {
      queryStr += ` AND (patient_phone = $5 OR regexp_replace(patient_phone, '\\D', '', 'g') = regexp_replace($5, '\\D', '', 'g'))`;
      queryParams.push(patientPhone.trim());
    }
    queryStr += ` ORDER BY appointment_time ASC LIMIT 1`;

    const result = await pool.query(queryStr, queryParams);
    if ((result.rowCount ?? 0) > 0) {
      apptRecord = result.rows[0] as ApptRecordType;
    }
  }

  if (!apptRecord) {
    return { type: "walk-in" as const };
  }

  let apptNum = apptRecord.appointment_number;
  if (!apptNum) {
    apptNum = await generateAppointmentNumber(pool, today);
  }

  let apptIdDisplay = apptRecord.appointment_id_display;
  if (!apptIdDisplay) {
    apptIdDisplay = await generateAppointmentDisplayId(pool, today);
  }
  const queueIdValue = await generateQueueId(pool, today);

  const scheduledDate =
    normalizeDateStr(apptRecord.appointment_date) || today;
  const scheduledConsType =
    String(bodyConsultationType ?? "").trim() ||
    apptRecord.consultation_type ||
    "General Consultation";

  const resolvedScheduledFee =
    apptRecord.consultation_fee !== null &&
    apptRecord.consultation_fee !== undefined &&
    Number(apptRecord.consultation_fee) > 0
      ? null
      : await resolveConsultationFeeWithClient(pool, {
          doctorId: apptRecord.doctor_id,
          doctorName: doctor,
          consultationType: scheduledConsType,
          consultationDate: scheduledDate,
        });

  await pool.query(
    `UPDATE ${quoteIdentifier(TABLE_NAME)}
     SET check_in_time = NOW(),
         status = 'Checked In',
         appointment_number = $1,
         appointment_id_display = $3,
         queue_id = $4,
         updated_at = NOW(),
         has_attendant = $5,
         attendant_name = $6,
         attendant_phone = $7,
         attendant_gender = $8,
         attendant_relation = $9,
         doctor_id = COALESCE($10, doctor_id),
         consultation_type = COALESCE($11, consultation_type),
         consultation_fee = COALESCE(consultation_fee, $12),
         fee_master_id = COALESCE(fee_master_id, $13)
     WHERE id = $2`,
    [
      apptNum,
      apptRecord.id,
      apptIdDisplay,
      queueIdValue,
      Boolean(hasAttendant),
      attendantName || null,
      attendantPhone || null,
      attendantGender || null,
      attendantRelation || null,
      resolvedScheduledFee?.doctorId ?? null,
      scheduledConsType,
      resolvedScheduledFee?.found ? resolvedScheduledFee.consultationFee : null,
      resolvedScheduledFee?.feeMasterId ?? null,
    ],
  );

  let resolvedPatientId = apptRecord.patient_id ?? "";

  if (resolvedPatientId) {
    const existingByPid = await pool.query(
      `SELECT patient_id FROM ${quoteIdentifier(PATIENTS_TABLE)} WHERE patient_id = $1 LIMIT 1`,
      [resolvedPatientId],
    );
    if ((existingByPid.rowCount ?? 0) === 0) {
      resolvedPatientId = "";
    }
  }

  let existingIdByPhone: number | null = null;
  if (!resolvedPatientId && apptRecord.patient_phone) {
    const existingByPhone = await pool.query<{ id: number; patient_id: string | null }>(
      `SELECT id, patient_id FROM ${quoteIdentifier(PATIENTS_TABLE)}
       WHERE regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
       LIMIT 1`,
      [apptRecord.patient_phone],
    );
    if ((existingByPhone.rowCount ?? 0) > 0) {
      existingIdByPhone = existingByPhone.rows[0].id;
      resolvedPatientId = String(existingByPhone.rows[0].patient_id ?? "");
    }
  }

  if (!resolvedPatientId) {
    resolvedPatientId = await generatePatientId(pool);
    if (existingIdByPhone) {
      await pool.query(
        `UPDATE ${quoteIdentifier(PATIENTS_TABLE)} SET patient_id = $1 WHERE id = $2`,
        [resolvedPatientId, existingIdByPhone],
      );
    } else {
      const parsedPhone = splitPhoneNumber(apptRecord.patient_phone);
      try {
        await insertMinimalPatient(
          pool,
          resolvedPatientId,
          apptRecord.patient_name,
          parsedPhone.phoneNumber || null,
          parsedPhone.countryCode || null,
        );
      } catch {
        // Ignore conflict if mobile already exists
      }
    }
  }

  if (!apptRecord.patient_id || apptRecord.patient_id !== resolvedPatientId) {
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAME)} SET patient_id = $1, updated_at = NOW() WHERE id = $2`,
      [resolvedPatientId, apptRecord.id],
    );
  }

  if (resolvedPatientId) {
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAME)}
       SET patient_id = $1, updated_at = NOW()
       WHERE (patient_id IS NULL OR patient_id = '')
         AND (
           (patient_phone IS NOT NULL AND patient_phone <> '' AND (
             regexp_replace(patient_phone, '\\D', '', 'g') = regexp_replace($2, '\\D', '', 'g')
             OR (length(regexp_replace(patient_phone, '\\D', '', 'g')) >= 10 AND length(regexp_replace($2, '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(patient_phone, '\\D', '', 'g'), 10) = RIGHT(regexp_replace($2, '\\D', '', 'g'), 10))
           ))
           OR (patient_name IS NOT NULL AND patient_name <> '' AND LOWER(TRIM(patient_name)) = LOWER(TRIM($3)))
         )`,
      [resolvedPatientId, apptRecord.patient_phone || "", apptRecord.patient_name || ""],
    );
  }

  publishTenantEvent(hname, ["appointments", "vitals"]);
  return {
    type: "scheduled" as const,
    appointmentId: apptRecord.id,
    appointmentNumber: apptIdDisplay,
    queueId: queueIdValue,
    patientId: resolvedPatientId,
    patientName: apptRecord.patient_name,
  };
}

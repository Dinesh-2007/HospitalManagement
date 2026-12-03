import type { Pool } from "pg";
import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { isColumnGenerated, tableExists } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDayNameInTimezone,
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

      if (!resolvedPatientId && patientPhone) {
        checkedPhoneLookup = true;
        const parsed = splitPhoneNumber(patientPhone);
        const existingByPhone = await pool.query<{ id: number; patient_id: string | null }>(
          `SELECT id, patient_id FROM ${quoteIdentifier(PATIENTS_TABLE)}
         WHERE (
           (regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = $1
            AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = ''))
           OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = regexp_replace($3, '\\D', '', 'g')
         )
         ORDER BY
           (CASE WHEN LOWER(TRIM(COALESCE(patient_name, TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))))) = LOWER($4) THEN 0 ELSE 1 END),
           (CASE WHEN linked_patient_id IS NULL OR TRIM(linked_patient_id) = '' THEN 0 ELSE 1 END),
           id ASC
         LIMIT 1`,
          [parsed.phoneNumber, parsed.countryCode, patientPhone, patientName.trim()],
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

      // Revalidate doctor availability & capacity before inserting walk-in
      const availability = await getDepartmentDoctorAvailability(hname);
      const targetDoc = availability.departments
        .flatMap((d) => d.doctors)
        .find(
          (d) =>
            d.name.trim().toLowerCase() === doctor.trim().toLowerCase() &&
            d.department.trim().toLowerCase() === department.trim().toLowerCase(),
        );
      if (targetDoc && targetDoc.availabilityStatus !== "Available") {
        throw new ValidationError(
          `Dr. ${targetDoc.name} is currently ${targetDoc.availabilityStatus.toLowerCase()} (${targetDoc.availabilityReason}).`,
        );
      }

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

  export type DoctorAvailabilityStatus = "Available" | "Full" | "Unavailable";

  export type DoctorAvailabilityItem = {
    name: string;
    code: string;
    department: string;
    specialization: string;
    totalAppointments: number;
    checkedIn: number;
    walkedOut: number;
    remainingAppointments: number | null;
    appointmentLimit: number | null;
    patientsWaiting: number;
    availabilityStatus: DoctorAvailabilityStatus;
    availabilityReason: string;
    scheduleWindow: string | null;
  };

  export type DepartmentAvailabilitySummary = {
    name: string;
    code: string;
    totalDoctors: number;
    availableDoctors: number;
    patientsWaiting: number;
    isAvailable: boolean;
    doctors: DoctorAvailabilityItem[];
  };

  export type CheckInAvailabilityResponse = {
    today: string;
    timezone: string;
    departments: DepartmentAvailabilitySummary[];
  };

  function parseDaysList(value: unknown): string[] {
    if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
    if (typeof value === "string" && value.trim()) {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          return parsed.map((v) => String(v).trim()).filter(Boolean);
        }
      } catch {
        return value
          .replace(/[\[\]"]/g, "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
      }
    }
    return [];
  }

  function parseTimeToMinutes(timeStr: string): number | null {
    const clean = timeStr.trim().slice(0, 5);
    const match = /^(\d{1,2}):(\d{2})$/.exec(clean);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return null;
    }
    return h * 60 + m;
  }

  function isTimestampActiveNow(
    activeFromRaw: unknown,
    inactiveFromRaw: unknown,
    nowDate: Date,
  ): { active: boolean; reason: string } {
    if (activeFromRaw) {
      const activeFrom = new Date(String(activeFromRaw));
      if (!Number.isNaN(activeFrom.getTime()) && nowDate < activeFrom) {
        return { active: false, reason: "Not yet active" };
      }
    }
    if (inactiveFromRaw) {
      const inactiveFrom = new Date(String(inactiveFromRaw));
      if (!Number.isNaN(inactiveFrom.getTime()) && nowDate >= inactiveFrom) {
        return { active: false, reason: "Inactive" };
      }
    }
    return { active: true, reason: "" };
  }

  export async function getDepartmentDoctorAvailability(
    hname: string,
  ): Promise<CheckInAvailabilityResponse> {
    const pool = await getTenantDB(hname);
    const tz = await getHospitalTimezone(hname);
    await ensureTenantSchema(pool, hname);

    const today = getTodayInTimezone(tz.timezone);
    const dayName = getDayNameInTimezone(tz.timezone);
    const nowTime = getNowTimeShortInTimezone(tz.timezone);
    const nowMinutes = parseTimeToMinutes(nowTime);
    const nowDate = new Date();

    const [hasDeptTable, hasDoctorTable, hasScheduleTable] = await Promise.all([
      tableExists(pool, "department_master"),
      tableExists(pool, "consultant_doctor_master"),
      tableExists(pool, "consultant_doctor_schedule"),
    ]);

    const [deptRes, doctorRes, scheduleRes, apptRes, overrideRes] = await Promise.all([
      hasDeptTable
        ? pool.query<Record<string, unknown>>(
          `SELECT * FROM ${quoteIdentifier("department_master")} ORDER BY id ASC`,
        )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      hasDoctorTable
        ? pool.query<Record<string, unknown>>(
          `SELECT * FROM ${quoteIdentifier("consultant_doctor_master")} ORDER BY id ASC`,
        )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      hasScheduleTable
        ? pool.query<Record<string, unknown>>(
          `SELECT * FROM ${quoteIdentifier("consultant_doctor_schedule")} ORDER BY id ASC`,
        )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      pool.query<Record<string, unknown>>(
        `SELECT doctor, department, status, check_in_time
       FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE appointment_date = $1
         AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')`,
        [today],
      ),
      pool
        .query<{ doctor_name: string; status: string; reason: string | null }>(
          `SELECT doctor_name, status, reason
         FROM doctor_status_overrides
         WHERE effective_date = $1::date`,
          [today],
        )
        .catch(() => ({ rows: [] as { doctor_name: string; status: string; reason: string | null }[] })),
    ]);

    const overrideMap = new Map<string, { status: string; reason: string | null }>();
    for (const ov of overrideRes.rows) {
      const key = String(ov.doctor_name ?? "").trim().toLowerCase();
      if (key) {
        overrideMap.set(key, {
          status: String(ov.status ?? ""),
          reason: ov.reason ? String(ov.reason) : null,
        });
      }
    }

    // Index today's appointments by normalized doctor name
    const statsByDoctor = new Map<
      string,
      { total: number; checkedIn: number; walkedOut: number }
    >();
    for (const row of apptRes.rows) {
      const docKey = String(row.doctor ?? "").trim().toLowerCase();
      if (!docKey) continue;
      const current = statsByDoctor.get(docKey) ?? {
        total: 0,
        checkedIn: 0,
        walkedOut: 0,
      };
      current.total += 1;
      const status = String(row.status ?? "").trim().toLowerCase();
      const hasCheckIn =
        Boolean(row.check_in_time) ||
        [
          "checked in",
          "vitals",
          "conslt",
          "lab",
          "pharmacy",
          "completed",
          "walked out",
          "walkedout",
        ].includes(status);
      if (hasCheckIn) current.checkedIn += 1;
      if (status === "walked out" || status === "walkedout" || status === "completed") {
        current.walkedOut += 1;
      }
      statsByDoctor.set(docKey, current);
    }

    // Group schedules by normalized doctor name
    const schedulesByDoctor = new Map<string, Record<string, unknown>[]>();
    for (const sched of scheduleRes.rows) {
      const docKey = String(
        sched.consultant_doctor_name ?? sched.consultantDoctorName ?? "",
      )
        .trim()
        .toLowerCase();
      if (!docKey) continue;
      const list = schedulesByDoctor.get(docKey) ?? [];
      list.push(sched);
      schedulesByDoctor.set(docKey, list);
    }

    // Build department map from department_master
    const deptMap = new Map<
      string,
      { name: string; code: string; doctors: DoctorAvailabilityItem[] }
    >();
    for (const row of deptRes.rows) {
      const name = String(
        row.department_type ??
        row.departmentType ??
        row.department_name ??
        row.name ??
        row.code ??
        "",
      ).trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!deptMap.has(key)) {
        deptMap.set(key, {
          name,
          code: String(row.code ?? "").trim(),
          doctors: [],
        });
      }
    }

    // Evaluate each doctor's availability & queue stats
    for (const row of doctorRes.rows) {
      const name = String(
        row.doctor_consultant_name ??
        row.doctorConsultantName ??
        row.consultant_doctor_name ??
        row.name ??
        "",
      ).trim();
      if (!name) continue;

      const deptName = String(
        row.clinic ?? row.department ?? row.department_type ?? row.departmentType ?? "",
      ).trim();
      if (!deptName) continue;

      const deptKey = deptName.toLowerCase();
      if (!deptMap.has(deptKey)) {
        deptMap.set(deptKey, { name: deptName, code: "", doctors: [] });
      }

      const docKey = name.toLowerCase();
      const stats = statsByDoctor.get(docKey) ?? {
        total: 0,
        checkedIn: 0,
        walkedOut: 0,
      };
      const patientsWaiting = Math.max(0, stats.checkedIn - stats.walkedOut);

      const activeState = isTimestampActiveNow(
        row.active_from ?? row.activeFrom,
        row.inactive_from ?? row.inactiveFrom,
        nowDate,
      );

      const docSchedules = schedulesByDoctor.get(docKey) ?? [];
      const matchingTodaySchedules = docSchedules.filter((s) => {
        const schedActive = isTimestampActiveNow(
          s.active_from ?? s.activeFrom,
          s.inactive_from ?? s.inactiveFrom,
          nowDate,
        );
        if (!schedActive.active) return false;

        const fromDate = normalizeDateStr(
          s.appointment_from_date ?? s.appointmentFromDate,
        );
        const toDate = normalizeDateStr(
          s.appointment_to_date ?? s.appointmentToDate,
        );
        if (fromDate && today < fromDate) return false;
        if (toDate && today > toDate) return false;

        const days = parseDaysList(s.days_available ?? s.daysAvailable);
        if (days.length > 0 && !days.some((d) => d.toLowerCase() === dayName.toLowerCase())) {
          return false;
        }
        return true;
      });

      // Check time window on matching schedules
      let scheduleWindow: string | null = null;
      let hasActiveTimeWindow = false;
      let shiftEnded = false;
      let slotCapacityFromSchedule: number | null = null;

      for (const s of matchingTodaySchedules) {
        const fromTime = String(s.available_time_from ?? s.availableTimeFrom ?? "").trim().slice(0, 5);
        const toTime = String(s.available_time_to ?? s.availableTimeTo ?? "").trim().slice(0, 5);
        const fromMin = fromTime ? parseTimeToMinutes(fromTime) : null;
        const toMin = toTime ? parseTimeToMinutes(toTime) : null;
        const slotMinutes = Number(s.time_slot_minutes ?? s.timeSlotMinutes ?? 0);

        if (fromTime && toTime && !scheduleWindow) {
          scheduleWindow = `${fromTime} – ${toTime}`;
        }

        if (fromMin !== null && toMin !== null && slotMinutes > 0 && toMin > fromMin) {
          const slots = Math.floor((toMin - fromMin) / slotMinutes);
          slotCapacityFromSchedule = (slotCapacityFromSchedule ?? 0) + slots;
        }

        if (toMin !== null && nowMinutes !== null && nowMinutes > toMin) {
          shiftEnded = true;
        } else {
          hasActiveTimeWindow = true;
        }
      }

      const rawLimit = Number(
        row.appointment_schedule_limit ?? row.appointmentScheduleLimit ?? 0,
      );
      const appointmentLimit =
        Number.isFinite(rawLimit) && rawLimit > 0
          ? rawLimit
          : slotCapacityFromSchedule !== null && slotCapacityFromSchedule > 0
            ? slotCapacityFromSchedule
            : null;

      const remainingAppointments =
        appointmentLimit !== null ? Math.max(0, appointmentLimit - stats.total) : null;

      let availabilityStatus: DoctorAvailabilityStatus = "Available";
      let availabilityReason = "Available today";
      const manualOverride = overrideMap.get(docKey) ?? null;

      if (!activeState.active) {
        availabilityStatus = "Unavailable";
        availabilityReason = activeState.reason;
      } else if (manualOverride) {
        if (
          manualOverride.status === "On Break" ||
          manualOverride.status === "Off Duty" ||
          manualOverride.status === "Unavailable"
        ) {
          availabilityStatus = "Unavailable";
          availabilityReason = manualOverride.reason || manualOverride.status;
        } else if (remainingAppointments !== null && remainingAppointments <= 0) {
          availabilityStatus = "Full";
          availabilityReason = "Appointment limit reached";
        }
      } else if (matchingTodaySchedules.length === 0) {
        availabilityStatus = "Unavailable";
        availabilityReason = "No schedule today";
      } else if (!hasActiveTimeWindow && shiftEnded) {
        availabilityStatus = "Unavailable";
        availabilityReason = "Shift ended";
      } else if (remainingAppointments !== null && remainingAppointments <= 0) {
        availabilityStatus = "Full";
        availabilityReason = "Appointment limit reached";
      }

      deptMap.get(deptKey)!.doctors.push({
        name,
        code: String(row.code ?? "").trim(),
        department: deptName,
        specialization: String(row.specialization ?? "").trim(),
        totalAppointments: stats.total,
        checkedIn: stats.checkedIn,
        walkedOut: stats.walkedOut,
        remainingAppointments,
        appointmentLimit,
        patientsWaiting,
        availabilityStatus,
        availabilityReason,
        scheduleWindow,
      });
    }

    const departments: DepartmentAvailabilitySummary[] = Array.from(deptMap.values())
      .map((dept) => {
        const totalDoctors = dept.doctors.length;
        const availableDoctors = dept.doctors.filter(
          (d) => d.availabilityStatus === "Available",
        ).length;
        const patientsWaiting = dept.doctors.reduce(
          (sum, d) => sum + d.patientsWaiting,
          0,
        );
        return {
          name: dept.name,
          code: dept.code,
          totalDoctors,
          availableDoctors,
          patientsWaiting,
          isAvailable: availableDoctors > 0,
          doctors: dept.doctors,
        };
      })
      .filter((dept) => dept.isAvailable && dept.availableDoctors > 0);

    return {
      today,
      timezone: tz.timezone,
      departments,
    };
  }

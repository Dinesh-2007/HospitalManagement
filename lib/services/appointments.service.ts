import type { Pool, PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { columnExists, tableExists } from "@/lib/db/helpers";
import { ensureTenantSchema } from "@/lib/db/schema";
import {
  quoteIdentifier,
  tableNameFromCardTitle,
} from "@/lib/master-form-table";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/api/response";
import { parsePagination } from "@/lib/validation/parse";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import {
  normalizeDateStr,
  resolveConsultationFeeWithClient,
} from "@/lib/services/consultation-fee.service";

export type AppointmentRecord = {
  appointmentId?: string | number;
  appointmentDate?: string;
  appointmentDay?: string;
  department?: string;
  doctor?: string;
  consultationType?: string;
  patientId?: string;
  patientName?: string;
  patientPhone?: string;
  appointmentTime?: string;
  timeSlotMinutes?: string | number;
  reason?: string;
  cancelledByRole?: string;
  cancelledByName?: string;
  cancelledByUsername?: string;
  cancellationReason?: string;
  transferToDoctor?: string;
  transferredByName?: string;
  transferredByUsername?: string;
};

type CancellationMeta = {
  cancelledByRole: string | null;
  cancelledByName: string | null;
  cancelledByUsername: string | null;
  cancellationReason: string | null;
};

type AppointmentRow = {
  id: number;
  appointment_date: string;
  appointment_day: string | null;
  department: string;
  doctor: string;
  doctor_id?: number | null;
  consultation_type?: string | null;
  consultation_fee?: string | number | null;
  fee_master_id?: number | null;
  patient_id: string | null;
  patient_name: string;
  patient_phone: string | null;
  appointment_time: string | null;
  appointment_end_time: string | null;
  time_slot_minutes: number | null;
  reason: string | null;
  status: string;
};

type ScheduleRow = {
  doctorName: string;
  fromDate: string;
  toDate: string;
  fromTime: string;
  toTime: string;
  days: string[];
  slotMinutes: number;
};

type Slot = {
  start: string;
  end: string;
};

const TABLE_NAME = "appointments";
const PATIENT_TABLE = "patient_registration";
const DOCTOR_TABLE = tableNameFromCardTitle("Consultant / Doctor Master");
const SCHEDULE_TABLE = tableNameFromCardTitle("Consultant / Doctor Schedule");
const TRANSFER_TABLE = "appointment_transfer_history";
const NOTIFICATION_TABLE = "patient_notifications";
const AUDIT_TABLE = "appointment_audit_logs";

const ACTIVE_STATUSES_SQL =
  "('Scheduled', 'Rescheduled', 'Checked In', 'Vitals', 'Conslt', 'Lab', 'Pharmacy', 'Completed')";

function isValidDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function normalizeTime(value: string) {
  const match = String(value ?? "")
    .trim()
    .match(/^(\d{1,2}):(\d{2})/);
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return "";
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return "";
  if (hours === 24 && minutes > 0) return "";
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function isValidTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || value === "24:00";
}

function timeToMinutes(value: string) {
  const norm = normalizeTime(value);
  if (!norm) return 0;
  const [hours, minutes] = norm.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(value: number) {
  const clamped = Math.min(1440, Math.max(0, value));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function addMinutes(value: string, minutesToAdd: number) {
  return minutesToTime(timeToMinutes(value) + minutesToAdd);
}

function parseDoctorNames(value: string) {
  return Array.from(
    new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

function normalizeDateKey(value: unknown) {
  return normalizeDateStr(value) || String(value ?? "").trim();
}

function dayNameForDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(
    new Date(year, month - 1, day),
  );
}

function readText(row: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value !== null && value !== undefined && String(value).trim()) {
      return String(value).trim();
    }
  }
  return "";
}

function readDays(value: unknown) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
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

function normalizeScheduleRow(row: Record<string, unknown>): ScheduleRow {
  return {
    doctorName: readText(row, [
      "consultant_doctor_name",
      "consultantDoctorName",
    ]),
    fromDate: normalizeDateKey(
      readText(row, ["appointment_from_date", "appointmentFromDate"]),
    ),
    toDate: normalizeDateKey(
      readText(row, ["appointment_to_date", "appointmentToDate"]),
    ),
    fromTime: normalizeTime(
      readText(row, ["available_time_from", "availableTimeFrom"]),
    ),
    toTime: normalizeTime(
      readText(row, ["available_time_to", "availableTimeTo"]),
    ),
    days: readDays(row.days_available ?? row.daysAvailable),
    slotMinutes:
      Number(readText(row, ["time_slot_minutes", "timeSlotMinutes"])) || 10,
  };
}

function generateSlots(schedule: ScheduleRow, appointmentDate: string) {
  if (!schedule.fromTime || !schedule.toTime) return [];
  if (schedule.fromDate && appointmentDate < schedule.fromDate) return [];
  if (schedule.toDate && appointmentDate > schedule.toDate) return [];
  const dayName = dayNameForDate(appointmentDate);
  if (schedule.days.length > 0 && !schedule.days.includes(dayName)) return [];

  const slots: Slot[] = [];
  let end = timeToMinutes(schedule.toTime);
  if (end === 0 || schedule.toTime === "23:59" || schedule.toTime === "24:00") {
    end = 1440;
  }
  for (
    let cursor = timeToMinutes(schedule.fromTime);
    cursor + schedule.slotMinutes <= end;
    cursor += schedule.slotMinutes
  ) {
    slots.push({
      start: minutesToTime(cursor),
      end: minutesToTime(cursor + schedule.slotMinutes),
    });
  }
  return slots;
}

function formatDateForMessage(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

function formatTimeForMessage(value: string) {
  const [hoursText, minutesText] = value.split(":");
  const date = new Date();
  date.setHours(Number(hoursText), Number(minutesText), 0, 0);
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(/\s/g, " ");
}

async function insertAudit(
  pool: Pool | PoolClient,
  values: {
    appointmentId?: number | null;
    patientId?: string | null;
    patientName?: string | null;
    patientPhone?: string | null;
    action: string;
    oldDoctor?: string | null;
    newDoctor?: string | null;
    appointmentDate?: string | null;
    oldStartTime?: string | null;
    oldEndTime?: string | null;
    newStartTime?: string | null;
    newEndTime?: string | null;
    performedByRole?: string | null;
    performedByName?: string | null;
    performedByUsername?: string | null;
    remarks?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await pool.query(
    `INSERT INTO ${quoteIdentifier(AUDIT_TABLE)} (
       appointment_id, patient_id, patient_name, patient_phone, action,
       old_doctor, new_doctor, appointment_date, old_start_time, old_end_time,
       new_start_time, new_end_time, performed_by_role, performed_by_name,
       performed_by_username, remarks, metadata
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)`,
    [
      values.appointmentId ?? null,
      values.patientId ?? null,
      values.patientName ?? null,
      values.patientPhone ?? null,
      values.action,
      values.oldDoctor ?? null,
      values.newDoctor ?? null,
      values.appointmentDate ?? null,
      values.oldStartTime ?? null,
      values.oldEndTime ?? null,
      values.newStartTime ?? null,
      values.newEndTime ?? null,
      values.performedByRole ?? null,
      values.performedByName ?? null,
      values.performedByUsername ?? null,
      values.remarks ?? null,
      JSON.stringify(values.metadata ?? {}),
    ],
  );
}

async function getDoctorRows(pool: Pool | PoolClient) {
  if (!(await tableExists(pool, DOCTOR_TABLE))) return [];
  const result = await pool.query(
    `SELECT * FROM ${quoteIdentifier(DOCTOR_TABLE)} ORDER BY id DESC`,
  );
  return result.rows
    .map((row) => ({
      name: readText(row, [
        "doctor_consultant_name",
        "doctorConsultantName",
        "consultant_doctor_name",
        "name",
      ]),
      department: readText(row, [
        "clinic",
        "department",
        "department_type",
        "departmentType",
      ]),
    }))
    .filter((row) => row.name);
}

async function getScheduleRows(pool: Pool | PoolClient) {
  if (!(await tableExists(pool, SCHEDULE_TABLE))) return [];
  const result = await pool.query(
    `SELECT * FROM ${quoteIdentifier(SCHEDULE_TABLE)} ORDER BY id DESC`,
  );
  return result.rows.map(normalizeScheduleRow).filter((row) => row.doctorName);
}

async function getAvailableTransferDoctors(
  pool: Pool | PoolClient,
  appointmentId: number,
) {
  const currentResult = await pool.query<AppointmentRow>(
    `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE id = $1 AND status IN ${ACTIVE_STATUSES_SQL}
     LIMIT 1`,
    [appointmentId],
  );
  const current = currentResult.rows[0];
  if (!current) return { current: null, rows: [] };

  const appointmentDate = normalizeDateKey(current.appointment_date);
  const [doctors, schedules, occupiedResult] = await Promise.all([
    getDoctorRows(pool),
    getScheduleRows(pool),
    pool.query(
      `SELECT doctor, appointment_time
       FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE appointment_date = $1
         AND status IN ${ACTIVE_STATUSES_SQL}
         AND appointment_time IS NOT NULL`,
      [appointmentDate],
    ),
  ]);
  const occupied = new Set(
    occupiedResult.rows.map(
      (row) =>
        `${String(row.doctor).trim().toLowerCase()}|${normalizeTime(String(row.appointment_time))}`,
    ),
  );

  const rows = doctors
    .filter((doctor) => doctor.department === current.department)
    .filter(
      (doctor) =>
        doctor.name.trim().toLowerCase() !==
        current.doctor.trim().toLowerCase(),
    )
    .map((doctor) => {
      const doctorSchedules = schedules.filter(
        (schedule) =>
          schedule.doctorName.trim().toLowerCase() ===
          doctor.name.trim().toLowerCase(),
      );
      const allSlots = doctorSchedules.flatMap((schedule) =>
        generateSlots(schedule, appointmentDate),
      );
      const availableSlots = allSlots.filter(
        (slot) =>
          !occupied.has(`${doctor.name.trim().toLowerCase()}|${slot.start}`),
      );
      const timing = doctorSchedules
        .map((schedule) => `${schedule.fromTime} - ${schedule.toTime}`)
        .filter((value) => value !== " - ");
      return {
        doctor: doctor.name,
        department: doctor.department,
        availableTiming: Array.from(new Set(timing)).join(", "),
        availableSlots,
        nextSlot: availableSlots[0] ?? null,
      };
    })
    .filter((row) => row.availableSlots.length > 0);

  return { current, rows };
}

async function buildPatientSelect(pool: Pool | PoolClient) {
  const hasPatientTable = await tableExists(pool, PATIENT_TABLE);
  const hasGender =
    hasPatientTable && (await columnExists(pool, PATIENT_TABLE, "gender"));
  const hasDob =
    hasPatientTable && (await columnExists(pool, PATIENT_TABLE, "dob"));
  return {
    select: `${hasGender ? "MAX(p.gender)" : "NULL::text"} AS patient_gender, ${hasDob ? "MAX(p.dob)::text" : "NULL::text"} AS patient_dob`,
    join: hasPatientTable
      ? `LEFT JOIN ${quoteIdentifier(PATIENT_TABLE)} p
           ON (a.patient_id IS NOT NULL AND p.patient_id = a.patient_id)
           OR (
             a.patient_phone IS NOT NULL
             AND (
               regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g') = regexp_replace(a.patient_phone, '\\D', '', 'g')
               OR (
                 LENGTH(regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g')) >= 10
                 AND LENGTH(regexp_replace(a.patient_phone, '\\D', '', 'g')) >= 10
                 AND RIGHT(regexp_replace(COALESCE(p.mobile, ''), '\\D', '', 'g'), 10) = RIGHT(regexp_replace(a.patient_phone, '\\D', '', 'g'), 10)
               )
             )
           )`
      : "",
  };
}

async function generateAppointmentDisplayId(
  pool: Pool | PoolClient,
  targetDate: string,
): Promise<{ displayId: string; seq: number }> {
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
  return { displayId: `APT-${dateCompact}-${String(seq).padStart(4, "0")}`, seq };
}

export async function queryAppointments(
  hname: string,
  searchParams: URLSearchParams,
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const transferOptionsFor = Number(searchParams.get("transferOptionsFor") ?? 0);
  const recordsDate = searchParams.get("recordsDate") ?? "";
  const transferHistoryFor = Number(searchParams.get("transferHistoryFor") ?? 0);
  const auditLogsFor = Number(searchParams.get("auditLogsFor") ?? 0);
  const notificationsFor = searchParams.get("notificationsFor") ?? "";
  const appointmentDate = searchParams.get("date") ?? "";
  const startDate = searchParams.get("start") ?? "";
  const endDate = searchParams.get("end") ?? "";
  const department = searchParams.get("department") ?? "";
  const doctor = searchParams.get("doctor") ?? "";
  const patientId = String(searchParams.get("patientId") ?? "").trim();
  const patientName = String(searchParams.get("patientName") ?? "").trim();
  const doctorNames = parseDoctorNames(searchParams.get("doctorNames") ?? "");
  const requestedDoctorNames = Array.from(
    new Set([doctor, ...doctorNames].map((value) => value.trim()).filter(Boolean)),
  );

  if (transferOptionsFor > 0) {
    const result = await getAvailableTransferDoctors(pool, transferOptionsFor);
    if (!result.current) {
      throw new NotFoundError("Appointment not found.");
    }
    return { row: result.current, rows: result.rows };
  }

  if (transferHistoryFor > 0) {
    const result = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TRANSFER_TABLE)} WHERE appointment_id = $1 ORDER BY transferred_at DESC`,
      [transferHistoryFor],
    );
    return { rows: result.rows };
  }

  if (auditLogsFor > 0) {
    const result = await pool.query(
      `SELECT * FROM ${quoteIdentifier(AUDIT_TABLE)} WHERE appointment_id = $1 ORDER BY created_at DESC`,
      [auditLogsFor],
    );
    return { rows: result.rows };
  }

  if (notificationsFor) {
    const result = await pool.query(
      `SELECT * FROM ${quoteIdentifier(NOTIFICATION_TABLE)}
       WHERE patient_id = $1
          OR regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
       ORDER BY created_at DESC
       LIMIT 50`,
      [notificationsFor],
    );
    return { rows: result.rows };
  }

  if (recordsDate) {
    if (!isValidDate(recordsDate)) {
      throw new ValidationError("Invalid records date.");
    }
    if (requestedDoctorNames.length === 0) {
      throw new ValidationError("Doctor is required.");
    }

    const status = String(searchParams.get("status") ?? "All").trim();
    const search = String(searchParams.get("search") ?? "").trim();
    const page = Math.max(Number(searchParams.get("page") ?? 1), 1);
    const pageSize = Math.min(
      Math.max(Number(searchParams.get("pageSize") ?? 10), 1),
      100,
    );
    const patientSelect = await buildPatientSelect(pool);
    const values: unknown[] = [
      recordsDate,
      requestedDoctorNames.map((value) => value.toLowerCase()),
    ];
    const filters = [
      `a.appointment_date = $1`,
      `(LOWER(a.doctor) = ANY($2) OR LOWER(a.transferred_from_doctor) = ANY($2))`,
    ];

    if (search) {
      values.push(`%${search.toLowerCase()}%`);
      filters.push(
        `(LOWER(a.patient_name) LIKE $${values.length} OR LOWER(COALESCE(a.patient_phone, '')) LIKE $${values.length})`,
      );
    }

    const statusSql = `
      CASE
        WHEN LOWER(COALESCE(a.transferred_from_doctor, '')) = ANY($2) THEN 'Transferred'
        WHEN a.status = 'Cancelled' THEN 'Cancelled'
        ELSE 'Scheduled'
      END
    `;
    if (["Scheduled", "Transferred", "Cancelled"].includes(status)) {
      filters.push(`${statusSql} = $${values.length + 1}`);
      values.push(status);
    }

    const countResult = await pool.query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM ${quoteIdentifier(TABLE_NAME)} a WHERE ${filters.join(" AND ")}`,
      values,
    );

    values.push(pageSize, (page - 1) * pageSize);
    const result = await pool.query(
      `SELECT a.*, ${patientSelect.select}, ${statusSql} AS record_status
       FROM ${quoteIdentifier(TABLE_NAME)} a
       ${patientSelect.join}
       WHERE ${filters.join(" AND ")}
       GROUP BY a.id
       ORDER BY a.updated_at DESC, a.appointment_time NULLS LAST
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );

    return {
      rows: result.rows,
      total: Number(countResult.rows[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  const { limit, offset } = parsePagination(searchParams, {
    defaultLimit: 200,
    maxLimit: 500,
  });

    if ((patientId || patientName) && !department && requestedDoctorNames.length === 0) {
      const cleanDigits = (patientId || "").replace(/\D/g, "");
      const hasPhone = cleanDigits.length >= 7;
      const last10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : "";

      const patientFilters: string[] = [];
      const values: unknown[] = [];

          if (patientId) {
            values.push(patientId);
            const pIdIdx = values.length;
            patientFilters.push(`patient_id = $${pIdIdx}`);
            patientFilters.push(`appointment_id_display = $${pIdIdx}`);

            if (hasPhone) {
              patientFilters.push(`patient_phone = $${pIdIdx}`);
              values.push(cleanDigits);
              const cleanIdx = values.length;
              patientFilters.push(`regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g') = $${cleanIdx}`);

              if (last10) {
                values.push(last10);
                const l10Idx = values.length;
                patientFilters.push(
                  `(length(regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g'), 10) = $${l10Idx})`,
                );
              }

              // Also match appointments linked via patient_registration records
              patientFilters.push(
                `patient_id IN (
            SELECT patient_id FROM patient_registration
            WHERE patient_id = $${pIdIdx}
               OR id::text = $${pIdIdx}
               OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = $${cleanIdx}
               ${last10 ? `OR (length(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = $${values.length})` : ""}
          )`,
              );
              patientFilters.push(
                `patient_id IN (
            SELECT id::text FROM patient_registration
            WHERE patient_id = $${pIdIdx}
               OR id::text = $${pIdIdx}
               OR regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = $${cleanIdx}
               ${last10 ? `OR (length(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = $${values.length})` : ""}
          )`,
              );
            }
          }

          if (patientName && patientName.trim()) {
            values.push(patientName.trim());
            const nameIdx = values.length;
            patientFilters.push(`LOWER(TRIM(patient_name)) = LOWER(TRIM($${nameIdx}))`);
            patientFilters.push(`LOWER(TRIM(patient_name)) LIKE '%' || LOWER(TRIM($${nameIdx})) || '%'`);
          }

          const whereClause = patientFilters.length > 0 ? `(${patientFilters.join(" OR ")})` : "1=1";

          const limitIdx = values.length + 1;
          const offsetIdx = values.length + 2;
          const result = await pool.query(
            `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE ${whereClause}
       ORDER BY updated_at DESC, appointment_date DESC, appointment_time DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            [...values, limit, offset],
          );
          return { rows: result.rows };
        }

        if (patientId && (department || requestedDoctorNames.length > 0)) {
          const cleanDigits = patientId.replace(/\D/g, "");
          const last10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : "";
          const isNonNumericId = patientId && !/^\d+$/.test(patientId);

          const idMatches = [
            `patient_id = $1`,
            `patient_phone = $1`,
            `regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')`,
          ];
          if (last10) {
            idMatches.push(
              `(length(regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace(COALESCE(patient_phone, ''), '\\D', '', 'g'), 10) = '${last10}')`,
            );
          }
          if (isNonNumericId) {
            idMatches.push(`LOWER(patient_name) = LOWER($1)`);
          }

          const idClause = `(${idMatches.join(" OR ")})`;
          const filters = [idClause, `status IN ${ACTIVE_STATUSES_SQL}`];
          const values: unknown[] = [patientId];
          let index = 2;
          if (department) {
            filters.push(`department = $${index}`);
            values.push(department);
            index += 1;
          }
          if (requestedDoctorNames.length === 1) {
            filters.push(`doctor = $${index}`);
            values.push(requestedDoctorNames[0]);
            index += 1;
          } else if (requestedDoctorNames.length > 1) {
            filters.push(`LOWER(doctor) = ANY($${index})`);
            values.push(requestedDoctorNames.map((value) => value.toLowerCase()));
            index += 1;
          }
          const result = await pool.query(
            `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE ${filters.join(" AND ")}
       ORDER BY updated_at DESC, appointment_date DESC, appointment_time DESC
       LIMIT $${index} OFFSET $${index + 1}`,
            [...values, limit, offset],
          );
          return { rows: result.rows };
        }

        if (
          (!appointmentDate && (!startDate || !endDate)) ||
          requestedDoctorNames.length === 0
        ) {
          throw new ValidationError("Date range and doctor are required.");
        }
        if (appointmentDate && !isValidDate(appointmentDate)) {
          throw new ValidationError("Invalid appointment date.");
        }
        if (startDate && !isValidDate(startDate)) {
          throw new ValidationError("Invalid start date.");
        }
        if (endDate && !isValidDate(endDate)) {
          throw new ValidationError("Invalid end date.");
        }

        const filters = [
          appointmentDate
            ? `appointment_date = $1`
            : `appointment_date BETWEEN $1 AND $2`,
        ];
        const values: unknown[] = appointmentDate
          ? [appointmentDate]
          : [startDate, endDate];
        let index = appointmentDate ? 2 : 3;

        if (department) {
          filters.push(`department = $${index}`);
          values.push(department);
          index += 1;
        }
        if (requestedDoctorNames.length === 1) {
          filters.push(`doctor = $${index}`);
          values.push(requestedDoctorNames[0]);
          index += 1;
        } else {
          filters.push(`LOWER(doctor) = ANY($${index})`);
          values.push(requestedDoctorNames.map((value) => value.toLowerCase()));
          index += 1;
        }
        filters.push(`status IN ${ACTIVE_STATUSES_SQL}`);

        const result = await pool.query(
          `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
     WHERE ${filters.join(" AND ")}
     ORDER BY appointment_date, appointment_time NULLS LAST, created_at DESC
     LIMIT $${index} OFFSET $${index + 1}`,
          [...values, limit, offset],
        );
        return { rows: result.rows };
      }

      export async function createAppointment(
        hname: string,
        body: AppointmentRecord,
      ) {
        const pool = await getTenantDB(hname);
        await ensureTenantSchema(pool, hname);

        const appointmentDate = String(body.appointmentDate ?? "").trim();
        const appointmentDay = String(body.appointmentDay ?? "").trim();
        const department = String(body.department ?? "").trim();
        const doctor = String(body.doctor ?? "").trim();
        const consultationType =
          String(body.consultationType ?? "").trim() || "General Consultation";
        const patientName = String(body.patientName ?? "").trim();
        const patientId = String(body.patientId ?? "").trim();
        const patientPhone = String(body.patientPhone ?? "").trim();
        const appointmentTime = normalizeTime(String(body.appointmentTime ?? ""));
        const timeSlotMinutes = Number(body.timeSlotMinutes ?? 0);
        const appointmentEndTime =
          Number.isFinite(timeSlotMinutes) && timeSlotMinutes > 0
            ? addMinutes(appointmentTime, timeSlotMinutes)
            : "";
        const reason = String(body.reason ?? "").trim();

        if (
          !appointmentDate ||
          !department ||
          !doctor ||
          !patientName ||
          !appointmentTime
        ) {
          throw new ValidationError(
            "Appointment date, department, doctor, patient name and appointment time are required.",
          );
        }
        if (!isValidDate(appointmentDate)) {
          throw new ValidationError("Invalid appointment date.");
        }
        if (!isValidTime(appointmentTime)) {
          throw new ValidationError("Invalid appointment time.");
        }

        try {
          const row = await withTransaction(pool, async (client) => {
            const existingSlot = await client.query(
              `SELECT id FROM ${quoteIdentifier(TABLE_NAME)}
         WHERE appointment_date = $1 AND department = $2 AND doctor = $3 AND appointment_time = $4
           AND status IN ${ACTIVE_STATUSES_SQL}
         LIMIT 1`,
              [appointmentDate, department, doctor, appointmentTime],
            );
            if ((existingSlot.rowCount ?? 0) > 0) {
              throw new ConflictError("This appointment time is already booked.");
            }

            const { displayId: appointmentIdDisplay } =
              await generateAppointmentDisplayId(client, appointmentDate);

            let finalPatientId = patientId || null;
            if (!finalPatientId) {
              if (patientPhone) {
                const phoneMatch = await client.query<{ patient_id: string | null }>(
                  `SELECT patient_id FROM ${quoteIdentifier(PATIENT_TABLE)}
             WHERE regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
                OR regexp_replace(COALESCE(mobile_country_code, '') || COALESCE(mobile, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
                OR (length(regexp_replace($1, '\\D', '', 'g')) >= 10 AND length(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g')) >= 10 AND RIGHT(regexp_replace($1, '\\D', '', 'g'), 10) = RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10))
             LIMIT 1`,
                  [patientPhone],
                );
                if (phoneMatch.rows[0]?.patient_id) {
                  finalPatientId = phoneMatch.rows[0].patient_id;
                }
              }
              if (!finalPatientId && patientName) {
                const nameMatch = await client.query<{ patient_id: string | null }>(
                  `SELECT patient_id FROM ${quoteIdentifier(PATIENT_TABLE)}
             WHERE LOWER(TRIM(patient_name)) = LOWER(TRIM($1))
                OR LOWER(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))) = LOWER(TRIM($1))
             LIMIT 1`,
                  [patientName],
                );
                if (nameMatch.rows[0]?.patient_id) {
                  finalPatientId = nameMatch.rows[0].patient_id;
                }
              }
            }

            // Resolve consultation fee dynamically using effective-date pricing engine
            const resolvedFee = await resolveConsultationFeeWithClient(client, {
              doctorName: doctor,
              consultationType,
              consultationDate: appointmentDate,
            });

            const inserted = await client.query<AppointmentRow>(
              `INSERT INTO ${quoteIdentifier(TABLE_NAME)} (
           appointment_date, appointment_day, department, doctor, doctor_id,
           consultation_type, consultation_fee, fee_master_id,
           patient_name, patient_id, patient_phone, appointment_time,
           appointment_end_time, time_slot_minutes, patient_type, reason,
           appointment_id_display
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
              [
                appointmentDate,
                appointmentDay || null,
                department,
                doctor,
                resolvedFee.doctorId,
                consultationType,
                resolvedFee.found ? resolvedFee.consultationFee : null,
                resolvedFee.feeMasterId,
                patientName,
                finalPatientId || null,
                patientPhone || null,
                appointmentTime,
                appointmentEndTime || null,
                Number.isFinite(timeSlotMinutes) && timeSlotMinutes > 0
                  ? timeSlotMinutes
                  : null,
                "scheduled",
                reason || null,
                appointmentIdDisplay,
              ],
            );

            const insertedRow = inserted.rows[0];
            await insertAudit(client, {
              appointmentId: insertedRow.id,
              patientId: insertedRow.patient_id,
              patientName: insertedRow.patient_name,
              patientPhone: insertedRow.patient_phone,
              action: "Scheduled",
              newDoctor: insertedRow.doctor,
              appointmentDate,
              newStartTime: appointmentTime,
              newEndTime: appointmentEndTime || null,
              remarks: reason || null,
            });

            return insertedRow;
          });

          publishTenantEvent(hname, "appointments");
          return row;
        } catch (error) {
          if (
            error instanceof Error &&
            "code" in error &&
            (error as { code?: string }).code === "23505"
          ) {
            throw new ConflictError("This appointment time is already booked.");
          }
          throw error;
        }
      }

      export async function transferAppointment(
        hname: string,
        body: AppointmentRecord,
      ) {
        const pool = await getTenantDB(hname);
        await ensureTenantSchema(pool, hname);

        const txResult = await withTransaction(pool, async (client) => {
          const appointmentId = Number(body.appointmentId ?? 0);
          const transferToDoctor = String(body.transferToDoctor ?? "").trim();
          const transferredByName = String(body.transferredByName ?? "").trim();
          const transferredByUsername = String(
            body.transferredByUsername ?? "",
          ).trim();

          if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
            throw new ValidationError("Appointment id is required.");
          }
          if (!transferToDoctor) {
            throw new ValidationError("Transfer doctor is required.");
          }

          const currentResult = await client.query<AppointmentRow>(
            `SELECT * FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE id = $1 AND status IN ${ACTIVE_STATUSES_SQL}
       FOR UPDATE`,
            [appointmentId],
          );
          const current = currentResult.rows[0];
          if (!current) {
            throw new NotFoundError("Appointment not found.");
          }
          if (
            current.doctor.trim().toLowerCase() === transferToDoctor.toLowerCase()
          ) {
            throw new ValidationError("Select a different doctor.");
          }

          const { rows: options } = await getAvailableTransferDoctors(
            client,
            appointmentId,
          );
          const selectedDoctor = options.find(
            (row) =>
              row.doctor.trim().toLowerCase() === transferToDoctor.toLowerCase(),
          );
          const nextSlot = selectedDoctor?.nextSlot;
          if (!nextSlot) {
            throw new ValidationError(
              "No available slots found for transfer on the selected date.",
            );
          }

          const conflict = await client.query(
            `SELECT id FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE appointment_date = $1 AND department = $2 AND doctor = $3 AND appointment_time = $4::time
         AND id <> $5 AND status IN ${ACTIVE_STATUSES_SQL}
       LIMIT 1`,
            [
              current.appointment_date,
              current.department,
              transferToDoctor,
              nextSlot.start,
              appointmentId,
            ],
          );
          if ((conflict.rowCount ?? 0) > 0) {
            throw new ConflictError(
              "Selected doctor already has a patient in this slot.",
            );
          }

          const resolvedTransferFee = await resolveConsultationFeeWithClient(
            client,
            {
              doctorName: transferToDoctor,
              consultationType:
                current.consultation_type || "General Consultation",
              consultationDate: normalizeDateKey(current.appointment_date),
            },
          );

          const updated = await client.query<AppointmentRow>(
            `UPDATE ${quoteIdentifier(TABLE_NAME)}
       SET doctor = $2,
           doctor_id = COALESCE($9, doctor_id),
           consultation_fee = COALESCE($10, consultation_fee),
           fee_master_id = COALESCE($11, fee_master_id),
           appointment_time = $3::time,
           appointment_end_time = $4::time,
           time_slot_minutes = $5,
           status = 'Scheduled',
           transferred_from_doctor = $6,
           transferred_to_doctor = $2,
           transferred_by_name = $7,
           transferred_by_username = $8,
           transferred_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
            [
              appointmentId,
              transferToDoctor,
              nextSlot.start,
              nextSlot.end,
              timeToMinutes(nextSlot.end) - timeToMinutes(nextSlot.start),
              current.doctor,
              transferredByName || null,
              transferredByUsername || null,
              resolvedTransferFee.doctorId,
              resolvedTransferFee.found
                ? resolvedTransferFee.consultationFee
                : null,
              resolvedTransferFee.feeMasterId,
            ],
          );
          const row = updated.rows[0];

          await client.query(
            `INSERT INTO ${quoteIdentifier(TRANSFER_TABLE)} (
         appointment_id, patient_id, patient_name, patient_phone, department,
         old_doctor, new_doctor, appointment_date, old_start_time, old_end_time,
         new_start_time, new_end_time, transferred_by_name, transferred_by_username
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              row.id,
              row.patient_id,
              row.patient_name,
              row.patient_phone,
              row.department,
              current.doctor,
              transferToDoctor,
              current.appointment_date,
              current.appointment_time,
              current.appointment_end_time,
              nextSlot.start,
              nextSlot.end,
              transferredByName || null,
              transferredByUsername || null,
            ],
          );

          const message = `Your appointment has been transferred from ${current.doctor} to ${transferToDoctor}.\n\nDate: ${formatDateForMessage(current.appointment_date)}\nTime: ${formatTimeForMessage(nextSlot.start)} - ${formatTimeForMessage(nextSlot.end)}\n\nPlease arrive at the updated appointment time.`;
          await client.query(
            `INSERT INTO ${quoteIdentifier(NOTIFICATION_TABLE)} (patient_id, patient_phone, appointment_id, type, title, message)
       VALUES ($1,$2,$3,$4,$5,$6)`,
            [
              row.patient_id,
              row.patient_phone,
              row.id,
              "appointment_transfer",
              "Appointment transferred",
              message,
            ],
          );

          await insertAudit(client, {
            appointmentId: row.id,
            patientId: row.patient_id,
            patientName: row.patient_name,
            patientPhone: row.patient_phone,
            action: "Transferred",
            oldDoctor: current.doctor,
            newDoctor: transferToDoctor,
            appointmentDate: current.appointment_date,
            oldStartTime: current.appointment_time,
            oldEndTime: current.appointment_end_time,
            newStartTime: nextSlot.start,
            newEndTime: nextSlot.end,
            performedByRole: "doctor",
            performedByName: transferredByName || null,
            performedByUsername: transferredByUsername || null,
          });

          return {
            row,
            notification: { title: "Appointment transferred", message },
          };
        });
        publishTenantEvent(hname, "appointments");
        return txResult;
      }

      export async function updateOrRescheduleAppointment(
        hname: string,
        body: AppointmentRecord & { id?: number; status?: string },
      ) {
        const pool = await getTenantDB(hname);
        await ensureTenantSchema(pool, hname);

        const appointmentId = Number(body.appointmentId ?? body.id ?? 0);
        const appointmentDate = String(body.appointmentDate ?? "").trim();
        const appointmentDay = String(body.appointmentDay ?? "").trim();
        const department = String(body.department ?? "").trim();
        const doctor = String(body.doctor ?? "").trim();
        const patientId = String(body.patientId ?? "").trim();
        const patientName = String(body.patientName ?? "").trim();
        const patientPhone = String(body.patientPhone ?? "").trim();
        const appointmentTime = normalizeTime(String(body.appointmentTime ?? ""));
        const timeSlotMinutes = Number(body.timeSlotMinutes ?? 0);
        const appointmentEndTime =
          Number.isFinite(timeSlotMinutes) && timeSlotMinutes > 0
            ? addMinutes(appointmentTime, timeSlotMinutes)
            : "";
        const reason = String(body.reason ?? "").trim();

        if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
          throw new ValidationError("Appointment id is required.");
        }

        if (body.status && !appointmentDate && !department && !doctor) {
          const allowedStatuses = [
            "Scheduled",
            "Rescheduled",
            "Checked In",
            "Vitals",
            "Conslt",
            "Lab",
            "Pharmacy",
            "Completed",
            "No-show",
            "Walked-out",
          ];
          if (!allowedStatuses.includes(body.status)) {
            throw new ValidationError("Invalid status.");
          }
          const isConsltOrCompleted =
            body.status === "Conslt" || body.status === "Completed";
          const updated = await pool.query(
            isConsltOrCompleted
              ? `UPDATE ${quoteIdentifier(TABLE_NAME)}
                 SET status = $1,
                     consultation_started_at = COALESCE(consultation_started_at, NOW()),
                     consultation_ended_at = COALESCE(consultation_ended_at, NOW()),
                     updated_at = NOW()
                 WHERE id = $2
                 RETURNING *`
              : `UPDATE ${quoteIdentifier(TABLE_NAME)} SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
            [body.status, appointmentId],
          );
          if (updated.rowCount === 0) {
            throw new NotFoundError("Appointment not found.");
          }
          const updatedRow = updated.rows[0];
          publishTenantEvent(hname, "appointments");
          return updatedRow;
        }

        if (
          !appointmentDate ||
          !department ||
          !doctor ||
          !patientName ||
          !appointmentTime
        ) {
          throw new ValidationError(
            "Appointment date, department, doctor, patient name and appointment time are required.",
          );
        }
        if (!isValidDate(appointmentDate)) {
          throw new ValidationError("Invalid appointment date.");
        }
        if (!isValidTime(appointmentTime)) {
          throw new ValidationError("Invalid appointment time.");
        }

        const current = await pool.query(
          `SELECT * FROM ${quoteIdentifier(TABLE_NAME)} WHERE id = $1 LIMIT 1`,
          [appointmentId],
        );
        if (current.rowCount === 0) {
          throw new NotFoundError("Appointment not found.");
        }

        const currentRow = current.rows[0] as AppointmentRow & {
          reschedule_count?: number | string | null;
        };
        const currentPatientId = String(currentRow.patient_id ?? "").trim();
        if (patientId && currentPatientId && currentPatientId !== patientId) {
          throw new ForbiddenError("You can only reschedule your own appointment.");
        }

        const hasScheduleChanged =
          normalizeDateKey(currentRow.appointment_date) !== appointmentDate ||
          normalizeTime(String(currentRow.appointment_time ?? "")) !==
          appointmentTime ||
          String(currentRow.department ?? "").trim() !== department ||
          String(currentRow.doctor ?? "").trim() !== doctor ||
          (body.consultationType &&
            String(currentRow.consultation_type ?? "General Consultation").trim() !==
              String(body.consultationType).trim());
        if (!hasScheduleChanged) {
          return currentRow;
        }
        if (Number(currentRow.reschedule_count ?? 0) >= 3) {
          throw new ConflictError("Appointment can be rescheduled only 3 times.");
        }

        const consultationType =
          String(body.consultationType ?? "").trim() ||
          currentRow.consultation_type ||
          "General Consultation";

        try {
          const updatedRow = await withTransaction(pool, async (client) => {
            const existingSlot = await client.query(
              `SELECT id FROM ${quoteIdentifier(TABLE_NAME)}
         WHERE appointment_date = $1 AND department = $2 AND doctor = $3 AND appointment_time = $4::time AND id <> $5
           AND status IN ${ACTIVE_STATUSES_SQL}
         LIMIT 1`,
              [appointmentDate, department, doctor, appointmentTime, appointmentId],
            );
            if ((existingSlot.rowCount ?? 0) > 0) {
              throw new ConflictError("This appointment time is already booked.");
            }

            // Re-resolve consultation fee for rescheduled date/doctor/type (unless already billed)
            const billedCheck = await client.query(
              `SELECT id FROM billing_invoice WHERE token_number = $1 AND billing_type = 'Consultation' LIMIT 1`,
              [String(appointmentId)],
            ).catch(() => ({ rowCount: 0 }));

            const isBilled = (billedCheck.rowCount ?? 0) > 0;
            const resolvedFee = isBilled
              ? null
              : await resolveConsultationFeeWithClient(client, {
                  doctorName: doctor,
                  consultationType,
                  consultationDate: appointmentDate,
                });

            const updated = await client.query<AppointmentRow>(
              `UPDATE ${quoteIdentifier(TABLE_NAME)}
         SET appointment_date = $1::date, appointment_day = $2, department = $3, doctor = $4,
             patient_name = $5, patient_id = $6, patient_phone = $7, appointment_time = $8::time,
             appointment_end_time = $9::time, time_slot_minutes = $10, patient_type = 'scheduled',
             reason = $11, status = 'Rescheduled', cancelled_by_role = NULL, cancelled_by_name = NULL,
             cancelled_by_username = NULL, cancelled_reason = NULL, cancelled_at = NULL,
             transferred_from_doctor = NULL, transferred_to_doctor = NULL, transferred_by_name = NULL,
             transferred_by_username = NULL, transferred_at = NULL,
             doctor_id = COALESCE($13, doctor_id),
             consultation_type = COALESCE($14, consultation_type),
             consultation_fee = CASE WHEN $17 THEN consultation_fee ELSE $15 END,
             fee_master_id = CASE WHEN $17 THEN fee_master_id ELSE $16 END,
             reschedule_history = COALESCE(reschedule_history, '[]'::jsonb) || jsonb_build_array(
               jsonb_build_object('fromDate', appointment_date::text, 'fromTime', appointment_time::text, 'toDate', $1::text, 'toTime', $8::text, 'updatedAt', NOW())
             ),
             reschedule_count = reschedule_count + 1, updated_at = NOW()
         WHERE id = $12
         RETURNING *`,
              [
                appointmentDate,
                appointmentDay || null,
                department,
                doctor,
                patientName,
                patientId || null,
                patientPhone || null,
                appointmentTime,
                appointmentEndTime || null,
                Number.isFinite(timeSlotMinutes) && timeSlotMinutes > 0
                  ? timeSlotMinutes
                  : null,
                reason || null,
                appointmentId,
                resolvedFee?.doctorId ?? null,
                isBilled ? null : consultationType,
                resolvedFee?.found ? resolvedFee.consultationFee : null,
                resolvedFee?.feeMasterId ?? null,
                isBilled,
              ],
            );
            return updated.rows[0];
          });
          publishTenantEvent(hname, "appointments");
          return updatedRow;
        } catch (error) {
          if (
            error instanceof Error &&
            "code" in error &&
            (error as { code?: string }).code === "23505"
          ) {
            throw new ConflictError("This appointment time is already booked.");
          }
          throw error;
        }
      }

      export async function cancelAppointments(
        hname: string,
        body: Record<string, unknown>,
      ) {
        const pool = await getTenantDB(hname);
        await ensureTenantSchema(pool, hname);

        const appointmentId = Number(body.appointmentId ?? 0);
        const patientId = String(body.patientId ?? "").trim();
        const department = String(body.department ?? "").trim();
        const doctor = String(body.doctor ?? "").trim();
        const cancelAllDate = body.cancelAllDate
          ? String(body.cancelAllDate).trim()
          : "";
        const meta: CancellationMeta = {
          cancelledByRole:
            String(body.cancelledByRole ?? "").trim().toLowerCase() || null,
          cancelledByName: String(body.cancelledByName ?? "").trim() || null,
          cancelledByUsername:
            String(body.cancelledByUsername ?? "").trim() || null,
          cancellationReason: String(body.cancellationReason ?? "").trim() || null,
        };

        if (cancelAllDate) {
          if (!isValidDate(cancelAllDate)) {
            throw new ValidationError("Invalid date format.");
          }

          const requestedDoctorNames = Array.from(
            new Set(
              [
                String(body.doctor ?? ""),
                ...parseDoctorNames(String(body.doctorNames ?? "")),
              ]
                .map((val) => val.trim())
                .filter(Boolean),
            ),
          );

          if (requestedDoctorNames.length === 0) {
            throw new ValidationError(
              "Doctor is required to cancel all appointments.",
            );
          }

          const txResult = await withTransaction(pool, async (client) => {
            const selectResult = await client.query<{
              id: number;
              patient_id: string | null;
              patient_name: string;
              patient_phone: string | null;
              doctor: string;
              appointment_date: string;
              appointment_time: string | null;
              appointment_end_time: string | null;
            }>(
              `SELECT id, patient_id, patient_name, patient_phone, doctor, appointment_date, appointment_time, appointment_end_time
         FROM ${quoteIdentifier(TABLE_NAME)}
         WHERE appointment_date = $1
           AND LOWER(doctor) = ANY($2)
           AND status IN ${ACTIVE_STATUSES_SQL}`,
              [cancelAllDate, requestedDoctorNames.map((val) => val.toLowerCase())],
            );

            const appointmentsToCancel = selectResult.rows;
            if (appointmentsToCancel.length > 0) {
              const ids = appointmentsToCancel.map((r) => r.id);
              await client.query(
                `UPDATE ${quoteIdentifier(TABLE_NAME)}
           SET status = 'Cancelled',
               cancelled_by_role = $1,
               cancelled_by_name = $2,
               cancelled_by_username = $3,
               cancelled_reason = $4,
               cancelled_at = NOW(),
               updated_at = NOW()
           WHERE id = ANY($5)`,
                [
                  meta.cancelledByRole,
                  meta.cancelledByName,
                  meta.cancelledByUsername,
                  meta.cancellationReason,
                  ids,
                ],
              );

              for (const cancelled of appointmentsToCancel) {
                await insertAudit(client, {
                  appointmentId: cancelled.id,
                  patientId: cancelled.patient_id,
                  patientName: cancelled.patient_name,
                  patientPhone: cancelled.patient_phone,
                  action: "Cancelled",
                  oldDoctor: cancelled.doctor,
                  appointmentDate: normalizeDateKey(cancelled.appointment_date),
                  oldStartTime: cancelled.appointment_time,
                  oldEndTime: cancelled.appointment_end_time,
                  performedByRole: meta.cancelledByRole,
                  performedByName: meta.cancelledByName,
                  performedByUsername: meta.cancelledByUsername,
                  remarks:
                    meta.cancellationReason || "Cancel all appointments on date",
                });
              }
            }

            return { ok: true, count: appointmentsToCancel.length };
          });
          if (txResult.count > 0) {
            publishTenantEvent(hname, "appointments");
          }
          return txResult;
        }

        let targetId = appointmentId;
        if (!Number.isInteger(targetId) || targetId <= 0) {
          if (!patientId || !department || !doctor) {
            throw new ValidationError(
              "Appointment id or patient, department and doctor are required.",
            );
          }
          const existing = await pool.query<{ id: number }>(
            `SELECT id FROM ${quoteIdentifier(TABLE_NAME)}
       WHERE patient_id = $1 AND department = $2 AND doctor = $3
         AND status IN ${ACTIVE_STATUSES_SQL}
       ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
            [patientId, department, doctor],
          );
          if (existing.rowCount === 0) {
            throw new NotFoundError("Appointment not found.");
          }
          targetId = Number(existing.rows[0]?.id ?? 0);
        }

        const cancelledResult = await pool.query<AppointmentRow>(
          `UPDATE ${quoteIdentifier(TABLE_NAME)}
     SET status = 'Cancelled',
         cancelled_by_role = $2,
         cancelled_by_name = $3,
         cancelled_by_username = $4,
         cancelled_reason = $5,
         cancelled_at = NOW(),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
          [
            targetId,
            meta.cancelledByRole,
            meta.cancelledByName,
            meta.cancelledByUsername,
            meta.cancellationReason,
          ],
        );
        const cancelled = cancelledResult.rows[0];
        if (!cancelled) {
          throw new NotFoundError("Appointment not found.");
        }

        await insertAudit(pool, {
          appointmentId: cancelled.id,
          patientId: cancelled.patient_id,
          patientName: cancelled.patient_name,
          patientPhone: cancelled.patient_phone,
          action: "Cancelled",
          oldDoctor: cancelled.doctor,
          appointmentDate: normalizeDateKey(cancelled.appointment_date),
          oldStartTime: cancelled.appointment_time,
          oldEndTime: cancelled.appointment_end_time,
          performedByRole: meta.cancelledByRole,
          performedByName: meta.cancelledByName,
          performedByUsername: meta.cancelledByUsername,
          remarks: meta.cancellationReason,
        });

        publishTenantEvent(hname, "appointments");
        return { ok: true };
      }

      function normalizePhone(value: unknown): string {
        return String(value ?? "").replace(/\D/g, "").trim();
      }

      export async function assertPatientOwnsAppointment(
        hname: string,
        session: { patientId: string; phone: string },
        appointmentId: number,
      ): Promise<void> {
        if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
          throw new ValidationError("A valid appointmentId is required.");
        }

        const pool = await getTenantDB(hname);
        await ensureTenantSchema(pool, hname);

        const apptRes = await pool.query<{
          patient_id: string | null;
          patient_phone: string | null;
        }>(
          `SELECT patient_id, patient_phone FROM ${quoteIdentifier(TABLE_NAME)} WHERE id = $1 LIMIT 1`,
          [appointmentId],
        );
        const appt = apptRes.rows[0];
        if (!appt) {
          throw new NotFoundError("Appointment not found.");
        }

        const sessionPid = String(session.patientId ?? "").trim();
        const sessionPhone = normalizePhone(session.phone);
        const apptPid = String(appt.patient_id ?? "").trim();
        const apptPhone = normalizePhone(appt.patient_phone);

        if (sessionPid && apptPid && sessionPid === apptPid) {
          return;
        }

        if (
          sessionPhone &&
          apptPhone &&
          (sessionPhone === apptPhone ||
            (sessionPhone.length >= 10 &&
              apptPhone.length >= 10 &&
              sessionPhone.slice(-10) === apptPhone.slice(-10)))
        ) {
          return;
        }

        if (sessionPhone && apptPid && (await tableExists(pool, PATIENT_TABLE))) {
          const familyRes = await pool.query<{ linked_patient_id: string | null }>(
            `SELECT linked_patient_id FROM ${quoteIdentifier(PATIENT_TABLE)} WHERE patient_id = $1 LIMIT 1`,
            [apptPid],
          );
          const linked = normalizePhone(familyRes.rows[0]?.linked_patient_id);
          if (
            linked &&
            (linked === sessionPhone ||
              (linked.length >= 10 &&
                sessionPhone.length >= 10 &&
                linked.slice(-10) === sessionPhone.slice(-10)))
          ) {
            return;
          }
        }

        throw new ForbiddenError("You can only modify your own appointments.");
      }

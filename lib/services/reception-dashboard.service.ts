import pool, { getTenantDB, withTransaction } from "@/lib/db";
import { columnExists, tableExists } from "@/lib/db/helpers";
import { ensureMainSchema, ensureTenantSchema } from "@/lib/db/schema";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDayNameInTimezone,
  getHospitalTimezone,
  getNowTimeShortInTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";
import { ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { normalizeDateStr } from "@/lib/services/consultation-fee.service";

export type OperationalDoctorStatus =
  | "Available"
  | "Currently Consulting"
  | "On Break"
  | "Not Yet Started"
  | "Off Duty"
  | "Unavailable"
  | "Appointment Limit Reached";

export type ManualDoctorOverrideStatus =
  | "Available"
  | "On Break"
  | "Off Duty"
  | "Unavailable"
  | "Reset";

export type WorkflowStatus =
  | "Scheduled"
  | "Checked-in"
  | "Vitals Pending"
  | "Waiting for Consultation"
  | "In Consultation"
  | "Consultation Completed"
  | "Walked-out"
  | "Cancelled"
  | "No-show"
  | "Transferred";

export type ReceptionDoctorRow = {
  doctorId: string;
  code: string;
  name: string;
  department: string;
  specialization: string;
  consultationRoom: string;
  consultationHours: string | null;
  appointmentLimit: number | null;
  availabilityStatus: OperationalDoctorStatus;
  availabilityReason: string;
  manualStatusOverride: string | null;
  acceptingNewPatients: boolean;
  scheduledCount: number;
  walkInCount: number;
  totalAssigned: number;
  checkedIn: number;
  yetToArrive: number;
  waiting: number;
  consulting: number;
  completed: number;
  cancelled: number;
  noShow: number;
  transferred: number;
  remainingCapacity: number | null;
  currentPatientName: string | null;
  currentPatientId: string | null;
  currentQueueNumber: string | null;
  consultationStartTime: string | null;
  elapsedConsultationMinutes: number | null;
  nextPatientName: string | null;
  nextQueueNumber: string | null;
  avgConsultationMinutes: number | null;
  avgWaitingMinutes: number | null;
  nextAvailableSlot: string | null;
  rosterShiftLabel?: string | null;
  onLeaveInResource?: boolean;
  resourceLeaveLabel?: string | null;
};

export type ReceptionDepartmentCard = {
  name: string;
  code: string;
  totalDoctors: number;
  doctorsScheduledToday: number;
  availableDoctors: number;
  consultingDoctors: number;
  unavailableDoctors: number;
  patientsWaiting: number;
  completedConsultations: number;
  remainingCapacity: number | null;
  averageWaitingMinutes: number | null;
  isAvailable: boolean;
  doctors: ReceptionDoctorRow[];
};

export type ReceptionQueueRow = {
  appointmentId: number;
  patientId: string;
  patientName: string;
  patientPhone: string;
  referenceNumber: string;
  queueId: string;
  department: string;
  doctor: string;
  visitType: "Scheduled" | "Walk-in";
  patientCategory: "New" | "Follow-up";
  appointmentDate: string;
  appointmentTime: string;
  checkInTime: string | null;
  consultationStartTime: string | null;
  consultationEndTime: string | null;
  waitingMinutes: number | null;
  hasAttendant: boolean;
  attendantName: string;
  attendantPhone: string;
  attendantGender: string;
  attendantRelation: string;
  consultationType: string;
  consultationFee: number | null;
  invoiceNumber: string | null;
  paymentStatus: string;
  rawStatus: string;
  workflowStatus: WorkflowStatus;
  vitalsCompleted: boolean;
  isCancelled: boolean;
  isNoShow: boolean;
  isTransferred: boolean;
};

export type ReceptionAlert = {
  id: string;
  severity: "critical" | "warning" | "info";
  type: string;
  title: string;
  message: string;
  department?: string;
  doctor?: string;
  patientId?: string;
  targetTab: "overview" | "departments" | "doctors" | "queue";
  statusFilter?: string;
};

export type DoctorStatusAuditItem = {
  id: number;
  doctorName: string;
  oldStatus: string | null;
  newStatus: string;
  reason: string | null;
  effectiveDate: string;
  changedByName: string | null;
  changedByUsername: string | null;
  changedAt: string;
};

export type ReceptionOverviewSummary = {
  totalDepartments: number;
  availableDepartments: number;
  unavailableDepartments: number;
  totalDoctorsScheduled: number;
  doctorsAvailable: number;
  doctorsConsulting: number;
  doctorsUnavailable: number;
  totalScheduledAppointments: number;
  totalWalkIns: number;
  totalCheckedIn: number;
  patientsYetToArrive: number;
  patientsWaiting: number;
  patientsInConsultation: number;
  completedConsultations: number;
  cancelledAppointments: number;
  noShowPatients: number;
  averageWaitingMinutes: number | null;
};

export type ReceptionDashboardResponse = {
  date: string;
  today: string;
  isHistorical: boolean;
  timezone: string;
  waitingThresholdMinutes: number;
  summary: ReceptionOverviewSummary;
  departments: ReceptionDepartmentCard[];
  doctors: ReceptionDoctorRow[];
  queue: ReceptionQueueRow[];
  alerts: ReceptionAlert[];
  statusAuditLogs: DoctorStatusAuditItem[];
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

function formatMinutesToHHMM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function isTimestampActiveForDate(
  activeFromRaw: unknown,
  inactiveFromRaw: unknown,
  targetDate: string,
  timezone: string,
): { active: boolean; reason: string } {
  const toLocalDate = (raw: unknown): string | null => {
    if (!raw) return null;
    const d = new Date(String(raw));
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  };

  const activeDate = toLocalDate(activeFromRaw);
  if (activeDate && targetDate < activeDate) {
    return { active: false, reason: "Not yet active" };
  }
  const inactiveDate = toLocalDate(inactiveFromRaw);
  if (inactiveDate && targetDate >= inactiveDate) {
    return { active: false, reason: "Inactive" };
  }
  return { active: true, reason: "" };
}

function getDayNameForDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return "";
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return utc.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

function diffMinutes(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.round((end - start) / 60000);
}

export async function getReceptionDashboardData(
  hname: string,
  options: { date?: string | null; waitingThresholdMinutes?: number } = {},
): Promise<ReceptionDashboardResponse> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const today = getTodayInTimezone(tz.timezone);
  const targetDate =
    options.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date.trim())
      ? options.date.trim()
      : today;
  const isHistorical = targetDate !== today;
  const dayName =
    targetDate === today
      ? getDayNameInTimezone(tz.timezone)
      : getDayNameForDate(targetDate);
  const nowTime = getNowTimeShortInTimezone(tz.timezone);
  const nowMinutes = parseTimeToMinutes(nowTime);
  const nowIso = new Date().toISOString();
  const waitingThresholdMinutes =
    options.waitingThresholdMinutes && options.waitingThresholdMinutes > 0
      ? options.waitingThresholdMinutes
      : 30;

  const [
    hasDeptTable,
    hasDoctorTable,
    hasScheduleTable,
    hasConsultationTable,
  ] = await Promise.all([
    tableExists(pool, "department_master"),
    tableExists(pool, "consultant_doctor_master"),
    tableExists(pool, "consultant_doctor_schedule"),
    tableExists(pool, "doctor_consultation_entry"),
  ]);

  const [
    hasDceToken,
    hasDceStatus,
    hasDceSended,
    hasDceCreatedAt,
    hasDceUpdatedAt,
  ] = hasConsultationTable
    ? await Promise.all([
        columnExists(pool, "doctor_consultation_entry", "token_number"),
        columnExists(pool, "doctor_consultation_entry", "status"),
        columnExists(pool, "doctor_consultation_entry", "sended"),
        columnExists(pool, "doctor_consultation_entry", "created_at"),
        columnExists(pool, "doctor_consultation_entry", "updated_at"),
      ])
    : [false, false, false, false, false];

  const canJoinConsultation = hasConsultationTable && hasDceToken;

  const consultationCols = canJoinConsultation
    ? `dce.id AS dce_id,
       dce.status AS dce_status,
       dce.sended AS dce_sended,
       dce.created_at AS dce_created_at,
       dce.updated_at AS dce_updated_at`
    : `NULL::bigint AS dce_id,
       NULL::text AS dce_status,
       NULL::text AS dce_sended,
       NULL::timestamptz AS dce_created_at,
       NULL::timestamptz AS dce_updated_at`;

  const consultationJoin = canJoinConsultation
    ? `LEFT JOIN LATERAL (
         SELECT
           id,
           ${hasDceStatus ? "status" : "NULL::text AS status"},
           ${hasDceSended ? "sended" : "NULL::text AS sended"},
           ${hasDceCreatedAt ? "created_at" : "NULL::timestamptz AS created_at"},
           ${hasDceUpdatedAt ? "updated_at" : "NULL::timestamptz AS updated_at"}
         FROM doctor_consultation_entry
         WHERE token_number = a.id::text OR token_number = a.appointment_id_display
         ORDER BY id DESC
         LIMIT 1
       ) dce ON true`
    : "";

  const [
    deptRes,
    doctorRes,
    scheduleRes,
    overrideRes,
    auditRes,
    apptRes,
    priorVisitsRes,
    resourceRosterRes,
    resourceLeaveRes,
  ] = await Promise.all([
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
    pool
      .query<Record<string, unknown>>(
        `SELECT doctor_name, status, reason, updated_at
         FROM doctor_status_overrides
         WHERE effective_date = $1::date`,
        [targetDate],
      )
      .catch(() => ({ rows: [] as Record<string, unknown>[] })),
    pool
      .query<Record<string, unknown>>(
        `SELECT id, doctor_name, old_status, new_status, reason, effective_date::text,
                changed_by_name, changed_by_username, changed_at
         FROM doctor_status_audit_logs
         ORDER BY changed_at DESC
         LIMIT 25`,
      )
      .catch(() => ({ rows: [] as Record<string, unknown>[] })),
    pool.query<Record<string, unknown>>(
      `SELECT
         a.id,
         a.appointment_date::text AS appointment_date,
         a.department,
         a.doctor,
         a.patient_id,
         a.patient_name,
         a.patient_phone,
         a.appointment_time::text AS appointment_time,
         a.appointment_end_time::text AS appointment_end_time,
         a.time_slot_minutes,
         a.patient_type,
         a.status,
         a.check_in_time,
         a.appointment_number,
         a.appointment_id_display,
         a.queue_id,
         a.has_attendant,
         a.attendant_name,
         a.attendant_phone,
         a.attendant_gender,
         a.attendant_relation,
         a.consultation_type,
         a.consultation_fee,
         a.consultation_started_at,
         a.consultation_ended_at,
         a.transferred_from_doctor,
         a.transferred_to_doctor,
         v.id AS vitals_id,
         v.created_at AS vitals_created_at,
         ${consultationCols},
         inv.invoice_number,
         inv.payment_status,
         inv.payable_amount AS invoice_payable
       FROM appointments a
       LEFT JOIN LATERAL (
         SELECT id, created_at
         FROM vitals
         WHERE appointment_id = a.id
         ORDER BY id DESC
         LIMIT 1
       ) v ON true
       ${consultationJoin}
       LEFT JOIN LATERAL (
         SELECT invoice_number, payment_status, payable_amount
         FROM billing_invoice
         WHERE billing_type = 'Consultation'
           AND (token_number = a.id::text OR token_number = a.appointment_id_display)
           AND payment_status <> 'Cancelled'
         ORDER BY id DESC
         LIMIT 1
       ) inv ON true
       WHERE a.appointment_date = $1::date
       ORDER BY a.appointment_time ASC NULLS LAST, a.check_in_time ASC NULLS LAST, a.id ASC`,
      [targetDate],
    ),
    pool.query<{ patient_id: string | null; patient_phone: string | null }>(
      `SELECT DISTINCT patient_id, patient_phone
       FROM appointments
       WHERE appointment_date < $1::date
         AND status IN ('Conslt', 'Completed', 'Pharmacy', 'Walked-out')`,
      [targetDate],
    ),
    pool
      .query<{
        consultant_doctor_id: number;
        shift_code: string | null;
        shift_name: string | null;
        start_time: string | null;
        end_time: string | null;
        department_name: string | null;
      }>(
        `SELECT s.consultant_doctor_id, a.snapshot_shift_code AS shift_code,
                a.snapshot_shift_name AS shift_name, a.snapshot_start_time AS start_time,
                a.snapshot_end_time AS end_time, d.department_type AS department_name
         FROM resource_duty_assignments a
         JOIN staff_master s ON s.id = a.staff_id
         LEFT JOIN department_master d ON d.id = a.department_id
         WHERE s.consultant_doctor_id IS NOT NULL
           AND a.duty_date = $1::date
           AND a.roster_status = 'Published'
           AND a.entry_type = 'SHIFT'
           AND a.conflict_flag = FALSE`,
        [targetDate],
      )
      .catch(() => ({
        rows: [] as Array<{
          consultant_doctor_id: number;
          shift_code: string | null;
          shift_name: string | null;
          start_time: string | null;
          end_time: string | null;
          department_name: string | null;
        }>,
      })),
    pool
      .query<{ consultant_doctor_id: number; leave_type_name: string }>(
        `SELECT s.consultant_doctor_id, l.leave_type_name
         FROM resource_leave_entries l
         JOIN staff_master s ON s.id = l.staff_id
         WHERE s.consultant_doctor_id IS NOT NULL
           AND l.status = 'Active'
           AND l.from_date <= $1::date
           AND l.to_date >= $1::date`,
        [targetDate],
      )
      .catch(() => ({
        rows: [] as Array<{ consultant_doctor_id: number; leave_type_name: string }>,
      })),
  ]);

  const rosterByDocId = new Map<number, string>();
  for (const rr of resourceRosterRes.rows) {
    const did = Number(rr.consultant_doctor_id);
    if (!did) continue;
    const label = `${rr.shift_code ?? "Duty"} (${String(rr.start_time ?? "").slice(0, 5)}–${String(rr.end_time ?? "").slice(0, 5)}${rr.department_name ? ` · ${rr.department_name}` : ""})`;
    const prev = rosterByDocId.get(did);
    rosterByDocId.set(did, prev ? `${prev}, ${label}` : label);
  }
  const resourceLeaveByDocId = new Map<number, string>();
  for (const rl of resourceLeaveRes.rows) {
    const did = Number(rl.consultant_doctor_id);
    if (did) resourceLeaveByDocId.set(did, String(rl.leave_type_name || "On Leave"));
  }

  const returningPidSet = new Set<string>();
  const returningPhoneSet = new Set<string>();
  for (const pv of priorVisitsRes.rows) {
    if (pv.patient_id) returningPidSet.add(pv.patient_id.trim().toLowerCase());
    if (pv.patient_phone) {
      const digits = pv.patient_phone.replace(/\D/g, "");
      if (digits.length >= 10) returningPhoneSet.add(digits.slice(-10));
    }
  }

  // Build queue rows
  const queueRows: ReceptionQueueRow[] = apptRes.rows.map((r) => {
    const rawStatus = String(r.status ?? "Scheduled").trim();
    const statusLower = rawStatus.toLowerCase();
    const isWalkIn = String(r.patient_type ?? "").toLowerCase().includes("walk");
    const isCancelled = statusLower === "cancelled" || statusLower === "canceled";
    const isNoShow = statusLower === "no-show" || statusLower === "noshow";
    const isTransferred = Boolean(r.transferred_from_doctor || r.transferred_to_doctor);
    const hasCheckIn =
      Boolean(r.check_in_time) ||
      [
        "checked in",
        "vitals",
        "conslt",
        "lab",
        "pharmacy",
        "completed",
        "walked out",
        "walked-out",
        "walkedout",
      ].includes(statusLower);
    const vitalsCompleted = Boolean(r.vitals_id) || ["conslt", "pharmacy", "completed"].includes(statusLower);
    const dceStatusLower = String(r.dce_status ?? "").trim().toLowerCase();
    const dceEnded =
      dceStatusLower === "completed" ||
      String(r.dce_sended ?? "").trim().toLowerCase() === "yes" ||
      statusLower === "conslt" ||
      statusLower === "completed" ||
      statusLower === "pharmacy";

    const consultationStartTime = r.consultation_started_at
      ? new Date(String(r.consultation_started_at)).toISOString()
      : dceStatusLower === "draft" && r.dce_created_at
        ? new Date(String(r.dce_created_at)).toISOString()
        : null;
    const consultationEndTime = r.consultation_ended_at
      ? new Date(String(r.consultation_ended_at)).toISOString()
      : dceEnded && r.dce_updated_at
        ? new Date(String(r.dce_updated_at)).toISOString()
        : null;
    const checkInIso = r.check_in_time ? new Date(String(r.check_in_time)).toISOString() : null;

    let workflowStatus: WorkflowStatus = "Scheduled";
    if (isCancelled) {
      workflowStatus = "Cancelled";
    } else if (isNoShow) {
      workflowStatus = "No-show";
    } else if (statusLower === "walked out" || statusLower === "walked-out" || statusLower === "walkedout") {
      workflowStatus = "Walked-out";
    } else if (dceEnded) {
      workflowStatus = "Consultation Completed";
    } else if (consultationStartTime && !consultationEndTime) {
      workflowStatus = "In Consultation";
    } else if (hasCheckIn && vitalsCompleted) {
      workflowStatus = "Waiting for Consultation";
    } else if (hasCheckIn && !vitalsCompleted) {
      workflowStatus = statusLower === "vitals" ? "Vitals Pending" : "Checked-in";
    } else if (isTransferred && statusLower === "scheduled") {
      workflowStatus = "Transferred";
    }

    const waitingMinutes =
      checkInIso && !isCancelled && !isNoShow
        ? consultationStartTime
          ? diffMinutes(checkInIso, consultationStartTime)
          : !isHistorical && !dceEnded
            ? diffMinutes(checkInIso, nowIso)
            : null
        : null;

    const pid = String(r.patient_id ?? "").trim();
    const phone = String(r.patient_phone ?? "").trim();
    const phoneDigits = phone.replace(/\D/g, "").slice(-10);
    const isFollowUp =
      (pid && returningPidSet.has(pid.toLowerCase())) ||
      (phoneDigits.length === 10 && returningPhoneSet.has(phoneDigits));

    const feeVal = r.consultation_fee !== null && r.consultation_fee !== undefined
      ? Number(r.consultation_fee)
      : null;

    return {
      appointmentId: Number(r.id),
      patientId: pid,
      patientName: String(r.patient_name ?? "Patient").trim(),
      patientPhone: phone,
      referenceNumber: String(r.appointment_id_display ?? `#${r.id}`),
      queueId: String(r.queue_id ?? ""),
      department: String(r.department ?? "").trim(),
      doctor: String(r.doctor ?? "").trim(),
      visitType: isWalkIn ? "Walk-in" : "Scheduled",
      patientCategory: isFollowUp ? "Follow-up" : "New",
      appointmentDate: String(r.appointment_date ?? targetDate).slice(0, 10),
      appointmentTime: r.appointment_time ? String(r.appointment_time).slice(0, 5) : "",
      checkInTime: checkInIso,
      consultationStartTime,
      consultationEndTime,
      waitingMinutes,
      hasAttendant: Boolean(r.has_attendant),
      attendantName: String(r.attendant_name ?? "").trim(),
      attendantPhone: String(r.attendant_phone ?? "").trim(),
      attendantGender: String(r.attendant_gender ?? "").trim(),
      attendantRelation: String(r.attendant_relation ?? "").trim(),
      consultationType: String(r.consultation_type ?? "General Consultation").trim(),
      consultationFee: feeVal !== null && Number.isFinite(feeVal) ? feeVal : null,
      invoiceNumber: r.invoice_number ? String(r.invoice_number) : null,
      paymentStatus: r.payment_status ? String(r.payment_status) : "Unbilled",
      rawStatus,
      workflowStatus,
      vitalsCompleted,
      isCancelled,
      isNoShow,
      isTransferred,
    };
  });

  // Group overrides, schedules, and queue rows by doctor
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

  const schedulesByDoctor = new Map<string, Record<string, unknown>[]>();
  for (const sched of scheduleRes.rows) {
    const docKey = String(
      sched.consultant_doctor_name ?? sched.consultantDoctorName ?? "",
    )
      .trim()
      .toLowerCase();
    if (!docKey) continue;
    const arr = schedulesByDoctor.get(docKey) ?? [];
    arr.push(sched);
    schedulesByDoctor.set(docKey, arr);
  }

  const queueByDoctor = new Map<string, ReceptionQueueRow[]>();
  for (const q of queueRows) {
    const docKey = q.doctor.toLowerCase();
    if (!docKey) continue;
    const arr = queueByDoctor.get(docKey) ?? [];
    arr.push(q);
    queueByDoctor.set(docKey, arr);
  }

  // Initialize departments from department_master
  const deptMap = new Map<
    string,
    { name: string; code: string; doctors: ReceptionDoctorRow[] }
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

  const allDoctors: ReceptionDoctorRow[] = [];
  const doctorResourceAlerts: ReceptionAlert[] = [];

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
      row.clinic ?? row.department ?? row.department_type ?? row.departmentType ?? "General",
    ).trim();
    const deptKey = deptName.toLowerCase();
    if (!deptMap.has(deptKey)) {
      deptMap.set(deptKey, { name: deptName, code: "", doctors: [] });
    }

    const docKey = name.toLowerCase();
    const docQueue = queueByDoctor.get(docKey) ?? [];

    const activeState = isTimestampActiveForDate(
      row.active_from ?? row.activeFrom,
      row.inactive_from ?? row.inactiveFrom,
      targetDate,
      tz.timezone,
    );

    const docSchedules = schedulesByDoctor.get(docKey) ?? [];
    const matchingSchedules = docSchedules.filter((s) => {
      const schedActive = isTimestampActiveForDate(
        s.active_from ?? s.activeFrom,
        s.inactive_from ?? s.inactiveFrom,
        targetDate,
        tz.timezone,
      );
      if (!schedActive.active) return false;

      const fromDate = normalizeDateStr(s.appointment_from_date ?? s.appointmentFromDate);
      const toDate = normalizeDateStr(s.appointment_to_date ?? s.appointmentToDate);
      if (fromDate && targetDate < fromDate) return false;
      if (toDate && targetDate > toDate) return false;

      const days = parseDaysList(s.days_available ?? s.daysAvailable);
      if (days.length > 0 && !days.some((d) => d.toLowerCase() === dayName.toLowerCase())) {
        return false;
      }
      return true;
    });

    let consultationHours: string | null = null;
    let slotCapacityFromSchedule: number | null = null;
    let shiftNotStarted = false;
    let shiftEnded = false;
    let withinShift = false;
    let nextAvailableSlot: string | null = null;

    const bookedTimes = new Set(
      docQueue
        .filter((q) => !q.isCancelled && q.appointmentTime)
        .map((q) => q.appointmentTime),
    );

    for (const s of matchingSchedules) {
      const fromTime = String(s.available_time_from ?? s.availableTimeFrom ?? "").trim().slice(0, 5);
      const toTime = String(s.available_time_to ?? s.availableTimeTo ?? "").trim().slice(0, 5);
      const fromMin = fromTime ? parseTimeToMinutes(fromTime) : null;
      const toMin = toTime ? parseTimeToMinutes(toTime) : null;
      const slotMinutes = Number(s.time_slot_minutes ?? s.timeSlotMinutes ?? 0);

      if (fromTime && toTime && !consultationHours) {
        consultationHours = `${fromTime} – ${toTime}`;
      }

      if (fromMin !== null && toMin !== null && slotMinutes > 0 && toMin > fromMin) {
        slotCapacityFromSchedule =
          (slotCapacityFromSchedule ?? 0) + Math.floor((toMin - fromMin) / slotMinutes);

        if (!nextAvailableSlot && !isHistorical) {
          const minCursorStart =
            nowMinutes !== null ? Math.max(fromMin, nowMinutes) : fromMin;
          for (let t = fromMin; t + slotMinutes <= toMin; t += slotMinutes) {
            if (t < minCursorStart) continue;
            const slotStr = formatMinutesToHHMM(t);
            if (!bookedTimes.has(slotStr)) {
              nextAvailableSlot = slotStr;
              break;
            }
          }
        }
      }

      if (!isHistorical && nowMinutes !== null) {
        if (fromMin !== null && nowMinutes < fromMin) {
          shiftNotStarted = true;
        } else if (toMin !== null && nowMinutes > toMin) {
          shiftEnded = true;
        } else {
          withinShift = true;
        }
      } else {
        withinShift = true;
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

    // Patient counts
    const scheduledCount = docQueue.filter((q) => q.visitType === "Scheduled" && !q.isCancelled).length;
    const walkInCount = docQueue.filter((q) => q.visitType === "Walk-in" && !q.isCancelled).length;
    const totalAssigned = docQueue.filter((q) => !q.isCancelled).length;
    const checkedIn = docQueue.filter((q) => Boolean(q.checkInTime) && !q.isCancelled).length;
    const yetToArrive = docQueue.filter((q) => q.workflowStatus === "Scheduled" || q.workflowStatus === "Transferred").length;
    const waitingList = docQueue.filter(
      (q) =>
        q.workflowStatus === "Checked-in" ||
        q.workflowStatus === "Vitals Pending" ||
        q.workflowStatus === "Waiting for Consultation",
    );
    const waiting = waitingList.length;
    const consultingList = docQueue.filter((q) => q.workflowStatus === "In Consultation");
    const consulting = consultingList.length;
    const completed = docQueue.filter(
      (q) =>
        q.workflowStatus === "Consultation Completed" ||
        q.workflowStatus === "Walked-out",
    ).length;
    const cancelled = docQueue.filter((q) => q.isCancelled).length;
    const noShow = docQueue.filter((q) => q.isNoShow).length;
    const transferred = docQueue.filter((q) => q.isTransferred).length;

    const remainingCapacity =
      appointmentLimit !== null ? Math.max(0, appointmentLimit - totalAssigned) : null;

    const currentConsult = consultingList[0] ?? null;
    const nextWaiting = waitingList[0] ?? null;

    const waitSamples = docQueue
      .map((q) => q.waitingMinutes)
      .filter((m): m is number => m !== null && m >= 0);
    const avgWaitingMinutes =
      waitSamples.length > 0
        ? Math.round(waitSamples.reduce((a, b) => a + b, 0) / waitSamples.length)
        : null;

    const consultSamples = docQueue
      .map((q) => diffMinutes(q.consultationStartTime, q.consultationEndTime))
      .filter((m): m is number => m !== null && m >= 0);
    const avgConsultationMinutes =
      consultSamples.length > 0
        ? Math.round(consultSamples.reduce((a, b) => a + b, 0) / consultSamples.length)
        : null;

    const manualOverride = overrideMap.get(docKey) ?? null;

    let availabilityStatus: OperationalDoctorStatus = "Available";
    let availabilityReason = "Accepting patients";
    let acceptingNewPatients = true;

    if (!activeState.active) {
      availabilityStatus = "Unavailable";
      availabilityReason = activeState.reason;
      acceptingNewPatients = false;
    } else if (manualOverride) {
      const ovStatus = manualOverride.status;
      if (ovStatus === "On Break") {
        availabilityStatus = "On Break";
        availabilityReason = manualOverride.reason || "Doctor on break";
        acceptingNewPatients = false;
      } else if (ovStatus === "Off Duty") {
        availabilityStatus = "Off Duty";
        availabilityReason = manualOverride.reason || "Off duty";
        acceptingNewPatients = false;
      } else if (ovStatus === "Unavailable") {
        availabilityStatus = "Unavailable";
        availabilityReason = manualOverride.reason || "Marked unavailable";
        acceptingNewPatients = false;
      } else {
        // Manual Available
        if (remainingCapacity !== null && remainingCapacity <= 0) {
          availabilityStatus = "Appointment Limit Reached";
          availabilityReason = "Daily appointment limit reached";
          acceptingNewPatients = false;
        } else if (consulting > 0) {
          availabilityStatus = "Currently Consulting";
          availabilityReason = "In consultation · Accepting queue";
          acceptingNewPatients = true;
        }
      }
    } else if (matchingSchedules.length === 0) {
      availabilityStatus = "Unavailable";
      availabilityReason = "No schedule for this date";
      acceptingNewPatients = false;
    } else if (!withinShift && shiftEnded) {
      availabilityStatus = "Off Duty";
      availabilityReason = "Consultation hours ended";
      acceptingNewPatients = false;
    } else if (!withinShift && shiftNotStarted) {
      availabilityStatus = "Not Yet Started";
      availabilityReason = consultationHours
        ? `Starts at ${consultationHours.split("–")[0]?.trim()}`
        : "Shift not started";
      acceptingNewPatients = remainingCapacity === null || remainingCapacity > 0;
    } else if (remainingCapacity !== null && remainingCapacity <= 0) {
      availabilityStatus = "Appointment Limit Reached";
      availabilityReason = "Daily appointment limit reached";
      acceptingNewPatients = false;
    } else if (consulting > 0) {
      availabilityStatus = "Currently Consulting";
      availabilityReason = "In consultation · Accepting queue";
      acceptingNewPatients = true;
    }

    const docRow: ReceptionDoctorRow = {
      doctorId: String(row.id ?? row.code ?? name),
      code: String(row.code ?? "").trim(),
      name,
      department: deptName,
      specialization: String(row.specialization ?? "").trim(),
      consultationRoom: String(row.room_no ?? row.roomNo ?? "").trim(),
      consultationHours,
      appointmentLimit,
      availabilityStatus,
      availabilityReason,
      manualStatusOverride: manualOverride?.status ?? null,
      acceptingNewPatients,
      scheduledCount,
      walkInCount,
      totalAssigned,
      checkedIn,
      yetToArrive,
      waiting,
      consulting,
      completed,
      cancelled,
      noShow,
      transferred,
      remainingCapacity,
      currentPatientName: currentConsult?.patientName ?? null,
      currentPatientId: currentConsult?.patientId ?? null,
      currentQueueNumber: currentConsult?.queueId ?? null,
      consultationStartTime: currentConsult?.consultationStartTime ?? null,
      elapsedConsultationMinutes: currentConsult?.consultationStartTime
        ? diffMinutes(currentConsult.consultationStartTime, nowIso)
        : null,
      nextPatientName: nextWaiting?.patientName ?? null,
      nextQueueNumber: nextWaiting?.queueId ?? null,
      avgConsultationMinutes,
      avgWaitingMinutes,
      nextAvailableSlot,
      rosterShiftLabel: row.id ? rosterByDocId.get(Number(row.id)) ?? null : null,
      onLeaveInResource: row.id ? resourceLeaveByDocId.has(Number(row.id)) : false,
      resourceLeaveLabel: row.id ? resourceLeaveByDocId.get(Number(row.id)) ?? null : null,
    };

    if (row.id && resourceLeaveByDocId.has(Number(row.id)) && matchingSchedules.length > 0) {
      // Non-blocking coordination warning (never overrides OP Doctor Schedule)
      doctorResourceAlerts.push({
        id: `res-leave-doc-${row.id}`,
        severity: "warning",
        type: "Leave vs OP Schedule",
        title: `${name}: Active Resource Leave with OP Schedule`,
        message: `${deptName} · Recorded ${resourceLeaveByDocId.get(Number(row.id))} in Resource Management.`,
        department: deptName,
        doctor: name,
        targetTab: "doctors",
      });
    }

    deptMap.get(deptKey)!.doctors.push(docRow);
    allDoctors.push(docRow);
  }

  // Build department cards
  const departments: ReceptionDepartmentCard[] = Array.from(deptMap.values()).map(
    (dept) => {
      const totalDoctors = dept.doctors.length;
      const doctorsScheduledToday = dept.doctors.filter(
        (d) =>
          d.availabilityStatus !== "Unavailable" &&
          d.availabilityStatus !== "Off Duty",
      ).length;
      const availableDoctors = dept.doctors.filter(
        (d) => d.acceptingNewPatients,
      ).length;
      const consultingDoctors = dept.doctors.filter(
        (d) => d.availabilityStatus === "Currently Consulting" || d.consulting > 0,
      ).length;
      const unavailableDoctors = dept.doctors.filter(
        (d) => !d.acceptingNewPatients,
      ).length;
      const patientsWaiting = dept.doctors.reduce((sum, d) => sum + d.waiting, 0);
      const completedConsultations = dept.doctors.reduce((sum, d) => sum + d.completed, 0);

      const finiteCapacities = dept.doctors
        .filter((d) => d.acceptingNewPatients && d.remainingCapacity !== null)
        .map((d) => d.remainingCapacity as number);
      const hasUnlimited = dept.doctors.some(
        (d) => d.acceptingNewPatients && d.remainingCapacity === null,
      );
      const remainingCapacity =
        hasUnlimited
          ? null
          : finiteCapacities.length > 0
            ? finiteCapacities.reduce((a, b) => a + b, 0)
            : 0;

      const deptWaitSamples = dept.doctors
        .map((d) => d.avgWaitingMinutes)
        .filter((m): m is number => m !== null);
      const averageWaitingMinutes =
        deptWaitSamples.length > 0
          ? Math.round(
              deptWaitSamples.reduce((a, b) => a + b, 0) / deptWaitSamples.length,
            )
          : null;

      return {
        name: dept.name,
        code: dept.code,
        totalDoctors,
        doctorsScheduledToday,
        availableDoctors,
        consultingDoctors,
        unavailableDoctors,
        patientsWaiting,
        completedConsultations,
        remainingCapacity,
        averageWaitingMinutes,
        isAvailable: availableDoctors > 0,
        doctors: dept.doctors,
      };
    },
  );

  // Compute overview summary
  const allWaitSamples = queueRows
    .map((q) => q.waitingMinutes)
    .filter((m): m is number => m !== null && m >= 0);

  const availableDepartmentsCount = departments.filter((d) => d.isAvailable).length;

  const summary: ReceptionOverviewSummary = {
    totalDepartments: departments.length,
    availableDepartments: availableDepartmentsCount,
    unavailableDepartments: departments.length - availableDepartmentsCount,
    totalDoctorsScheduled: allDoctors.filter(
      (d) => d.availabilityStatus !== "Unavailable",
    ).length,
    doctorsAvailable: allDoctors.filter((d) => d.acceptingNewPatients).length,
    doctorsConsulting: allDoctors.filter(
      (d) => d.availabilityStatus === "Currently Consulting" || d.consulting > 0,
    ).length,
    doctorsUnavailable: allDoctors.filter((d) => !d.acceptingNewPatients).length,
    totalScheduledAppointments: queueRows.filter((q) => q.visitType === "Scheduled").length,
    totalWalkIns: queueRows.filter((q) => q.visitType === "Walk-in").length,
    totalCheckedIn: queueRows.filter((q) => Boolean(q.checkInTime) && !q.isCancelled).length,
    patientsYetToArrive: queueRows.filter(
      (q) => q.workflowStatus === "Scheduled" || q.workflowStatus === "Transferred",
    ).length,
    patientsWaiting: queueRows.filter(
      (q) =>
        q.workflowStatus === "Checked-in" ||
        q.workflowStatus === "Vitals Pending" ||
        q.workflowStatus === "Waiting for Consultation",
    ).length,
    patientsInConsultation: queueRows.filter(
      (q) => q.workflowStatus === "In Consultation",
    ).length,
    completedConsultations: queueRows.filter(
      (q) =>
        q.workflowStatus === "Consultation Completed" ||
        q.workflowStatus === "Walked-out",
    ).length,
    cancelledAppointments: queueRows.filter((q) => q.isCancelled).length,
    noShowPatients: queueRows.filter((q) => q.isNoShow).length,
    averageWaitingMinutes:
      allWaitSamples.length > 0
        ? Math.round(allWaitSamples.reduce((a, b) => a + b, 0) / allWaitSamples.length)
        : null,
  };

  // Build deduplicated operational alerts
  const alerts: ReceptionAlert[] = [...doctorResourceAlerts];
  for (const dept of departments) {
    if (dept.totalDoctors > 0 && dept.availableDoctors === 0) {
      alerts.push({
        id: `dept-unavail-${dept.name}`,
        severity: "critical",
        type: "Department Unavailable",
        title: `${dept.name}: No Available Doctors`,
        message: `All ${dept.totalDoctors} doctor(s) in ${dept.name} are unavailable or at capacity.`,
        department: dept.name,
        targetTab: "departments",
      });
    }
  }

  for (const doc of allDoctors) {
    if (doc.availabilityStatus === "On Break") {
      alerts.push({
        id: `doc-break-${doc.name}`,
        severity: "warning",
        type: "Doctor on Break",
        title: `${doc.name} is On Break`,
        message: `${doc.department} · ${doc.waiting} patient(s) waiting in queue.`,
        department: doc.department,
        doctor: doc.name,
        targetTab: "doctors",
      });
    } else if (doc.availabilityStatus === "Appointment Limit Reached") {
      alerts.push({
        id: `doc-full-${doc.name}`,
        severity: "warning",
        type: "Appointment Limit Reached",
        title: `${doc.name}: Daily Limit Reached`,
        message: `${doc.department} · ${doc.totalAssigned}/${doc.appointmentLimit} slots booked.`,
        department: doc.department,
        doctor: doc.name,
        targetTab: "doctors",
      });
    } else if (doc.availabilityStatus === "Unavailable" && doc.waiting > 0) {
      alerts.push({
        id: `doc-reassign-${doc.name}`,
        severity: "critical",
        type: "Reassignment Required",
        title: `${doc.name} Unavailable with ${doc.waiting} Waiting`,
        message: `Patients in ${doc.department} require reassignment to an available doctor.`,
        department: doc.department,
        doctor: doc.name,
        targetTab: "queue",
        statusFilter: "Waiting",
      });
    }
  }

  if (!isHistorical) {
    for (const q of queueRows) {
      if (
        (q.workflowStatus === "Checked-in" ||
          q.workflowStatus === "Vitals Pending" ||
          q.workflowStatus === "Waiting for Consultation") &&
        q.waitingMinutes !== null &&
        q.waitingMinutes >= waitingThresholdMinutes
      ) {
        alerts.push({
          id: `wait-${q.appointmentId}`,
          severity: "warning",
          type: "Excessive Waiting Time",
          title: `${q.patientName} waiting ${q.waitingMinutes}m`,
          message: `Queue #${q.queueId || q.appointmentId} · ${q.doctor} (${q.department})`,
          department: q.department,
          doctor: q.doctor,
          patientId: q.patientId,
          targetTab: "queue",
          statusFilter: "Waiting",
        });
      }
      if (q.isNoShow) {
        alerts.push({
          id: `noshow-${q.appointmentId}`,
          severity: "info",
          type: "No-show Patient",
          title: `No-show: ${q.patientName}`,
          message: `${q.appointmentTime || ""} · ${q.doctor} (${q.department})`,
          department: q.department,
          doctor: q.doctor,
          patientId: q.patientId,
          targetTab: "queue",
          statusFilter: "No-show",
        });
      }
    }
  }

  const statusAuditLogs: DoctorStatusAuditItem[] = auditRes.rows.map((row) => ({
    id: Number(row.id),
    doctorName: String(row.doctor_name ?? ""),
    oldStatus: row.old_status ? String(row.old_status) : null,
    newStatus: String(row.new_status ?? ""),
    reason: row.reason ? String(row.reason) : null,
    effectiveDate: String(row.effective_date ?? "").slice(0, 10),
    changedByName: row.changed_by_name ? String(row.changed_by_name) : null,
    changedByUsername: row.changed_by_username ? String(row.changed_by_username) : null,
    changedAt: row.changed_at ? new Date(String(row.changed_at)).toISOString() : "",
  }));

  return {
    date: targetDate,
    today,
    isHistorical,
    timezone: tz.timezone,
    waitingThresholdMinutes,
    summary,
    departments,
    doctors: allDoctors,
    queue: queueRows,
    alerts: alerts.slice(0, 20),
    statusAuditLogs,
  };
}

export async function updateDoctorOperationalStatus(
  hname: string,
  input: {
    doctorName: string;
    doctorCode?: string;
    status: ManualDoctorOverrideStatus;
    reason?: string;
    effectiveDate?: string;
    actorUsername?: string;
    actorName?: string;
  },
) {
  const allowed: ManualDoctorOverrideStatus[] = [
    "Available",
    "On Break",
    "Off Duty",
    "Unavailable",
    "Reset",
  ];
  if (!input.doctorName?.trim() || !allowed.includes(input.status)) {
    throw new ValidationError("Valid doctorName and status are required.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const effectiveDate =
    input.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate.trim())
      ? input.effectiveDate.trim()
      : getTodayInTimezone(tz.timezone);

  await withTransaction(pool, async (client) => {
    const existingRes = await client.query<{ status: string }>(
      `SELECT status FROM doctor_status_overrides
       WHERE LOWER(doctor_name) = LOWER($1) AND effective_date = $2::date
       LIMIT 1`,
      [input.doctorName.trim(), effectiveDate],
    );
    const oldStatus = existingRes.rows[0]?.status ?? null;

    if (input.status === "Reset") {
      await client.query(
        `DELETE FROM doctor_status_overrides
         WHERE LOWER(doctor_name) = LOWER($1) AND effective_date = $2::date`,
        [input.doctorName.trim(), effectiveDate],
      );
    } else {
      await client.query(
        `INSERT INTO doctor_status_overrides (
           doctor_name, doctor_code, status, reason, effective_date,
           updated_by_username, updated_by_name, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::date, $6, $7, NOW())
         ON CONFLICT (doctor_name, effective_date)
         DO UPDATE SET
           status = EXCLUDED.status,
           reason = EXCLUDED.reason,
           updated_by_username = EXCLUDED.updated_by_username,
           updated_by_name = EXCLUDED.updated_by_name,
           updated_at = NOW()`,
        [
          input.doctorName.trim(),
          input.doctorCode?.trim() || null,
          input.status,
          input.reason?.trim() || null,
          effectiveDate,
          input.actorUsername || null,
          input.actorName || null,
        ],
      );
    }

    await client.query(
      `INSERT INTO doctor_status_audit_logs (
         doctor_name, old_status, new_status, reason, effective_date,
         changed_by_username, changed_by_name, changed_at
       )
       VALUES ($1, $2, $3, $4, $5::date, $6, $7, NOW())`,
      [
        input.doctorName.trim(),
        oldStatus,
        input.status,
        input.reason?.trim() || null,
        effectiveDate,
        input.actorUsername || null,
        input.actorName || null,
      ],
    );
  });

  publishTenantEvent(hname, ["appointments", "vitals"]);
  return { success: true };
}

// ─── Daily Closing & Collection Report ────────────────────────────────────────

export type DailyReportPaymentModeItem = {
  method: string;
  amount: number;
  transactions: number;
};

export type DailyReportTransactionItem = {
  patientId: string;
  patientName: string;
  queueId: string;
  visitType: string;
  consultationType: string;
  consultationDateTime: string;
  consultationStatus: string;
  invoiceNumber: string | null;
  consultationFee: number;
  discount: number;
  tax: number;
  netPayable: number;
  amountPaid: number;
  outstandingAmount: number;
  paymentMethod: string | null;
  paymentStatus: string;
};

export type DailyReportDoctorSummary = {
  doctorName: string;
  doctorId: string;
  department: string;
  specialization: string;
  consultationHours: string | null;
  scheduledAppointments: number;
  walkInPatients: number;
  totalAssignedPatients: number;
  newPatients: number;
  followUpPatients: number;
  checkedInPatients: number;
  completedConsultations: number;
  pendingConsultations: number;
  cancelledAppointments: number;
  noShowPatients: number;
  transferredPatients: number;
  walkedOutPatients: number;
  firstConsultationStart: string | null;
  lastConsultationEnd: string | null;
  totalConsultationMinutes: number | null;
  avgConsultationMinutes: number | null;
  avgWaitingMinutes: number | null;
  longestWaitingMinutes: number | null;
  grossCharges: number;
  registrationFees: number;
  discounts: number;
  tax: number;
  netPayable: number;
  amountCollected: number;
  outstandingAmount: number;
  refunds: number;
  netCollection: number;
  paymentModes: DailyReportPaymentModeItem[];
  transactions: DailyReportTransactionItem[];
};

export type DailyClosingReportResponse = {
  fromDate: string;
  toDate: string;
  timezone: string;
  hospital: {
    name: string;
    address: string;
    phone: string;
    email: string;
    logoUrl: string | null;
  };
  generatedAt: string;
  generatedBy: string;
  totals: {
    scheduledAppointments: number;
    walkInPatients: number;
    totalAssignedPatients: number;
    completedConsultations: number;
    pendingConsultations: number;
    cancelledOrNoShow: number;
    grossCharges: number;
    discounts: number;
    tax: number;
    netPayable: number;
    amountCollected: number;
    outstandingAmount: number;
    refunds: number;
    netCollection: number;
  };
  paymentModeTotals: DailyReportPaymentModeItem[];
  departmentTotals: Array<{
    department: string;
    totalPatients: number;
    completedConsultations: number;
    netPayable: number;
    amountCollected: number;
    outstandingAmount: number;
    netCollection: number;
  }>;
  doctors: DailyReportDoctorSummary[];
};

export async function getDailyClosingReport(
  hname: string,
  options: {
    fromDate?: string | null;
    toDate?: string | null;
    department?: string | null;
    doctor?: string | null;
    generatedBy?: string;
  } = {},
): Promise<DailyClosingReportResponse> {
  const tenantPool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureMainSchema(pool);
  await ensureTenantSchema(tenantPool, hname);

  const today = getTodayInTimezone(tz.timezone);
  const fromDate =
    options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate.trim())
      ? options.fromDate.trim()
      : today;
  const toDate =
    options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate.trim())
      ? options.toDate.trim()
      : fromDate;

  const [
    hospMainRes,
    hasHospitalMaster,
    hasDoctorTable,
    hasScheduleTable,
    hasPayModeTable,
  ] = await Promise.all([
    pool.query<{ hospital_name: string; admin_mail: string; phone_number: string }>(
      `SELECT hospital_name, admin_mail, phone_number
       FROM hospitals WHERE LOWER(site_name) = LOWER($1) LIMIT 1`,
      [hname],
    ),
    tableExists(tenantPool, "hospital_master"),
    tableExists(tenantPool, "consultant_doctor_master"),
    tableExists(tenantPool, "consultant_doctor_schedule"),
    tableExists(tenantPool, "pay_mode_master"),
  ]);

  const [
    hospMasterRes,
    doctorRes,
    scheduleRes,
    payModeRes,
    apptRes,
    priorVisitsRes,
    invoiceRes,
    txnRes,
  ] = await Promise.all([
    hasHospitalMaster
      ? tenantPool.query<Record<string, unknown>>(
          `SELECT * FROM hospital_master ORDER BY id DESC LIMIT 1`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    hasDoctorTable
      ? tenantPool.query<Record<string, unknown>>(
          `SELECT * FROM consultant_doctor_master ORDER BY id ASC`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    hasScheduleTable
      ? tenantPool.query<Record<string, unknown>>(
          `SELECT * FROM consultant_doctor_schedule ORDER BY id ASC`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    hasPayModeTable
      ? tenantPool.query<Record<string, unknown>>(
          `SELECT * FROM pay_mode_master ORDER BY id ASC`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    tenantPool.query<Record<string, unknown>>(
      `SELECT a.id, a.appointment_date::text AS appointment_date, a.appointment_time::text AS appointment_time,
              a.department, a.doctor, a.patient_id, a.patient_name, a.patient_phone,
              a.patient_type, a.status, a.check_in_time, a.queue_id, a.appointment_id_display,
              a.consultation_type, a.consultation_fee, a.consultation_started_at, a.consultation_ended_at,
              a.transferred_from_doctor, a.transferred_to_doctor
       FROM appointments a
       WHERE a.appointment_date >= $1::date AND a.appointment_date <= $2::date
       ORDER BY a.appointment_date ASC, a.appointment_time ASC NULLS LAST, a.id ASC`,
      [fromDate, toDate],
    ),
    tenantPool.query<{ patient_id: string | null; patient_phone: string | null }>(
      `SELECT DISTINCT patient_id, patient_phone
       FROM appointments
       WHERE appointment_date < $1::date
         AND status IN ('Conslt', 'Completed', 'Pharmacy', 'Walked-out')`,
      [fromDate],
    ),
    tenantPool.query<Record<string, unknown>>(
      `SELECT id, invoice_number, patient_name, patient_id, token_number, billing_type,
              subtotal, registration_fee, tax_amount, discount_amount, payable_amount,
              payment_status, payment_method, doctor_name, consultation_type,
              consultation_date::text AS consultation_date, created_at, updated_at
       FROM billing_invoice
       WHERE billing_type = 'Consultation'
         AND (
           (consultation_date >= $1::date AND consultation_date <= $2::date)
           OR (consultation_date IS NULL AND (created_at AT TIME ZONE $3)::date >= $1::date AND (created_at AT TIME ZONE $3)::date <= $2::date)
         )`,
      [fromDate, toDate, tz.timezone],
    ),
    tenantPool
      .query<Record<string, unknown>>(
        `SELECT t.id, t.invoice_id, t.invoice_number, t.transaction_type, t.amount,
                t.payment_method, t.transacted_at,
                i.doctor_name, i.billing_type, i.token_number
         FROM billing_payment_transactions t
         JOIN billing_invoice i ON i.id = t.invoice_id
         WHERE i.billing_type = 'Consultation'
           AND (t.transacted_at AT TIME ZONE $3)::date >= $1::date
           AND (t.transacted_at AT TIME ZONE $3)::date <= $2::date`,
        [fromDate, toDate, tz.timezone],
      )
      .catch(() => ({ rows: [] as Record<string, unknown>[] })),
  ]);

  const hm = hospMasterRes.rows[0] ?? {};
  const hMain = hospMainRes.rows[0];
  const hospitalInfo = {
    name: String(hm.hospital_name ?? hMain?.hospital_name ?? hname),
    address: [hm.address, hm.city, hm.state, hm.zip_code]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
      .join(", "),
    phone: String(hm.phone ?? hm.mobile ?? hMain?.phone_number ?? "").trim(),
    email: String(hm.email ?? hMain?.admin_mail ?? "").trim(),
    logoUrl: hm.logo ? String(hm.logo) : null,
  };

  // Map doctors metadata
  const doctorMeta = new Map<
    string,
    { id: string; name: string; department: string; specialization: string; hours: string | null }
  >();
  for (const d of doctorRes.rows) {
    const name = String(
      d.doctor_consultant_name ?? d.doctorConsultantName ?? d.name ?? "",
    ).trim();
    if (!name) continue;
    doctorMeta.set(name.toLowerCase(), {
      id: String(d.code ?? d.id ?? ""),
      name,
      department: String(d.clinic ?? d.department ?? d.department_type ?? "General").trim(),
      specialization: String(d.specialization ?? "").trim(),
      hours: null,
    });
  }
  for (const s of scheduleRes.rows) {
    const name = String(s.consultant_doctor_name ?? s.consultantDoctorName ?? "")
      .trim()
      .toLowerCase();
    const meta = doctorMeta.get(name);
    if (meta && !meta.hours) {
      const f = String(s.available_time_from ?? "").trim().slice(0, 5);
      const t = String(s.available_time_to ?? "").trim().slice(0, 5);
      if (f && t) meta.hours = `${f} – ${t}`;
    }
  }

  const returningPidSet = new Set<string>();
  const returningPhoneSet = new Set<string>();
  for (const pv of priorVisitsRes.rows) {
    if (pv.patient_id) returningPidSet.add(pv.patient_id.trim().toLowerCase());
    if (pv.patient_phone) {
      const digits = pv.patient_phone.replace(/\D/g, "").slice(-10);
      if (digits.length === 10) returningPhoneSet.add(digits);
    }
  }

  // Index invoices by token_number & invoice_id
  const invoiceByToken = new Map<string, Record<string, unknown>>();
  const invoicesById = new Map<number, Record<string, unknown>>();
  for (const inv of invoiceRes.rows) {
    invoicesById.set(Number(inv.id), inv);
    const tok = String(inv.token_number ?? "").trim();
    if (tok && String(inv.payment_status ?? "") !== "Cancelled") {
      invoiceByToken.set(tok, inv);
    }
  }

  // Group payment transactions by invoice_id and by doctor_name (received on selected date range)
  const txnsByInvoiceId = new Map<number, Record<string, unknown>[]>();
  const txnsByDoctor = new Map<string, Record<string, unknown>[]>();
  for (const txn of txnRes.rows) {
    const invId = Number(txn.invoice_id);
    const list = txnsByInvoiceId.get(invId) ?? [];
    list.push(txn);
    txnsByInvoiceId.set(invId, list);

    const dKey = String(txn.doctor_name ?? "").trim().toLowerCase();
    if (dKey) {
      const dList = txnsByDoctor.get(dKey) ?? [];
      dList.push(txn);
      txnsByDoctor.set(dKey, dList);
    }
  }

  // Also include legacy Paid invoices created/updated in [fromDate, toDate] that have no transaction rows
  const legacyPaidInvoicesRes = await tenantPool.query<Record<string, unknown>>(
    `SELECT i.id, i.invoice_number, i.payable_amount, i.payment_method, i.doctor_name, i.updated_at
     FROM billing_invoice i
     WHERE i.billing_type = 'Consultation'
       AND i.payment_status = 'Paid'
       AND (i.updated_at AT TIME ZONE $3)::date >= $1::date
       AND (i.updated_at AT TIME ZONE $3)::date <= $2::date
       AND NOT EXISTS (
         SELECT 1 FROM billing_payment_transactions t WHERE t.invoice_id = i.id
       )`,
    [fromDate, toDate, tz.timezone],
  );
  for (const linv of legacyPaidInvoicesRes.rows) {
    const dKey = String(linv.doctor_name ?? "").trim().toLowerCase();
    if (dKey) {
      const dList = txnsByDoctor.get(dKey) ?? [];
      dList.push({
        invoice_id: linv.id,
        invoice_number: linv.invoice_number,
        transaction_type: "Payment",
        amount: linv.payable_amount,
        payment_method: linv.payment_method || "Cash",
        transacted_at: linv.updated_at,
        doctor_name: linv.doctor_name,
      });
      txnsByDoctor.set(dKey, dList);
    }
  }

  // Group appointments by doctor
  const apptsByDoctor = new Map<string, Record<string, unknown>[]>();
  for (const a of apptRes.rows) {
    const docName = String(a.doctor ?? "").trim();
    if (!docName) continue;
    const key = docName.toLowerCase();
    if (!doctorMeta.has(key)) {
      doctorMeta.set(key, {
        id: "",
        name: docName,
        department: String(a.department ?? "General").trim(),
        specialization: "",
        hours: null,
      });
    }
    const list = apptsByDoctor.get(key) ?? [];
    list.push(a);
    apptsByDoctor.set(key, list);
  }

  // Include doctors who had payment transactions on this date even if appointment was on another date
  for (const [dKey, list] of txnsByDoctor.entries()) {
    if (!doctorMeta.has(dKey) && list[0]?.doctor_name) {
      doctorMeta.set(dKey, {
        id: "",
        name: String(list[0].doctor_name),
        department: "General",
        specialization: "",
        hours: null,
      });
    }
  }

  const configuredPayModes = payModeRes.rows
    .map((r) => String(r.pay_mode ?? r.payMode ?? r.name ?? r.description ?? "").trim())
    .filter(Boolean);

  const deptFilter = options.department?.trim().toLowerCase() || "";
  const docFilter = options.doctor?.trim().toLowerCase() || "";

  const doctorSummaries: DailyReportDoctorSummary[] = [];

  for (const [docKey, meta] of doctorMeta.entries()) {
    if (deptFilter && deptFilter !== "all" && meta.department.toLowerCase() !== deptFilter) {
      continue;
    }
    if (docFilter && docFilter !== "all" && meta.name.toLowerCase() !== docFilter) {
      continue;
    }

    const docAppts = apptsByDoctor.get(docKey) ?? [];
    const docTxns = txnsByDoctor.get(docKey) ?? [];

    // Skip doctors with zero activity and zero collections when showing all doctors
    if (docAppts.length === 0 && docTxns.length === 0 && !docFilter) {
      continue;
    }

    let scheduledAppointments = 0;
    let walkInPatients = 0;
    let newPatients = 0;
    let followUpPatients = 0;
    let checkedInPatients = 0;
    let completedConsultations = 0;
    let pendingConsultations = 0;
    let cancelledAppointments = 0;
    let noShowPatients = 0;
    let transferredPatients = 0;
    let walkedOutPatients = 0;

    let firstStart: string | null = null;
    let lastEnd: string | null = null;
    const consultDurations: number[] = [];
    const waitDurations: number[] = [];

    let grossCharges = 0;
    let registrationFees = 0;
    let discounts = 0;
    let tax = 0;
    let netPayable = 0;
    let outstandingAmount = 0;

    const transactions: DailyReportTransactionItem[] = [];
    const seenInvoiceIds = new Set<number>();

    for (const a of docAppts) {
      const statusLower = String(a.status ?? "Scheduled").trim().toLowerCase();
      const isWalkIn = String(a.patient_type ?? "").toLowerCase().includes("walk");
      const isCancelled = statusLower === "cancelled" || statusLower === "canceled";
      const isNoShow = statusLower === "no-show" || statusLower === "noshow";
      const isTransferred = Boolean(a.transferred_from_doctor || a.transferred_to_doctor);
      const isWalkedOut =
        statusLower === "walked out" || statusLower === "walked-out" || statusLower === "walkedout";
      const isCompleted =
        statusLower === "conslt" || statusLower === "completed" || statusLower === "pharmacy" || isWalkedOut;
      const hasCheckIn = Boolean(a.check_in_time) || isCompleted || ["checked in", "vitals"].includes(statusLower);

      if (isCancelled) cancelledAppointments += 1;
      else if (isNoShow) noShowPatients += 1;
      else if (isWalkIn) walkInPatients += 1;
      else scheduledAppointments += 1;

      if (isTransferred) transferredPatients += 1;
      if (isWalkedOut) walkedOutPatients += 1;
      if (hasCheckIn && !isCancelled && !isNoShow) checkedInPatients += 1;
      if (isCompleted) completedConsultations += 1;
      else if (!isCancelled && !isNoShow) pendingConsultations += 1;

      const pid = String(a.patient_id ?? "").trim();
      const phoneDigits = String(a.patient_phone ?? "").replace(/\D/g, "").slice(-10);
      const isFollowUp =
        (pid && returningPidSet.has(pid.toLowerCase())) ||
        (phoneDigits.length === 10 && returningPhoneSet.has(phoneDigits));
      if (!isCancelled && !isNoShow) {
        if (isFollowUp) followUpPatients += 1;
        else newPatients += 1;
      }

      const startIso = a.consultation_started_at
        ? new Date(String(a.consultation_started_at)).toISOString()
        : null;
      const endIso = a.consultation_ended_at
        ? new Date(String(a.consultation_ended_at)).toISOString()
        : null;
      const checkInIso = a.check_in_time ? new Date(String(a.check_in_time)).toISOString() : null;

      if (startIso && (!firstStart || startIso < firstStart)) firstStart = startIso;
      if (endIso && (!lastEnd || endIso > lastEnd)) lastEnd = endIso;
      const cDur = diffMinutes(startIso, endIso);
      if (cDur !== null) consultDurations.push(cDur);
      const wDur = diffMinutes(checkInIso, startIso);
      if (wDur !== null) waitDurations.push(wDur);

      const inv =
        invoiceByToken.get(String(a.id)) ??
        (a.appointment_id_display ? invoiceByToken.get(String(a.appointment_id_display)) : undefined);

      const invId = inv ? Number(inv.id) : null;
      if (invId) seenInvoiceIds.add(invId);

      const invSubtotal = inv ? Number(inv.subtotal ?? 0) : Number(a.consultation_fee ?? 0);
      const invReg = inv ? Number(inv.registration_fee ?? 0) : 0;
      const invDisc = inv ? Number(inv.discount_amount ?? 0) : 0;
      const invTax = inv ? Number(inv.tax_amount ?? 0) : 0;
      const invPayable = inv ? Number(inv.payable_amount ?? 0) : Math.max(0, invSubtotal - invDisc + invTax);

      // Compute paid against this visit's invoice from transactions (or Paid status)
      let invPaid = 0;
      if (inv) {
        const invTxns = invId ? txnsByInvoiceId.get(invId) : undefined;
        if (invTxns && invTxns.length > 0) {
          invPaid = invTxns.reduce(
            (sum, t) => sum + (t.transaction_type === "Refund" ? -Number(t.amount ?? 0) : Number(t.amount ?? 0)),
            0,
          );
        } else if (String(inv.payment_status) === "Paid") {
          invPaid = invPayable;
        }
      }
      const invOutstanding = inv
        ? Math.max(0, invPayable - invPaid)
        : !isCancelled && !isNoShow
          ? invPayable
          : 0;

      if (!isCancelled && !isNoShow && (inv || a.consultation_fee !== null)) {
        grossCharges += invSubtotal;
        registrationFees += invReg;
        discounts += invDisc;
        tax += invTax;
        netPayable += invPayable;
        outstandingAmount += invOutstanding;
      }

      transactions.push({
        patientId: pid || "—",
        patientName: String(a.patient_name ?? "Patient"),
        queueId: String(a.queue_id ?? "—"),
        visitType: isWalkIn ? "Walk-in" : "Scheduled",
        consultationType: String(inv?.consultation_type ?? a.consultation_type ?? "General Consultation"),
        consultationDateTime:
          startIso ??
          checkInIso ??
          `${String(a.appointment_date).slice(0, 10)}${a.appointment_time ? `T${String(a.appointment_time).slice(0, 5)}:00` : ""}`,
        consultationStatus: String(a.status ?? "Scheduled"),
        invoiceNumber: inv ? String(inv.invoice_number) : null,
        consultationFee: invSubtotal,
        discount: invDisc,
        tax: invTax,
        netPayable: invPayable,
        amountPaid: invPaid,
        outstandingAmount: invOutstanding,
        paymentMethod: inv?.payment_method ? String(inv.payment_method) : null,
        paymentStatus: inv ? String(inv.payment_status ?? "Pending") : "Unbilled",
      });
    }

    // Payments & refunds received in [fromDate, toDate] (including prior-day invoices collected today)
    let amountCollected = 0;
    let refunds = 0;
    const modeMap = new Map<string, { amount: number; transactions: number }>();
    for (const pm of configuredPayModes) {
      modeMap.set(pm, { amount: 0, transactions: 0 });
    }

    for (const txn of docTxns) {
      const amt = Number(txn.amount ?? 0);
      if (String(txn.transaction_type) === "Refund") {
        refunds += amt;
      } else {
        amountCollected += amt;
        const method = String(txn.payment_method ?? "Cash").trim() || "Cash";
        const cur = modeMap.get(method) ?? { amount: 0, transactions: 0 };
        cur.amount += amt;
        cur.transactions += 1;
        modeMap.set(method, cur);
      }
    }

    const paymentModes: DailyReportPaymentModeItem[] = Array.from(modeMap.entries())
      .filter(([, v]) => v.transactions > 0 || v.amount > 0)
      .map(([method, v]) => ({
        method,
        amount: Math.round(v.amount * 100) / 100,
        transactions: v.transactions,
      }));

    doctorSummaries.push({
      doctorName: meta.name,
      doctorId: meta.id,
      department: meta.department,
      specialization: meta.specialization,
      consultationHours: meta.hours,
      scheduledAppointments,
      walkInPatients,
      totalAssignedPatients: scheduledAppointments + walkInPatients,
      newPatients,
      followUpPatients,
      checkedInPatients,
      completedConsultations,
      pendingConsultations,
      cancelledAppointments,
      noShowPatients,
      transferredPatients,
      walkedOutPatients,
      firstConsultationStart: firstStart,
      lastConsultationEnd: lastEnd,
      totalConsultationMinutes:
        consultDurations.length > 0
          ? consultDurations.reduce((a, b) => a + b, 0)
          : null,
      avgConsultationMinutes:
        consultDurations.length > 0
          ? Math.round(
              consultDurations.reduce((a, b) => a + b, 0) / consultDurations.length,
            )
          : null,
      avgWaitingMinutes:
        waitDurations.length > 0
          ? Math.round(waitDurations.reduce((a, b) => a + b, 0) / waitDurations.length)
          : null,
      longestWaitingMinutes:
        waitDurations.length > 0 ? Math.max(...waitDurations) : null,
      grossCharges: Math.round(grossCharges * 100) / 100,
      registrationFees: Math.round(registrationFees * 100) / 100,
      discounts: Math.round(discounts * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      netPayable: Math.round(netPayable * 100) / 100,
      amountCollected: Math.round(amountCollected * 100) / 100,
      outstandingAmount: Math.round(outstandingAmount * 100) / 100,
      refunds: Math.round(refunds * 100) / 100,
      netCollection: Math.round((amountCollected - refunds) * 100) / 100,
      paymentModes,
      transactions,
    });
  }

  // Aggregate department totals & hospital-wide totals
  const deptTotalMap = new Map<
    string,
    {
      department: string;
      totalPatients: number;
      completedConsultations: number;
      netPayable: number;
      amountCollected: number;
      outstandingAmount: number;
      netCollection: number;
    }
  >();
  const globalModeMap = new Map<string, { amount: number; transactions: number }>();

  const totals = {
    scheduledAppointments: 0,
    walkInPatients: 0,
    totalAssignedPatients: 0,
    completedConsultations: 0,
    pendingConsultations: 0,
    cancelledOrNoShow: 0,
    grossCharges: 0,
    discounts: 0,
    tax: 0,
    netPayable: 0,
    amountCollected: 0,
    outstandingAmount: 0,
    refunds: 0,
    netCollection: 0,
  };

  for (const d of doctorSummaries) {
    totals.scheduledAppointments += d.scheduledAppointments;
    totals.walkInPatients += d.walkInPatients;
    totals.totalAssignedPatients += d.totalAssignedPatients;
    totals.completedConsultations += d.completedConsultations;
    totals.pendingConsultations += d.pendingConsultations;
    totals.cancelledOrNoShow += d.cancelledAppointments + d.noShowPatients;
    totals.grossCharges += d.grossCharges;
    totals.discounts += d.discounts;
    totals.tax += d.tax;
    totals.netPayable += d.netPayable;
    totals.amountCollected += d.amountCollected;
    totals.outstandingAmount += d.outstandingAmount;
    totals.refunds += d.refunds;
    totals.netCollection += d.netCollection;

    const dt = deptTotalMap.get(d.department) ?? {
      department: d.department,
      totalPatients: 0,
      completedConsultations: 0,
      netPayable: 0,
      amountCollected: 0,
      outstandingAmount: 0,
      netCollection: 0,
    };
    dt.totalPatients += d.totalAssignedPatients;
    dt.completedConsultations += d.completedConsultations;
    dt.netPayable += d.netPayable;
    dt.amountCollected += d.amountCollected;
    dt.outstandingAmount += d.outstandingAmount;
    dt.netCollection += d.netCollection;
    deptTotalMap.set(d.department, dt);

    for (const pm of d.paymentModes) {
      const gm = globalModeMap.get(pm.method) ?? { amount: 0, transactions: 0 };
      gm.amount += pm.amount;
      gm.transactions += pm.transactions;
      globalModeMap.set(pm.method, gm);
    }
  }

  return {
    fromDate,
    toDate,
    timezone: tz.timezone,
    hospital: hospitalInfo,
    generatedAt: new Date().toISOString(),
    generatedBy: options.generatedBy || "Staff",
    totals,
    paymentModeTotals: Array.from(globalModeMap.entries()).map(([method, v]) => ({
      method,
      amount: Math.round(v.amount * 100) / 100,
      transactions: v.transactions,
    })),
    departmentTotals: Array.from(deptTotalMap.values()),
    doctors: doctorSummaries,
  };
}

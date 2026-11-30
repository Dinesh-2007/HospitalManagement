import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { tableExists } from "@/lib/db/helpers";
import { TABLE_NAMES } from "@/lib/infrastructure";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDayNameInTimezone,
  getHospitalTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";

export type DashboardAppointmentItem = {
  id: number;
  token: string;
  patientName: string;
  patientPhone: string;
  patientType: string;
  department: string;
  doctor: string;
  time: string;
  endTime: string;
  status: string;
  checkInTime: string;
  createdAt: string;
};

export type DashboardDoctorItem = {
  doctorName: string;
  code: string;
  department: string;
  roomNo: string;
  timeRanges: string;
  slotMinutes: number | null;
  appointmentsCount: number;
};

export type DashboardOutpatientItem = {
  id: number;
  token: string;
  patientName: string;
  patientPhone: string;
  department: string;
  doctor: string;
  visitType: string;
  stage: string;
  time: string;
};

export type DashboardInpatientItem = {
  id: number;
  patientId: string;
  patientName: string;
  department: string;
  ward: string;
  room: string;
  bed: string;
  allocatedAt: string;
  allocatedBy: string;
};

export type DashboardExitItem = {
  key: string;
  patientName: string;
  patientId: string;
  exitType: "OP Completed" | "IP Discharged";
  department: string;
  detail: string;
  tokenOrBed: string;
  time: string;
};

export type DashboardPharmacyItem = {
  id: number;
  token: string;
  patientName: string;
  patientPhone: string;
  source: "Walk-In" | "Consultation";
  dispenseStatus: string;
  paymentStatus: string;
  amount: number;
  returnedAmount: number;
  createdAt: string;
};

export type DashboardRevenueItem = {
  id: number;
  invoiceNumber: string;
  patientName: string;
  token: string;
  billingType: string;
  paymentMethod: string;
  paymentStatus: string;
  payableAmount: number;
  createdAt: string;
};

export type AdminDashboardData = {
  staff: {
    username: string;
    role: string;
  };
  today: string;
  dayName: string;
  timezone: string;
  counts: {
    appointmentsToday: number;
    scheduledToday: number;
    walkInsToday: number;
    doctorsAvailableToday: number;
    outpatientsToday: number;
    inpatientsActive: number;
    exitedToday: number;
    pharmacyToday: number;
    pendingPrescriptionsToday: number;
    revenuePaidToday: number;
    revenuePendingToday: number;
    revenueTotalToday: number;
  };
  lists: {
    appointments: DashboardAppointmentItem[];
    walkIns: DashboardAppointmentItem[];
    doctors: DashboardDoctorItem[];
    outpatients: DashboardOutpatientItem[];
    inpatients: DashboardInpatientItem[];
    exited: DashboardExitItem[];
    pharmacy: DashboardPharmacyItem[];
    revenue: DashboardRevenueItem[];
  };
};

function toStr(v: unknown): string {
  return String(v ?? "").trim();
}

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function formatTime24To12(raw: unknown): string {
  const s = toStr(raw);
  if (!s) return "";
  const match = s.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return s;
  const h24 = Number(match[1]);
  const min = match[2];
  if (!Number.isFinite(h24) || h24 < 0 || h24 > 23) return s;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${min} ${period}`;
}

function parseDaysList(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((d) => toStr(d).toLowerCase()).filter(Boolean);
  }
  const strVal = toStr(raw);
  if (!strVal) return [];
  try {
    const parsed = JSON.parse(strVal);
    if (Array.isArray(parsed)) {
      return parsed.map((d) => toStr(d).toLowerCase()).filter(Boolean);
    }
  } catch {
    // Fall back to comma-separated string
  }
  return strVal
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeDoctorKey(name: string): string {
  return name.toLowerCase().replace(/^dr\.?\s*/i, "").trim();
}

function isWalkInType(patientType: string): boolean {
  const lower = patientType.trim().toLowerCase();
  return lower === "walk-in" || lower === "walk in";
}

function resolveDisplayToken(row: Record<string, unknown>): string {
  return (
    toStr(row.appointment_id_display) ||
    toStr(row.queue_id) ||
    (row.appointment_number != null ? `#${row.appointment_number}` : "") ||
    toStr(row.id)
  );
}

/**
 * Aggregates live today-scoped operational KPIs and drill-down rows for the Admin Dashboard.
 */
export async function getAdminDashboardData(
  hname: string,
  staff: { username: string; role: string },
): Promise<AdminDashboardData> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  const dayName = getDayNameInTimezone(tz.timezone);
  const dayLower = dayName.toLowerCase();

  await ensureTenantSchema(pool, hname);

  const [hasScheduleTable, hasDoctorMaster, hasConsultTable] = await Promise.all([
    tableExists(pool, "consultant_doctor_schedule"),
    tableExists(pool, "consultant_doctor_master"),
    tableExists(pool, "doctor_consultation_entry"),
  ]);

  const BED_ALLOC = quoteIdentifier(TABLE_NAMES.BED_ALLOCATION);

  const [
    apptsRes,
    schedulesRes,
    doctorMastersRes,
    activeInpatientsRes,
    dischargedTodayRes,
    pharmacyRes,
    revenueRes,
    consultsTodayRes,
  ] = await Promise.all([
    pool.query<Record<string, unknown>>(
      `SELECT id, appointment_date, department, doctor, patient_id, patient_name,
              patient_phone, appointment_time, appointment_end_time, patient_type,
              status, check_in_time, appointment_number, appointment_id_display,
              queue_id, created_at, updated_at
       FROM appointments
       WHERE appointment_date = $1::date
         AND COALESCE(status, '') <> 'Cancelled'
       ORDER BY appointment_time ASC NULLS LAST, created_at DESC`,
      [today],
    ),
    hasScheduleTable
      ? pool.query<Record<string, unknown>>(
          `SELECT consultant_doctor_name, appointment_from_date, appointment_to_date,
                  available_time_from, available_time_to, days_available,
                  time_slot_minutes, active_from, inactive_from
           FROM consultant_doctor_schedule
           WHERE (inactive_from IS NULL OR inactive_from > NOW())
             AND (appointment_from_date IS NULL OR appointment_from_date::date <= $1::date)
             AND (appointment_to_date IS NULL OR appointment_to_date::date >= $1::date)
           ORDER BY consultant_doctor_name ASC, available_time_from ASC NULLS LAST`,
          [today],
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    hasDoctorMaster
      ? pool.query<Record<string, unknown>>(
          `SELECT doctor_consultant_name, code, type, clinic, specialization, room_no, inactive_from
           FROM consultant_doctor_master
           WHERE inactive_from IS NULL OR inactive_from > NOW()`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    pool.query<Record<string, unknown>>(
      `SELECT id, patient_id, patient_name, department_name, ward_name,
              room_name, bed_name, allocated_at, allocated_by_name
       FROM ${BED_ALLOC}
       WHERE COALESCE(status, 'Active') = 'Active'
       ORDER BY allocated_at DESC`,
    ),
    pool.query<Record<string, unknown>>(
      `SELECT id, patient_id, patient_name, department_name, ward_name,
              room_name, bed_name, discharged_at
       FROM ${BED_ALLOC}
       WHERE status = 'Discharged'
         AND discharged_at IS NOT NULL
         AND (discharged_at AT TIME ZONE $1)::date = $2::date
       ORDER BY discharged_at DESC`,
      [tz.timezone, today],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT id, token_number, patient_name, patient_phone, payment_status,
              billing_amount, pharmacy_only, dispense_status, returned_amount, created_at
       FROM pharmacy_dispensing
       WHERE (created_at AT TIME ZONE $1)::date = $2::date
       ORDER BY created_at DESC`,
      [tz.timezone, today],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT id, invoice_number, patient_name, token_number, billing_type,
              payable_amount, payment_status, payment_method, created_at
       FROM billing_invoice
       WHERE (created_at AT TIME ZONE $1)::date = $2::date
       ORDER BY created_at DESC`,
      [tz.timezone, today],
    ),
    hasConsultTable
      ? pool.query<Record<string, unknown>>(
          `SELECT *
           FROM doctor_consultation_entry
           WHERE (created_at AT TIME ZONE $1)::date = $2::date
           ORDER BY created_at DESC`,
          [tz.timezone, today],
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
  ]);

  const appointments: DashboardAppointmentItem[] = apptsRes.rows.map((row) => ({
    id: Number(row.id),
    token: resolveDisplayToken(row),
    patientName: toStr(row.patient_name) || "—",
    patientPhone: toStr(row.patient_phone),
    patientType: toStr(row.patient_type) || "scheduled",
    department: toStr(row.department) || "—",
    doctor: toStr(row.doctor) || "—",
    time: formatTime24To12(row.appointment_time),
    endTime: formatTime24To12(row.appointment_end_time),
    status: toStr(row.status) || "Scheduled",
    checkInTime: row.check_in_time ? String(row.check_in_time) : "",
    createdAt: row.created_at ? String(row.created_at) : "",
  }));

  const walkIns = appointments.filter((a) => isWalkInType(a.patientType));
  const scheduledTodayCount = appointments.length - walkIns.length;

  // Build lookup map for doctor metadata from consultant_doctor_master
  const doctorMetaByKey = new Map<
    string,
    { code: string; department: string; roomNo: string; displayName: string }
  >();
  for (const doc of doctorMastersRes.rows) {
    const name = toStr(doc.doctor_consultant_name);
    if (!name) continue;
    doctorMetaByKey.set(normalizeDoctorKey(name), {
      code: toStr(doc.code),
      department:
        toStr(doc.clinic) || toStr(doc.specialization) || "General",
      roomNo: toStr(doc.room_no),
      displayName: name,
    });
  }

  // Count active appointments per doctor today (fallback dept if master lacks clinic)
  const apptsByDocKey = new Map<string, { count: number; dept: string }>();
  for (const appt of appointments) {
    const dKey = normalizeDoctorKey(appt.doctor);
    if (!dKey || dKey === "—") continue;
    const prev = apptsByDocKey.get(dKey) ?? { count: 0, dept: appt.department };
    apptsByDocKey.set(dKey, {
      count: prev.count + 1,
      dept: prev.dept && prev.dept !== "—" ? prev.dept : appt.department,
    });
  }

  // Filter today's schedules and group shift ranges by doctor
  const groupedDocs = new Map<
    string,
    {
      doctorName: string;
      ranges: string[];
      slotMinutes: number | null;
    }
  >();

  for (const sched of schedulesRes.rows) {
    const docName = toStr(sched.consultant_doctor_name);
    if (!docName) continue;
    const days = parseDaysList(sched.days_available);
    if (days.length > 0 && !days.includes(dayLower)) {
      continue;
    }

    const fromTime = formatTime24To12(sched.available_time_from);
    const toTime = formatTime24To12(sched.available_time_to);
    const rangeLabel =
      fromTime && toTime
        ? `${fromTime} – ${toTime}`
        : fromTime || toTime || "Full Day";
    const slotMin =
      sched.time_slot_minutes != null && Number(sched.time_slot_minutes) > 0
        ? Number(sched.time_slot_minutes)
        : null;

    const key = normalizeDoctorKey(docName);
    const entry = groupedDocs.get(key) ?? {
      doctorName: docName,
      ranges: [],
      slotMinutes: slotMin,
    };
    if (!entry.ranges.includes(rangeLabel)) {
      entry.ranges.push(rangeLabel);
    }
    if (!entry.slotMinutes && slotMin) {
      entry.slotMinutes = slotMin;
    }
    groupedDocs.set(key, entry);
  }

  const doctors: DashboardDoctorItem[] = Array.from(groupedDocs.entries())
    .map(([key, info]) => {
      const meta = doctorMetaByKey.get(key);
      const apptStats = apptsByDocKey.get(key);
      return {
        doctorName: meta?.displayName || info.doctorName,
        code: meta?.code || "",
        department: meta?.department || apptStats?.dept || "—",
        roomNo: meta?.roomNo || "—",
        timeRanges: info.ranges.join(", "),
        slotMinutes: info.slotMinutes,
        appointmentsCount: apptStats?.count ?? 0,
      };
    })
    .sort((a, b) => a.doctorName.localeCompare(b.doctorName));

  // Consultation lookup by token/id for OP stage enrichment
  const consultByToken = new Map<string, Record<string, unknown>>();
  for (const c of consultsTodayRes.rows) {
    const t = toStr(c.token_number);
    if (t && !consultByToken.has(t)) consultByToken.set(t, c);
  }

  const outpatients: DashboardOutpatientItem[] = appointments
    .filter((a) => a.patientType.toUpperCase() !== "IP")
    .map((a) => {
      const consult =
        consultByToken.get(String(a.id)) ?? consultByToken.get(a.token);
      const stage = consult
        ? toStr(consult.status) === "Completed"
          ? "Consultation Completed"
          : "In Consultation (Draft)"
        : a.status;
      return {
        id: a.id,
        token: a.token,
        patientName: a.patientName,
        patientPhone: a.patientPhone,
        department: a.department,
        doctor: a.doctor,
        visitType: isWalkInType(a.patientType) ? "Walk-In" : "Scheduled",
        stage,
        time: a.time,
      };
    });

  const inpatients: DashboardInpatientItem[] = activeInpatientsRes.rows.map(
    (row) => ({
      id: Number(row.id),
      patientId: toStr(row.patient_id) || "—",
      patientName: toStr(row.patient_name) || "—",
      department: toStr(row.department_name) || "—",
      ward: toStr(row.ward_name) || "—",
      room: toStr(row.room_name) || "—",
      bed: toStr(row.bed_name) || "—",
      allocatedAt: row.allocated_at ? String(row.allocated_at) : "",
      allocatedBy: toStr(row.allocated_by_name) || "—",
    }),
  );

  // Exited today: OP Completed appointments + IP Discharged bed allocations
  const opExited: DashboardExitItem[] = apptsRes.rows
    .filter((row) => toStr(row.status) === "Completed")
    .map((row) => ({
      key: `op-${row.id}`,
      patientName: toStr(row.patient_name) || "—",
      patientId: toStr(row.patient_id) || "—",
      exitType: "OP Completed" as const,
      department: toStr(row.department) || "—",
      detail: `Dr. ${toStr(row.doctor) || "—"}`,
      tokenOrBed: resolveDisplayToken(row),
      time: row.updated_at ? String(row.updated_at) : String(row.created_at ?? ""),
    }));

  const ipExited: DashboardExitItem[] = dischargedTodayRes.rows.map((row) => ({
    key: `ip-${row.id}`,
    patientName: toStr(row.patient_name) || "—",
    patientId: toStr(row.patient_id) || "—",
    exitType: "IP Discharged" as const,
    department: toStr(row.department_name) || "—",
    detail: [toStr(row.ward_name), toStr(row.room_name)].filter(Boolean).join(" / ") || "—",
    tokenOrBed: toStr(row.bed_name) || "—",
    time: row.discharged_at ? String(row.discharged_at) : "",
  }));

  const exited = [...opExited, ...ipExited].sort((a, b) =>
    b.time.localeCompare(a.time),
  );

  const pharmacy: DashboardPharmacyItem[] = pharmacyRes.rows.map((row) => ({
    id: Number(row.id),
    token: toStr(row.token_number) || "—",
    patientName: toStr(row.patient_name) || "—",
    patientPhone: toStr(row.patient_phone),
    source:
      toStr(row.pharmacy_only) === "Yes" || toStr(row.pharmacy_only) === "1"
        ? "Walk-In"
        : "Consultation",
    dispenseStatus: toStr(row.dispense_status) || "Dispensed",
    paymentStatus: toStr(row.payment_status) || "Pending",
    amount: toNum(row.billing_amount, 0),
    returnedAmount: toNum(row.returned_amount, 0),
    createdAt: row.created_at ? String(row.created_at) : "",
  }));

  const dispensedTokens = new Set(pharmacy.map((p) => p.token));
  const pendingPrescriptionsToday = consultsTodayRes.rows.filter(
    (c) =>
      toStr(c.sended) === "Yes" &&
      !dispensedTokens.has(toStr(c.token_number)),
  ).length;

  const revenue: DashboardRevenueItem[] = revenueRes.rows.map((row) => ({
    id: Number(row.id),
    invoiceNumber: toStr(row.invoice_number) || "—",
    patientName: toStr(row.patient_name) || "—",
    token: toStr(row.token_number) || "—",
    billingType: toStr(row.billing_type) || "General",
    paymentMethod: toStr(row.payment_method) || "—",
    paymentStatus: toStr(row.payment_status) || "Pending",
    payableAmount: toNum(row.payable_amount, 0),
    createdAt: row.created_at ? String(row.created_at) : "",
  }));

  let revenuePaidToday = 0;
  let revenuePendingToday = 0;
  for (const inv of revenue) {
    if (inv.paymentStatus === "Paid") {
      revenuePaidToday += inv.payableAmount;
    } else if (inv.paymentStatus !== "Cancelled") {
      revenuePendingToday += inv.payableAmount;
    }
  }
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  return {
    staff: {
      username: staff.username,
      role: staff.role || "Admin",
    },
    today,
    dayName,
    timezone: tz.timezone,
    counts: {
      appointmentsToday: appointments.length,
      scheduledToday: scheduledTodayCount,
      walkInsToday: walkIns.length,
      doctorsAvailableToday: doctors.length,
      outpatientsToday: outpatients.length,
      inpatientsActive: inpatients.length,
      exitedToday: exited.length,
      pharmacyToday: pharmacy.length,
      pendingPrescriptionsToday,
      revenuePaidToday: round2(revenuePaidToday),
      revenuePendingToday: round2(revenuePendingToday),
      revenueTotalToday: round2(revenuePaidToday + revenuePendingToday),
    },
    lists: {
      appointments,
      walkIns,
      doctors,
      outpatients,
      inpatients,
      exited,
      pharmacy,
      revenue,
    },
  };
}

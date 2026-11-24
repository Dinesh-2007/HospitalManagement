import { apiRequest, fetchDoctorProfile, tenantApiUrl } from "@/lib/api";
import { tableNameFromCardTitle } from "../../../lib/master-form-table";

export type RawRow = Record<string, unknown>;

export type ScheduleRow = {
  appointmentFromDate: string;
  appointmentToDate: string;
  availableTimeFrom: string;
  availableTimeTo: string;
  daysAvailable: string[];
  consultantDoctorName: string;
  timeSlotMinutes: number;
};

export type AppointmentRow = {
  id?: number;
  appointment_id_display?: string | null;
  appointment_date?: string;
  appointment_time?: string | null;
  appointment_end_time?: string | null;
  patient_id?: string | null;
  patient_name?: string | null;
  patient_phone?: string | null;
  doctor?: string | null;
  department?: string | null;
  status?: string | null;
  reason?: string | null;
  patient_gender?: string | null;
  patient_dob?: string | null;
  record_status?: string | null;
  transferred_from_doctor?: string | null;
  transferred_to_doctor?: string | null;
  updated_at?: string | null;
};

export type DoctorProfileRow = {
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  department?: string | null;
};

export type TransferDoctorRow = {
  doctor: string;
  department: string;
  availableTiming: string;
  availableSlots: Array<{ start: string; end: string }>;
  nextSlot: { start: string; end: string } | null;
};

export type DoctorMasterRow = {
  name: string;
  department: string;
};

export const DOCTOR_TABLE = tableNameFromCardTitle("Consultant / Doctor Master");
export const SCHEDULE_TABLE = tableNameFromCardTitle("Consultant / Doctor Schedule");
export const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const weekDayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function readText(row: RawRow, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value !== null && value !== undefined && String(value).trim()) {
      return String(value).trim();
    }
  }
  return "";
}

export function readDaysAvailable(row: RawRow) {
  const value = row.daysAvailable ?? row.days_available;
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

export function normalizeDateKey(value: string | null | undefined) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : text;
}

export function normalizeScheduleRow(row: RawRow): ScheduleRow {
  return {
    appointmentFromDate: readText(row, ["appointment_from_date", "appointmentFromDate"]),
    appointmentToDate: readText(row, ["appointment_to_date", "appointmentToDate"]),
    availableTimeFrom: readText(row, ["available_time_from", "availableTimeFrom"]),
    availableTimeTo: readText(row, ["available_time_to", "availableTimeTo"]),
    daysAvailable: readDaysAvailable(row),
    consultantDoctorName: readText(row, ["consultant_doctor_name", "consultantDoctorName"]),
    timeSlotMinutes: Number(readText(row, ["time_slot_minutes", "timeSlotMinutes"])) || 10,
  };
}

export function normalizeAppointmentRow(row: RawRow): AppointmentRow {
  return {
    id: row.id ? Number(row.id) : undefined,
    appointment_id_display: readText(row, ["appointment_id_display", "appointmentIdDisplay"]) || null,
    appointment_date: normalizeDateKey(readText(row, ["appointment_date", "appointmentDate"])),
    appointment_time: readText(row, ["appointment_time", "appointmentTime"]) || null,
    appointment_end_time: readText(row, ["appointment_end_time", "appointmentEndTime"]) || null,
    patient_id: readText(row, ["patient_id", "patientId"]) || null,
    patient_name: readText(row, ["patient_name", "patientName"]) || null,
    patient_phone: readText(row, ["patient_phone", "patientPhone"]) || null,
    doctor: readText(row, ["doctor"]) || null,
    department: readText(row, ["department"]) || null,
    status: readText(row, ["status"]) || null,
    reason: readText(row, ["reason"]) || null,
    patient_gender: readText(row, ["patient_gender", "gender"]) || null,
    patient_dob: readText(row, ["patient_dob", "dob"]) || null,
    record_status: readText(row, ["record_status", "recordStatus"]) || null,
    transferred_from_doctor: readText(row, ["transferred_from_doctor", "transferredFromDoctor"]) || null,
    transferred_to_doctor: readText(row, ["transferred_to_doctor", "transferredToDoctor"]) || null,
    updated_at: readText(row, ["updated_at", "updatedAt"]) || null,
  };
}

export function normalizeDoctorProfileRow(row: RawRow | null): DoctorProfileRow | null {
  if (!row) return null;
  return {
    username: readText(row, ["username"]) || null,
    first_name: readText(row, ["first_name", "firstName"]) || null,
    last_name: readText(row, ["last_name", "lastName"]) || null,
    department: readText(row, ["department"]) || null,
  };
}

export function normalizeMatchKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function buildWeek(date: Date) {
  const start = new Date(date);
  start.setDate(date.getDate() - date.getDay());
  start.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(start);
    current.setDate(start.getDate() + index);
    return current;
  });
}

export function toKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

export function formatWeekRange(start: Date, end: Date) {
  return `${new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" }).format(start)} - ${new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(end)}`;
}

export function formatDisplayDate(value: string) {
  const normalized = normalizeDateKey(value);
  if (!normalized) return value;
  const [year, month, day] = normalized.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatDisplayTime(value: string) {
  const [hoursText, minutesText = "00"] = value.split(":");
  const date = new Date();
  date.setHours(Number(hoursText), Number(minutesText), 0, 0);
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(/\s/g, "");
}

export function formatTimeRange(start: string, end?: string | null) {
  const endText = end ? formatDisplayTime(end) : "";
  return endText ? `${formatDisplayTime(start)} - ${endText}` : formatDisplayTime(start);
}

export function calculateAge(value?: string | null) {
  const normalized = normalizeDateKey(value);
  const date = normalized ? parseKey(normalized) : null;
  if (!date) return "-";
  const today = new Date();
  let age = today.getFullYear() - date.getFullYear();
  const monthDiff = today.getMonth() - date.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < date.getDate())) {
    age -= 1;
  }
  return age >= 0 ? String(age) : "-";
}

export function formatDisplayDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export async function loadRows(hname: string, url: string) {
  const data = await apiRequest<{ rows?: RawRow[] }>(
    tenantApiUrl(hname, url),
    { cache: "no-store" },
  );
  return data.rows ?? [];
}

export async function loadDoctorProfile(hname: string, username: string) {
  const data = await fetchDoctorProfile<RawRow>(hname, { username });
  return normalizeDoctorProfileRow(data.row ?? null);
}

export function sameDay(left: Date | null, right: Date) {
  return left ? toKey(left) === toKey(right) : false;
}

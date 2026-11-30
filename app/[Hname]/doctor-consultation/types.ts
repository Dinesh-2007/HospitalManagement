import { fetchDoctorProfile } from "@/lib/api";

export type QueueTab = "Upcoming" | "Draft" | "Completed";
export type DetailTab = "Patient Details" | "Vitals" | "Consultation Form" | "History";
export type PatientType = "OP" | "IP";

export const DETAIL_TABS: DetailTab[] = [
  "Patient Details",
  "Vitals",
  "Consultation Form",
  "History",
];

export type VitalsRow = Record<string, unknown> & {
  vitals_id?: number | null;
  vitals_status?: string | null;
  registration_patient_name?: string | null;
  appointment_patient_name?: string | null;
  patient_name?: string | null;
  appointment_time?: string | null;
};

export type ConsultationRow = Record<string, unknown> & {
  id: number;
  status?: string;
  tokenNumber?: string;
  token_number?: string;
  patientDetails?: string;
  patient_details?: string;
  diagnosisName?: string;
  diagnosis_name?: string;
  symptoms?: string;
  remarks?: string;
  followUpDays?: string;
  follow_up_days?: string;
  nextVisitDate?: string;
  next_visit_date?: string;
  consultationAmount?: string;
  consultation_amount?: string;
  consultationType?: string;
  consultation_type?: string;
  feeMasterId?: string | number;
  fee_master_id?: string | number;
  prescriptionData?: string;
  prescription_data?: string;
  patientType?: string;
  patient_type?: string;
};

export type AppointmentHistoryRow = Record<string, unknown> & {
  id?: number;
  appointment_date?: string;
  appointment_time?: string | null;
  appointment_end_time?: string | null;
  doctor?: string | null;
  department?: string | null;
  status?: string | null;
};

export interface IcdEntity {
  id: string;
  theCode?: string;
  title: string;
}

export const DEFAULT_FORM_VALUES = {
  tokenNumber: "",
  patientDetails: "",
  allergies: "No",
  allergiesDetail: "[]",
  presentIllness: "",
  patientPastHistory: "",
  provisionalDiagnosis: "",
  symptoms: "[]",
  diagnosisName: "",
  labInvestigations: "",
  screeningImaging: "[]",
  treatment: "",
  treatmentDoctors: "[]",
  remarks: "",
  instructions: "",
  nextVisitDate: "",
  followUpDays: "",
  patientOutcome: "",
  patientOutcomeNotes: "",
  disposition: "",
  referralDetails: "",
  referralDateTime: "",
  dutyDoctorName: "",
  medicalOfficer: "",
  attenderSignature: "",
  recordsHandledOverBy: "",
  consultationAmount: "",
  consultationType: "General Consultation",
  feeMasterId: "",
  prescriptionData: "",
  prescriptionNotes: "",
  sended: "",
  carePlans: "[]",
};

export function normalizeDoctorProfileRow(row: Record<string, unknown> | null) {
  if (!row) return null;
  return {
    first_name: String(row.first_name || row.firstName || ""),
    last_name: String(row.last_name || row.lastName || ""),
  };
}

export async function loadDoctorProfile(hname: string, username: string) {
  const { row } = await fetchDoctorProfile<Record<string, unknown>>(hname, {
    username,
  });
  return normalizeDoctorProfileRow(row ?? null);
}

export function calculateAge(dob: string) {
  if (!dob) return null;
  const birth = new Date(dob);
  if (isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return isFinite(age) && age >= 0 ? age : null;
}

export function text(row: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value !== null && value !== undefined && String(value).trim()) {
      return String(value).trim();
    }
  }
  return "";
}

export function isVitalsCompleted(row: VitalsRow) {
  return Boolean(row.vitals_id || row.vitals_status);
}

export function patientName(row: Record<string, unknown>) {
  return text(row, [
    "registration_patient_name",
    "appointment_patient_name",
    "patient_name",
    "patient_details",
    "patientDetails",
  ]);
}

export function display(value: string) {
  return value || "-";
}

export function formatDisplayDate(value: string) {
  const dateText = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return value;
  const [year, month, day] = dateText.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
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

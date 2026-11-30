"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useGeoLocationsByName } from "@/lib/hooks/use-geo-locations";
import { validateDateOfBirth } from "../../../lib/date-validation";
import { formatDateTime } from "../../../lib/date-format";
import { useHospitalTimezone } from "../../../components/context/HospitalTimezoneContext";
import { useHospitalCurrency } from "../../../components/context/HospitalCurrencyContext";
import { PhoneInputField } from "../../../components/ui/phone-input";
import { LiveHospitalClock } from "../../../components/ui/live-hospital-clock";
import { isValidPhoneNumber, parsePhoneNumber } from "libphonenumber-js";
import {
  fetchFormRowsBatch,
  fetchVitals,
  patientSignIn,
  patientSignUp,
  performCheckIn,
  resolveConsultationFeeApi,
} from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";

const CHECKIN_TOPICS = ["appointments", "vitals"] as const;

function isValidTenDigitPhone(phone: string): boolean {
  if (!phone) return false;
  try {
    const parsed = parsePhoneNumber(phone);
    if (parsed?.nationalNumber) {
      return parsed.nationalNumber.length === 10 && isValidPhoneNumber(phone);
    }
  } catch {
    // fallback
  }
  return false;
}

type VitalsRow = Record<string, unknown> & { appointment_end_time?: string | null, appointment_check_in_time?: string | null };

function text(row: VitalsRow, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value !== null && value !== undefined && String(value).trim()) return String(value).trim();
  }
  return "";
}

function formatDisplayTime(value: string) {
  const [hoursText, minutesText = "00"] = value.split(":");
  const date = new Date();
  date.setHours(Number(hoursText), Number(minutesText), 0, 0);
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit" }).format(date).replace(/\s/g, "");
}

function formatTimeRange(start: string, end?: string | null) {
  const endText = end ? formatDisplayTime(end) : "";
  return endText ? `${formatDisplayTime(start)} - ${endText}` : formatDisplayTime(start);
}

export default function CheckInPage() {
  const params = useParams();
  const router = useRouter();
  const hname = params?.Hname as string;
  const { todayDate, timezone } = useHospitalTimezone();
  const { formatCurrency } = useHospitalCurrency();
  const [date, setDate] = useState(() => todayDate);
  const [searchQuery, setSearchQuery] = useState("");
  const [rows, setRows] = useState<VitalsRow[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [doctorsList, setDoctorsList] = useState<{ name: string, department: string, isAvailableToday?: boolean }[]>([]);
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [checkingIn, setCheckingIn] = useState<string | number | null>(null);
  const [checkInResult, setCheckInResult] = useState<{ patientId: string; appointmentNumber: string; queueId: string; patientName: string; wantsQrCode?: boolean } | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  // Walk-in modal state variables
  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [walkInStep, setWalkInStep] = useState<"phone" | "register" | "consultation">("phone");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [showWalkInOtp, setShowWalkInOtp] = useState(false);
  const [walkInEnteredOtp, setWalkInEnteredOtp] = useState("");
  const [duplicateWarningAppointment, setDuplicateWarningAppointment] = useState<VitalsRow | null>(null);
  const [pendingWalkInStep, setPendingWalkInStep] = useState<"consultation" | "register" | null>(null);
  type WalkInRegFormState = {
    patientName: string;
    dob: string;
    gender: string;
    address: string;
    country: string;
    state: string;
    city: string;
    zipCode: string;
    email: string;
    phoneOffice: string;
    phoneResi: string;
    mobile: string;
    hnNumber: string;
    profession: string;
    patientType?: string;
    patientId?: string;
    internalId?: string;
  };
  const [walkInRegForm, setWalkInRegForm] = useState<WalkInRegFormState>({
    patientName: "",
    dob: "",
    gender: "",
    address: "",
    country: "",
    state: "",
    city: "",
    zipCode: "",
    email: "",
    phoneOffice: "",
    phoneResi: "",
    mobile: "",
    hnNumber: "",
    profession: "",
    patientType: "Walk in",
  });
  const [walkInDept, setWalkInDept] = useState("");
  const [walkInDoctor, setWalkInDoctor] = useState("");
  const [walkInConsultationType, setWalkInConsultationType] = useState("General Consultation");
  const [walkInResolvedFee, setWalkInResolvedFee] = useState<number | null>(null);
  const [walkInError, setWalkInError] = useState("");
  const [walkInSubmitting, setWalkInSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (!hname || !walkInDoctor || !showWalkInModal) {
        setWalkInResolvedFee(null);
        return;
      }
      resolveConsultationFeeApi(hname, {
        doctorName: walkInDoctor,
        consultationType: walkInConsultationType,
        date,
      })
        .then((res) => {
          if (!cancelled) {
            setWalkInResolvedFee(res.found ? res.consultationFee : null);
          }
        })
        .catch(() => {
          if (!cancelled) setWalkInResolvedFee(null);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [hname, walkInDoctor, walkInConsultationType, date, showWalkInModal]);

  // Attendant state for scheduled check-in
  const [attendantCheckInRow, setAttendantCheckInRow] = useState<VitalsRow | null>(null);
  const [hasAttendant, setHasAttendant] = useState<"yes" | "no" | "">("");
  const [attendantName, setAttendantName] = useState("");
  const [attendantPhone, setAttendantPhone] = useState("");
  const [attendantGender, setAttendantGender] = useState("");
  const [attendantRelation, setAttendantRelation] = useState("");
  const [wantsQrCode, setWantsQrCode] = useState<"yes" | "no" | "">("");

  // Attendant state for walk-in check-in
  const [walkInHasAttendant, setWalkInHasAttendant] = useState<"yes" | "no" | "">("");
  const [walkInAttendantName, setWalkInAttendantName] = useState("");
  const [walkInAttendantPhone, setWalkInAttendantPhone] = useState("");
  const [walkInAttendantGender, setWalkInAttendantGender] = useState("");
  const [walkInAttendantRelation, setWalkInAttendantRelation] = useState("");
  const [walkInWantsQrCode, setWalkInWantsQrCode] = useState<"yes" | "no" | "">("");
  const [relationshipOptions, setRelationshipOptions] = useState<string[]>([]);

  const { countries, states, cities } = useGeoLocationsByName({
    countryName: walkInRegForm.country,
    stateName: walkInRegForm.state,
    enabled: showWalkInModal,
  });

  const handleWalkInCountryChange = (countryName: string) => {
    setWalkInRegForm((prev) => ({ ...prev, country: countryName, state: "", city: "" }));
  };

  const handleWalkInStateChange = (stateName: string) => {
    setWalkInRegForm((prev) => ({ ...prev, state: stateName, city: "" }));
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalkInError("");
    if (!isValidTenDigitPhone(walkInPhone)) {
      setWalkInError("Please enter a valid 10-digit mobile number with country code.");
      return;
    }
    setWalkInSubmitting(true);
    try {
      const data = await patientSignIn<Record<string, unknown>>(hname, {
        phone: walkInPhone,
      });

      const cleanPhone = walkInPhone.replace(/\D/g, "");
      const existingAppt = rows.find((r) => {
        const rStatus = text(r, ["appointment_status", "status", "vitals_status"]).toLowerCase();
        if (rStatus === "cancelled") return false;
        const rPhone = text(r, ["patient_phone", "mobile"]).replace(/\D/g, "");
        const rPid = text(r, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
        if (cleanPhone && rPhone && (cleanPhone.endsWith(rPhone) || rPhone.endsWith(cleanPhone))) return true;
        if (data.row?.patient_id && rPid && rPid === String(data.row.patient_id)) return true;
        if (data.row?.id && rPid && rPid === String(data.row.id)) return true;
        return false;
      });

      if (data.exists && data.row) {
        // Patient exists!
        setWalkInRegForm({
          patientName: String(data.row.patient_name || data.row.patientName || ""),
          dob: data.row.dob ? String(data.row.dob).slice(0, 10) : "",
          gender: String(data.row.gender || ""),
          address: String(data.row.address || ""),
          country: String(data.row.country || ""),
          state: String(data.row.state || ""),
          city: String(data.row.city || ""),
          zipCode: String(data.row.zip_code || data.row.zipCode || ""),
          email: String(data.row.email || ""),
          phoneOffice: String(data.row.phone_office || data.row.phoneOffice || ""),
          phoneResi: String(data.row.phone_resi || data.row.phoneResi || ""),
          mobile: String(data.row.mobile || walkInPhone),
          hnNumber: String(data.row.hn_number || data.row.hnNumber || ""),
          profession: String(data.row.profession || ""),
          patientId: String(data.row.patient_id || ""),
          internalId: String(data.row.id || ""),
        });
        if (existingAppt) {
          setDuplicateWarningAppointment(existingAppt);
          setPendingWalkInStep("consultation");
          return;
        }
        setWalkInStep("consultation");
      } else {
        // Patient does not exist, go to registration step
        setWalkInRegForm({
          patientName: "",
          dob: "",
          gender: "",
          address: "",
          country: "",
          state: "",
          city: "",
          zipCode: "",
          email: "",
          phoneOffice: "",
          phoneResi: "",
          mobile: walkInPhone,
          hnNumber: "",
          profession: "",
          patientType: "Walk in",
        });
        if (existingAppt) {
          setDuplicateWarningAppointment(existingAppt);
          setPendingWalkInStep("register");
          return;
        }
        setWalkInStep("register");
      }
    } catch (err: unknown) {
      setWalkInError(err instanceof Error ? err.message : "Failed to verify phone number.");
    } finally {
      setWalkInSubmitting(false);
    }
  };

  const handleRegisterNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!walkInRegForm.patientName) {
      setWalkInError("Patient Name is required.");
      return;
    }
    const dobError = validateDateOfBirth(walkInRegForm.dob);
    if (dobError) {
      setWalkInError(`Invalid Date of Birth: ${dobError}`);
      return;
    }
    setWalkInStep("consultation");
  };

  const handleWalkInCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalkInError("");
    if (!walkInDept || !walkInDoctor) {
      setWalkInError("Please select both department and doctor.");
      return;
    }
    if (walkInHasAttendant === "yes" && (!walkInAttendantName || !walkInAttendantPhone || !walkInAttendantGender || !walkInAttendantRelation)) {
      setWalkInError("Please fill in all attendant details.");
      return;
    }
    setWalkInSubmitting(true);
    try {
      let patientId = walkInRegForm.patientId;
      const internalId = walkInRegForm.internalId;

      // If we are registering a new patient first (only if they don't exist in DB yet)
      if (walkInStep === "register" || (!patientId && !internalId)) {
        const regData = await patientSignUp<Record<string, unknown>>(hname, {
          phone: walkInRegForm.mobile,
          patient: walkInRegForm,
        });
        patientId = String(regData.row?.patient_id || regData.patientId || "");
      }

      // Now perform walk-in check-in
      const checkInData = await performCheckIn<{
        patientId?: string;
        appointmentNumber?: string;
        queueId?: string;
      }>(hname, {
        patientName: walkInRegForm.patientName,
        patientPhone: walkInRegForm.mobile,
        department: walkInDept,
        doctor: walkInDoctor,
        consultationType: walkInConsultationType,
        isWalkIn: true,
        patientId: patientId || internalId,
        appointmentDate: date,
        appointmentTime: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date()),
        hasAttendant: walkInHasAttendant === "yes",
        attendantName: walkInAttendantName,
        attendantPhone: walkInAttendantPhone,
        attendantGender: walkInAttendantGender,
        attendantRelation: walkInAttendantRelation,
      });

      setCheckInResult({
        patientId: String(checkInData.patientId || patientId || ""),
        appointmentNumber: checkInData.appointmentNumber ?? "",
        queueId: checkInData.queueId ?? "",
        patientName: walkInRegForm.patientName,
        wantsQrCode: false,
      });

      setShowWalkInModal(false);
      // Reset state
      setWalkInPhone("");
      setShowWalkInOtp(false);
      setWalkInDept("");
      setWalkInDoctor("");
      setWalkInStep("phone");
      setWalkInHasAttendant("");
      setWalkInAttendantName("");
      setWalkInAttendantPhone("");
      setWalkInAttendantGender("");
      setWalkInAttendantRelation("");
      setWalkInWantsQrCode("");

      await loadPatients();
    } catch (err: unknown) {
      setWalkInError(err instanceof Error ? err.message : "Failed to verify phone number.");
    } finally {
      setWalkInSubmitting(false);
    }
  };

  const dateLabel = useMemo(() => {
    if (!date) return "Select date";
    const [year, month, day] = date.split("-");
    return `${day}-${month}-${year}`;
  }, [date]);

  const loadPatients = useCallback(
    async (silent = false) => {
      if (!hname) return;
      if (!silent) setLoading(true);
      try {
        const fetchedRows = await fetchVitals<VitalsRow>(hname, { date, doctor: "all" });
        setRows(fetchedRows);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [date, hname],
  );

  useEffect(() => {
    void loadPatients().catch((err) => setError(err instanceof Error ? err.message : "Failed to load patients."));
  }, [loadPatients]);

  useLiveRefresh(hname, CHECKIN_TOPICS, () => loadPatients(true), {
    paused: showWalkInModal || Boolean(duplicateWarningAppointment),
  });

  useEffect(() => {
    async function loadOptions() {
      if (!hname) return;
      try {
        const tables = await fetchFormRowsBatch<Record<string, unknown>>(hname, [
          "department_master",
          "consultant_doctor_master",
          "consultant_doctor_schedule",
          "relationship",
        ]);
        const depRows = tables.department_master ?? [];
        const docRows = tables.consultant_doctor_master ?? [];
        const schedRows = tables.consultant_doctor_schedule ?? [];
        const relRows = tables.relationship ?? [];

        const deps = depRows.map((r) => String(r.department_type || r.departmentType || r.department_name || r.name || r.code || "")).filter(Boolean);
        setDepartments(Array.from(new Set(deps)));

        const rels = relRows.map((r) => String(r.name || r.relationship_name || r.code || "").trim()).filter(Boolean);
        setRelationshipOptions(rels);

        const todayStr = todayDate;
        const dayName = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: timezone }).format(new Date());

        const readDays = (value: unknown) => {
          if (Array.isArray(value)) return value.map(String).filter(Boolean);
          if (typeof value === "string" && value.trim()) {
            try {
              const parsed = JSON.parse(value);
              if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
            } catch {
              return value.replace(/[\[\]"]/g, "").split(",").map((item: string) => item.trim()).filter(Boolean);
            }
          }
          return [];
        };

        const schedules = schedRows.map((r) => ({
          doctorName: String(r.consultant_doctor_name || r.consultantDoctorName || ""),
          fromDate: String(r.appointment_from_date || r.appointmentFromDate || "").split("T")[0],
          toDate: String(r.appointment_to_date || r.appointmentToDate || "").split("T")[0],
          days: readDays(r.days_available ?? r.daysAvailable)
        }));

        const isDoctorAvailable = (docName: string) => {
          const docSchedules = schedules.filter((s) => s.doctorName.trim().toLowerCase() === docName.trim().toLowerCase());
          if (docSchedules.length === 0) return false;

          return docSchedules.some((s) => {
            if (s.fromDate && s.fromDate !== "undefined" && todayStr < s.fromDate) return false;
            if (s.toDate && s.toDate !== "undefined" && todayStr > s.toDate) return false;
            if (s.days.length > 0 && !s.days.includes(dayName)) return false;
            return true;
          });
        };

        const docs = docRows.map((r) => {
          const name = String(r.doctor_consultant_name || r.doctorConsultantName || r.consultant_doctor_name || r.name || "");
          return {
            name,
            department: String(r.clinic || r.department || r.department_type || r.departmentType || ""),
            isAvailableToday: isDoctorAvailable(name)
          };
        }).filter((r) => r.name);

        setDoctorsList(docs);
      } catch (err) {
        console.error(err);
      }
    }
    void loadOptions();
  }, [hname]);

  const knownPatientIdsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      const pid = text(r, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
      const validPid = pid && (isNaN(Number(pid)) || !!r.registration_patient_id || pid.startsWith("PID-")) ? pid : "";
      if (validPid) {
        const pName = text(r, ["registration_patient_name", "appointment_patient_name", "patient_name"]).trim().toLowerCase();
        const pPhone = text(r, ["patient_phone", "mobile"]).replace(/\D/g, "");
        if (pName && !map.has(`name:${pName}`)) map.set(`name:${pName}`, validPid);
        if (pPhone && pPhone.length >= 10) {
          const last10 = pPhone.slice(-10);
          if (!map.has(`phone:${last10}`)) map.set(`phone:${last10}`, validPid);
        }
      }
    }
    return map;
  }, [rows]);

  const filteredRows = useMemo(() => {
    // Show all records (both scheduled and walk-in)
    let result = rows;

    if (selectedDepartment) {
      result = result.filter((row) => text(row, ["department"]) === selectedDepartment);
    }
    if (selectedDoctor) {
      result = result.filter((row) => text(row, ["doctor"]) === selectedDoctor);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter((row) => {
        const pName = text(row, ["registration_patient_name", "appointment_patient_name", "patient_name"]).toLowerCase();
        const dName = text(row, ["doctor"]).toLowerCase();
        const pId = text(row, ["registration_patient_id", "appointment_patient_id", "patient_id"]).toLowerCase();
        return pName.includes(q) || dName.includes(q) || pId.includes(q);
      });
    }
    result = [...result].sort((a, b) => {
      const aChecked = !!a.appointment_check_in_time;
      const bChecked = !!b.appointment_check_in_time;

      if (aChecked !== bChecked) {
        return aChecked ? 1 : -1;
      }

      const timeA = text(a, ["appointment_time"]);
      const timeB = text(b, ["appointment_time"]);
      if (!timeA && !timeB) return 0;
      if (!timeA) return 1;
      if (!timeB) return -1;
      return timeA.localeCompare(timeB);
    });
    return result;
  }, [rows, searchQuery, selectedDepartment, selectedDoctor]);

  const handleCheckIn = async (row: VitalsRow, attendantDetails?: { hasAttendant: boolean; attendantName: string; attendantPhone: string; attendantGender: string; attendantRelation: string }) => {
    const patientName = text(row, ["registration_patient_name", "appointment_patient_name", "patient_name"]);
    const doctor = text(row, ["doctor"]);
    const department = text(row, ["department"]);
    const patientPhone = text(row, ["patient_phone", "mobile"]);
    const id = row.appointment_id as string | number;

    setCheckingIn(id);
    setError("");
    setCheckInResult(null);

    try {
      const data = await performCheckIn<{
        patientId?: string;
        appointmentNumber?: string;
        queueId?: string;
        patientName?: string;
      }>(hname, {
        patientName,
        patientPhone,
        department,
        doctor,
        appointmentId: id,
        appointmentDate: text(row, ["appointment_date"]) || date,
        hasAttendant: attendantDetails?.hasAttendant,
        attendantName: attendantDetails?.attendantName,
        attendantPhone: attendantDetails?.attendantPhone,
        attendantGender: attendantDetails?.attendantGender,
        attendantRelation: attendantDetails?.attendantRelation,
      });

      if (data.patientId) {
        setCheckInResult({
          patientId: data.patientId,
          appointmentNumber: data.appointmentNumber ?? "",
          queueId: data.queueId ?? "",
          patientName: data.patientName ?? patientName,
          wantsQrCode: wantsQrCode === "yes",
        });
      }

      setAttendantCheckInRow(null);
      await loadPatients();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setCheckingIn(null);
    }
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
      <div className="flex flex-col gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-800 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-medium text-gray-800 dark:text-white/90">Check-in Portal</h3>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">View scheduled patients and mark their check-in status.</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden flex-col items-end sm:flex bg-gray-50 px-4 py-1.5 rounded-lg border border-gray-200 shadow-theme-xs">
            <span className="text-sm font-semibold text-gray-800">{dateLabel}</span>
            <LiveHospitalClock timezone={timezone} />
          </div>
          <button
            onClick={() => {
              setWalkInError("");
              setWalkInPhone("");
              setShowWalkInOtp(false);
              setWalkInDept("");
              setWalkInDoctor("");
              setWalkInStep("phone");
              setShowWalkInModal(true);
            }}
            className="h-11 rounded-lg bg-brand-500 px-6 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25"
          >
            Add Walk-in
          </button>
        </div>
      </div>
      <div className="p-4 sm:p-6">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {/* Removed Walked-in and Back buttons from here */}
            </div>
            <div className="flex flex-1 items-center gap-3 justify-end">
              <input
                type="text"
                placeholder="Search patient..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-11 w-full max-w-xs rounded-lg border border-gray-300 px-4 text-sm focus:border-brand-500 focus:ring-brand-500"
              />
              <select
                value={selectedDepartment}
                onChange={(e) => { setSelectedDepartment(e.target.value); setSelectedDoctor(""); }}
                className="h-11 w-full max-w-[200px] rounded-lg border border-gray-300 bg-white px-4 text-sm"
              >
                <option value="">All Departments</option>
                {departments.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              <select
                value={selectedDoctor}
                onChange={(e) => setSelectedDoctor(e.target.value)}
                className="h-11 w-full max-w-[200px] rounded-lg border border-gray-300 bg-white px-4 text-sm"
              >
                <option value="">All Doctors</option>
                {doctorsList
                  .filter(d => !selectedDepartment || d.department === selectedDepartment)
                  .map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>
            </div>
          </div>

          {error ? <div className="rounded-lg border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700">{error}</div> : null}

          {checkInResult ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700">
              <div className="space-y-1">
                <span className="font-semibold block">Check-in successful for {checkInResult.patientName || checkInResult.patientId}</span>
                {checkInResult.queueId && (
                  <span className="block text-lg font-bold text-success-800">Queue No: <span className="font-mono">{checkInResult.queueId}</span></span>
                )}
                {checkInResult.patientId && (
                  <span className="block text-xs text-success-600">Patient ID: <span className="font-mono">{checkInResult.patientId}</span></span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setCheckInResult(null)} className="shrink-0 text-success-600 hover:text-success-800">✕</button>
              </div>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left">Patient</th>
                  <th className="px-4 py-3 text-left">Patient ID</th>
                  <th className="px-4 py-3 text-left">Ref. No.</th>
                  <th className="px-4 py-3 text-left">Queue ID</th>
                  <th className="px-4 py-3 text-left">Doctor</th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Time</th>
                  <th className="px-4 py-3 text-left">Slot</th>
                  <th className="px-4 py-3 text-left">Attendant</th>
                  <th className="px-4 py-3 text-left">Status (Completed)</th>
                  <th className="px-4 py-3 text-center">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td className="px-4 py-6 text-gray-500 text-center" colSpan={12}>Loading...</td></tr>
                ) : filteredRows.length === 0 ? (
                  <tr><td className="px-4 py-6 text-gray-500 text-center" colSpan={12}>No scheduled patients found.</td></tr>
                ) : filteredRows.map((row) => {
                  const name = text(row, ["registration_patient_name", "appointment_patient_name", "patient_name"]);
                  const isCheckedIn = !!row.appointment_check_in_time;
                  const rowId = row.appointment_id as string | number;
                  const isRowCheckingIn = checkingIn === rowId;
                  const rawPid = text(row, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
                  let displayPatientId = rawPid && (isNaN(Number(rawPid)) || !!row.registration_patient_id || rawPid.startsWith("PID-")) ? rawPid : "";

                  if (!displayPatientId) {
                    const phoneDigits = text(row, ["patient_phone", "mobile"]).replace(/\D/g, "");
                    const pName = name.trim().toLowerCase();
                    if (phoneDigits && phoneDigits.length >= 10 && knownPatientIdsMap.has(`phone:${phoneDigits.slice(-10)}`)) {
                      displayPatientId = knownPatientIdsMap.get(`phone:${phoneDigits.slice(-10)}`) || "";
                    } else if (pName && knownPatientIdsMap.has(`name:${pName}`)) {
                      displayPatientId = knownPatientIdsMap.get(`name:${pName}`) || "";
                    }
                  }
                  const pType = text(row, ["patient_type"]) || "scheduled";
                  const apptDate = text(row, ["appointment_date"]);
                  const dateCompact = apptDate ? apptDate.slice(0, 10).replace(/-/g, "") : "";
                  const appointmentIdDisplay = pType === "walk-in"
                    ? (text(row, ["appointment_id_display"]) || (row.appointment_number ? (dateCompact ? `WK-${dateCompact}-${String(row.appointment_number).padStart(4, "0")}` : `WK-${String(row.appointment_number).padStart(4, "0")}`) : "-"))
                    : (text(row, ["appointment_id_display"]) || (row.appointment_number ? (dateCompact ? `APT-${dateCompact}-${String(row.appointment_number).padStart(4, "0")}` : `APT-${String(row.appointment_number).padStart(4, "0")}`) : "-"));
                  const queueIdDisplay = text(row, ["queue_id"]) || "-";
                  const visits = Number(row.number_of_visits || 0);

                  return (
                    <tr key={String(row.appointment_id ?? row.registration_id ?? name)}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-gray-800">{name}</span>
                          <span className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border ${visits > 1 ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"}`}>
                            {visits > 1 ? "Old" : "New"}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {displayPatientId ? (
                          <span className="font-mono text-xs text-brand-700 bg-brand-50 rounded px-2 py-0.5">{displayPatientId}</span>
                        ) : (
                          <span className="text-xs text-gray-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs text-gray-600">{appointmentIdDisplay}</span>
                      </td>
                      <td className="px-4 py-3">
                        <>
                          {isCheckedIn
                            ? <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-50 rounded px-2 py-0.5">{queueIdDisplay}</span>
                            : <span className="text-xs text-gray-400">—</span>}
                        </>
                      </td>
                      <td className="px-4 py-3 text-gray-600 font-medium">{text(row, ["doctor"])}</td>
                      <td className="px-4 py-3 text-gray-600 capitalize">
                        {text(row, ["patient_type"]) || "scheduled"}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{text(row, ["appointment_date"])}</td>
                      <td className="px-4 py-3 text-gray-600">
                        {text(row, ["appointment_time"])
                          ? formatTimeRange(text(row, ["appointment_time"]), text(row, ["appointment_end_time"]) || null)
                          : "-"}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{text(row, ["time_slot_minutes"]) ? `${text(row, ["time_slot_minutes"])} min` : "-"}</td>
                      <td className="px-4 py-3 text-gray-600 font-medium">{isCheckedIn ? (row.has_attendant ? "Yes" : "No") : "-"}</td>
                      <td className="px-4 py-3">
                        {isCheckedIn ? (
                          getStageBadge(getCompletedStep(row))
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setAttendantCheckInRow(row);
                              setHasAttendant("");
                              setAttendantName("");
                              setAttendantPhone("");
                              setAttendantGender("");
                              setAttendantRelation("");
                              setWantsQrCode("");
                            }}
                            disabled={isRowCheckingIn}
                            className="rounded-full border border-brand-300 bg-brand-50 px-4 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-100 transition disabled:opacity-50"
                          >
                            {isRowCheckingIn ? "Checking..." : "Check-in"}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {isCheckedIn && (
                          <button
                            type="button"
                            title="Print Ticket"
                            onClick={() => {
                              const pId = text(row, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
                              const apptNum = text(row, ["appointment_number"]);
                              const qId = text(row, ["queue_id"]);
                              setCheckInResult({
                                patientId: pId || "",
                                appointmentNumber: apptNum || "",
                                queueId: qId || "",
                                patientName: name,
                                wantsQrCode: true,
                              });
                              setTimeout(() => window.print(), 100);
                            }}
                            className="p-1.5 inline-flex text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded transition"
                          >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {/* Attendant Check-in Modal */}
      {attendantCheckInRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
            <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90 mb-4">Attendant Information</h3>
            <div className="mb-4 text-sm text-gray-600">
              Is an attendant accompanying the patient?
              <div className="flex items-center gap-4 mt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="hasAttendant" value="yes" checked={hasAttendant === "yes"} onChange={(e) => setHasAttendant(e.target.value as "yes" | "no" | "")} className="text-brand-600 focus:ring-brand-500 h-4 w-4" /> Yes
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="hasAttendant" value="no" checked={hasAttendant === "no"} onChange={(e) => setHasAttendant(e.target.value as "yes" | "no" | "")} className="text-brand-600 focus:ring-brand-500 h-4 w-4" /> No
                </label>
              </div>
            </div>

            {hasAttendant === "yes" && (
              <div className="space-y-4 mb-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Attendant Name <span className="text-red-500">*</span></label>
                  <input type="text" value={attendantName} onChange={(e) => setAttendantName(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm" />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Phone Number <span className="text-red-500">*</span></label>
                  <PhoneInputField value={attendantPhone} onChange={setAttendantPhone} required />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Gender <span className="text-red-500">*</span></label>
                  <select value={attendantGender} onChange={(e) => setAttendantGender(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm">
                    <option value="">Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Relation <span className="text-red-500">*</span></label>
                  <select value={attendantRelation} onChange={(e) => setAttendantRelation(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm">
                    <option value="">Select</option>
                    {(relationshipOptions.length > 0 ? relationshipOptions : ["Father", "Mother", "Spouse", "Child", "Sibling", "Guardian", "Friend", "Other"]).map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex gap-3 justify-end pt-4 border-t border-gray-100 dark:border-gray-800">
              <button type="button" onClick={() => setAttendantCheckInRow(null)} className="rounded-lg border border-gray-300 px-6 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (hasAttendant === "") {
                    setError("Please select whether there is an attendant.");
                    return;
                  }
                  if (hasAttendant === "yes" && (!attendantName || !attendantPhone || !attendantGender || !attendantRelation)) {
                    setError("Please fill in all attendant details.");
                    return;
                  }
                  handleCheckIn(attendantCheckInRow, {
                    hasAttendant: hasAttendant === "yes",
                    attendantName,
                    attendantPhone,
                    attendantGender,
                    attendantRelation
                  });
                }}
                disabled={hasAttendant === "" || checkingIn === attendantCheckInRow.appointment_id}
                className="rounded-lg bg-brand-500 px-6 py-2.5 text-sm font-medium text-white hover:bg-brand-600 transition disabled:opacity-50"
              >
                {checkingIn === attendantCheckInRow.appointment_id ? "Checking..." : "Complete Check-in"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Walk-in Modal */}
      {showWalkInModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
            <div className="mb-6 flex items-center justify-between border-b border-gray-100 pb-4 dark:border-gray-800">
              <div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">Add Walk-in Check-in</h3>
                <p className="text-xs text-gray-500">
                  {walkInStep === "phone" && "Step 1: Check patient existence by mobile number"}
                  {walkInStep === "register" && "Step 2: Register new patient details"}
                  {walkInStep === "consultation" && "Step 3: Select department and doctor to check-in"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowWalkInModal(false);
                  setWalkInStep("phone");
                  setWalkInPhone("");
                  setWalkInError("");
                }}
                className="text-gray-500 hover:text-gray-700"
              >
                ✕
              </button>
            </div>

            {walkInError ? (
              <div className="mb-4 rounded-lg border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700">
                {walkInError}
              </div>
            ) : null}

            {/* Step 1: Phone number lookup */}
            {walkInStep === "phone" && (
              <form onSubmit={handlePhoneSubmit} className="space-y-4">
                <div className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Mobile Number</label>
                    <div className="flex gap-2 items-center">
                      <div className="flex-1">
                        <PhoneInputField
                          value={walkInPhone}
                          onChange={(val) => {
                            setWalkInPhone(val);
                            setShowWalkInOtp(false);
                            setWalkInEnteredOtp("");
                          }}
                          required
                          placeholder="Enter mobile number"
                        />
                      </div>
                      {isValidTenDigitPhone(walkInPhone) && !showWalkInOtp && (
                        <button
                          type="button"
                          onClick={() => setShowWalkInOtp(true)}
                          className="h-11 rounded-lg border border-brand-300 bg-brand-50 px-4 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition whitespace-nowrap"
                        >
                          Send OTP
                        </button>
                      )}
                    </div>
                  </div>
                  {showWalkInOtp && (
                    <div className="animate-fadeIn">
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Enter OTP</label>
                      <input
                        type="text"
                        maxLength={6}
                        value={walkInEnteredOtp}
                        onChange={(e) => setWalkInEnteredOtp(e.target.value.replace(/\D/g, ""))}
                        placeholder="Enter 6-digit OTP code"
                        className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm focus:border-brand-500 focus:ring-brand-500 bg-brand-50/10 placeholder-brand-300 font-mono tracking-widest"
                      />
                      <p className="mt-1 text-xs text-brand-500">OTP sent successfully! (Placeholder)</p>
                    </div>
                  )}
                </div>
                <div className="flex gap-3 pt-4 justify-end border-t border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => setShowWalkInModal(false)}
                    className="rounded-lg border border-gray-300 px-6 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={walkInSubmitting || !showWalkInOtp || walkInEnteredOtp.length !== 6}
                    className="rounded-lg bg-brand-500 px-6 py-2.5 text-sm font-medium text-white hover:bg-brand-600 transition disabled:opacity-50"
                  >
                    {walkInSubmitting ? "Checking..." : "Continue"}
                  </button>
                </div>
              </form>
            )}

            {/* Step 2: Register Patient */}
            {walkInStep === "register" && (
              <form onSubmit={handleRegisterNext} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-h-[50vh] overflow-y-auto pr-1">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Patient Name <span className="text-red-500">*</span></label>
                    <input
                      type="text"
                      required
                      value={walkInRegForm.patientName}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, patientName: e.target.value }))}
                      placeholder="Full name"
                      className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Mobile</label>
                    <input
                      type="text"
                      readOnly
                      value={walkInRegForm.mobile}
                      className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm text-gray-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Date of Birth</label>
                    {(() => {
                      const dobError = validateDateOfBirth(walkInRegForm.dob);
                      const hasError = !!dobError;
                      return (
                        <>
                          <input
                            type="date"
                            max="9999-12-31"
                            value={walkInRegForm.dob}
                            onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, dob: e.target.value }))}
                            className={`h-11 w-full rounded-lg border px-4 text-sm ${hasError ? "border-red-500 focus:border-red-500 focus:ring-1 focus:ring-red-500" : "border-gray-300 focus:border-brand-300 focus:ring-1 focus:ring-brand-500"}`}
                          />
                          {hasError && <p className="mt-1.5 text-xs text-red-500">{dobError}</p>}
                        </>
                      );
                    })()}
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Gender</label>
                    <select
                      value={walkInRegForm.gender}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, gender: e.target.value }))}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm"
                    >
                      <option value="">Select Gender</option>
                      {["Male", "Female", "Other"].map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Address</label>
                    <textarea
                      value={walkInRegForm.address}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, address: e.target.value }))}
                      rows={2}
                      placeholder="Full address"
                      className="w-full rounded-lg border border-gray-300 p-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Country</label>
                    <select
                      value={walkInRegForm.country}
                      onChange={(e) => handleWalkInCountryChange(e.target.value)}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm"
                    >
                      <option value="">Select Country</option>
                      {countries.map((c) => (
                        <option key={c.isoCode} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">State</label>
                    <select
                      disabled={!walkInRegForm.country}
                      value={walkInRegForm.state}
                      onChange={(e) => handleWalkInStateChange(e.target.value)}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm disabled:bg-gray-50 disabled:text-gray-400"
                    >
                      <option value="">Select State</option>
                      {states.map((s) => (
                        <option key={s.isoCode} value={s.name}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">City</label>
                    <select
                      disabled={!walkInRegForm.state}
                      value={walkInRegForm.city}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, city: e.target.value }))}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm disabled:bg-gray-50 disabled:text-gray-400"
                    >
                      <option value="">Select City</option>
                      {cities.map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">ZIP Code</label>
                    <input
                      type="text"
                      value={walkInRegForm.zipCode}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, zipCode: e.target.value }))}
                      placeholder="ZIP / Postal code"
                      className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Email</label>
                    <input
                      type="email"
                      value={walkInRegForm.email}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, email: e.target.value }))}
                      placeholder="email@example.com"
                      className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Profession</label>
                    <input
                      type="text"
                      value={walkInRegForm.profession}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, profession: e.target.value }))}
                      placeholder="Occupation"
                      className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Phone (Office)</label>
                    <PhoneInputField
                      value={walkInRegForm.phoneOffice}
                      onChange={(val) => setWalkInRegForm((prev) => ({ ...prev, phoneOffice: val }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Phone (Resi)</label>
                    <PhoneInputField
                      value={walkInRegForm.phoneResi}
                      onChange={(val) => setWalkInRegForm((prev) => ({ ...prev, phoneResi: val }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">HN Number</label>
                    <input
                      type="text"
                      value={walkInRegForm.hnNumber}
                      onChange={(e) => setWalkInRegForm((prev) => ({ ...prev, hnNumber: e.target.value }))}
                      placeholder="HN Number"
                      className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm"
                    />
                  </div>
                </div>
                <div className="flex gap-3 pt-4 justify-end border-t border-gray-100 dark:border-gray-800">
                  <button
                    type="submit"
                    className="rounded-lg bg-brand-500 px-6 py-2.5 text-sm font-medium text-white hover:bg-brand-600 transition"
                  >
                    Continue
                  </button>
                </div>
              </form>
            )}

            {/* Step 3: Consultation Check-in Details */}
            {walkInStep === "consultation" && (
              <form onSubmit={handleWalkInCheckIn} className="space-y-4">
                <div className="space-y-4">
                  <div className="p-3 bg-brand-50/50 rounded-lg text-xs space-y-1 text-gray-600">
                    <div>Patient Name: <span className="font-semibold text-gray-800">{walkInRegForm.patientName}</span></div>
                    <div>Mobile: <span className="font-mono font-semibold text-gray-800">{walkInRegForm.mobile}</span></div>
                    {walkInRegForm.patientId && <div>Patient ID: <span className="font-mono font-semibold text-gray-800">{walkInRegForm.patientId}</span></div>}
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Department <span className="text-red-500">*</span></label>
                    <select
                      required
                      value={walkInDept}
                      onChange={(e) => { setWalkInDept(e.target.value); setWalkInDoctor(""); }}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm"
                    >
                      <option value="">Select Department</option>
                      {departments.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Select Doctor <span className="text-red-500">*</span></label>
                    {walkInDept ? (
                      <div className="overflow-x-auto rounded-xl border border-gray-200">
                        <table className="min-w-full divide-y divide-gray-200 text-sm">
                          <thead className="bg-gray-50">
                            <tr>
                              <th className="px-4 py-3 text-left">Doctor Name</th>
                              <th className="px-4 py-3 text-center">Total Appointments</th>
                              <th className="px-4 py-3 text-center">Checked-in</th>
                              <th className="px-4 py-3 text-center">Walked-out</th>
                              <th className="px-4 py-3 text-center">Remaining</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 bg-white">
                            {doctorsList
                              .filter(d => d.department === walkInDept && d.isAvailableToday)
                              .map(d => {
                                const docRows = rows.filter(r => text(r, ["doctor"]) === d.name);
                                const totalAppts = docRows.length;
                                const checkedIn = docRows.filter(r => !!r.appointment_check_in_time).length;
                                const walkedOut = docRows.filter(r => {
                                  const status = text(r, ["appointment_status", "status", "vitals_status"]).toLowerCase();
                                  return status === "walked out" || status === "walkedout" || status === "completed";
                                }).length;
                                const remaining = checkedIn - walkedOut;

                                return (
                                  <tr
                                    key={d.name}
                                    onClick={() => setWalkInDoctor(d.name)}
                                    className={`cursor-pointer hover:bg-brand-50 transition ${walkInDoctor === d.name ? 'bg-brand-50 border-l-2 border-l-brand-500' : ''}`}
                                  >
                                    <td className="px-4 py-3 font-medium text-gray-800">
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="radio"
                                          name="walkInDoctor"
                                          checked={walkInDoctor === d.name}
                                          onChange={() => setWalkInDoctor(d.name)}
                                          className="h-4 w-4 text-brand-600 focus:ring-brand-500 border-gray-300"
                                        />
                                        {d.name}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3 text-center text-gray-600">{totalAppts}</td>
                                    <td className="px-4 py-3 text-center text-gray-600">{checkedIn}</td>
                                    <td className="px-4 py-3 text-center text-gray-600">{walkedOut}</td>
                                    <td className="px-4 py-3 text-center text-gray-600 font-semibold">{remaining}</td>
                                  </tr>
                                );
                              })}
                            {doctorsList.filter(d => d.department === walkInDept && d.isAvailableToday).length === 0 && (
                              <tr>
                                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">No doctors available for this department today.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-sm text-gray-500 py-2 border border-dashed border-gray-200 rounded-lg text-center bg-gray-50">
                        Please select a department first to view available doctors.
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Consultation Type</label>
                      <select
                        value={walkInConsultationType}
                        onChange={(e) => setWalkInConsultationType(e.target.value)}
                        className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm"
                      >
                        <option value="General Consultation">General Consultation</option>
                        <option value="Follow-up">Follow-up</option>
                        <option value="Specialist Consultation">Specialist Consultation</option>
                        <option value="Emergency Consultation">Emergency Consultation</option>
                        <option value="Walk-in Consultation">Walk-in Consultation</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Applicable Consultation Fee</label>
                      <div className="flex h-11 items-center rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm font-bold text-gray-900">
                        {!walkInDoctor
                          ? "Select a doctor"
                          : walkInResolvedFee !== null
                            ? formatCurrency(walkInResolvedFee)
                            : "No fee configured for today"}
                      </div>
                    </div>
                  </div>
                  <div className="pt-4 border-t border-gray-100">
                    <h4 className="text-sm font-semibold text-gray-800 mb-3">Attendant Information</h4>
                    <div className="mb-4 text-sm text-gray-600">
                      Is an attendant accompanying the patient?
                      <div className="flex items-center gap-4 mt-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="radio" name="walkInHasAttendant" value="yes" checked={walkInHasAttendant === "yes"} onChange={(e) => setWalkInHasAttendant(e.target.value as "yes" | "no" | "")} className="text-brand-600 focus:ring-brand-500 h-4 w-4" /> Yes
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="radio" name="walkInHasAttendant" value="no" checked={walkInHasAttendant === "no"} onChange={(e) => setWalkInHasAttendant(e.target.value as "yes" | "no" | "")} className="text-brand-600 focus:ring-brand-500 h-4 w-4" /> No
                        </label>
                      </div>
                    </div>
                    {walkInHasAttendant === "yes" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-gray-700">Attendant Name <span className="text-red-500">*</span></label>
                          <input type="text" value={walkInAttendantName} onChange={(e) => setWalkInAttendantName(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm" />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-gray-700">Phone Number <span className="text-red-500">*</span></label>
                          <PhoneInputField value={walkInAttendantPhone} onChange={setWalkInAttendantPhone} required />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-gray-700">Gender <span className="text-red-500">*</span></label>
                          <select value={walkInAttendantGender} onChange={(e) => setWalkInAttendantGender(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm">
                            <option value="">Select</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-gray-700">Relation <span className="text-red-500">*</span></label>
                          <select value={walkInAttendantRelation} onChange={(e) => setWalkInAttendantRelation(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm">
                            <option value="">Select</option>
                            {(relationshipOptions.length > 0 ? relationshipOptions : ["Father", "Mother", "Spouse", "Child", "Sibling", "Guardian", "Friend", "Other"]).map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex gap-3 pt-4 justify-end border-t border-gray-100 dark:border-gray-800">
                  <button
                    type="submit"
                    disabled={walkInSubmitting}
                    className="rounded-lg bg-brand-500 px-6 py-2.5 text-sm font-medium text-white hover:bg-brand-600 transition disabled:opacity-50"
                  >
                    {walkInSubmitting ? "Saving..." : "Check-in"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Duplicate Appointment Warning Modal */}
      {duplicateWarningAppointment && (
        <div className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-gray-900 border border-amber-200 dark:border-amber-800 animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Existing Appointment Found</h3>
                <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">Duplicate Check-in / Booking Warning</p>
              </div>
            </div>

            <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">
              This patient already has an appointment scheduled for today. Are you sure you want to add a new appointment?
            </p>

            <div className="mt-4 rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/40 dark:bg-amber-950/20 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Patient:</span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {text(duplicateWarningAppointment, ["registration_patient_name", "appointment_patient_name", "patient_name"]) || walkInRegForm.patientName || "Patient"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Appointment No:</span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {text(duplicateWarningAppointment, ["appointment_id_display"]) ||
                    (duplicateWarningAppointment.appointment_number ? `APT-${duplicateWarningAppointment.appointment_number}` : "-")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Doctor:</span>
                <span className="font-semibold text-gray-900 dark:text-white">{text(duplicateWarningAppointment, ["doctor"]) || "-"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Department:</span>
                <span className="font-semibold text-gray-900 dark:text-white">{text(duplicateWarningAppointment, ["department"]) || "-"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Time / Slot:</span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {text(duplicateWarningAppointment, ["appointment_time"])
                    ? formatTimeRange(text(duplicateWarningAppointment, ["appointment_time"]), duplicateWarningAppointment.appointment_end_time)
                    : "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Status:</span>
                <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                  {text(duplicateWarningAppointment, ["appointment_status", "status", "vitals_status"]) || "Scheduled"}
                </span>
              </div>
            </div>

            <div className="mt-6 flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => {
                  setDuplicateWarningAppointment(null);
                  setPendingWalkInStep(null);
                }}
                className="rounded-lg border border-gray-300 dark:border-gray-700 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
              >
                No, Keep Existing
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetStep = pendingWalkInStep || "consultation";
                  setDuplicateWarningAppointment(null);
                  setPendingWalkInStep(null);
                  setWalkInStep(targetStep);
                }}
                className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 transition shadow"
              >
                Yes, Add New Appointment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Ticket Section */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @media print {
          body * {
            visibility: hidden;
          }
          #print-ticket-section, #print-ticket-section * {
            visibility: visible;
          }
          #print-ticket-section {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
          }
        }
      `}} />
      <div id="print-ticket-section" className="hidden print:block absolute top-0 left-0 w-full h-full bg-white z-[9999] p-8">
        {checkInResult && checkInResult.wantsQrCode && (
          <div className="mx-auto max-w-sm border border-gray-800 p-6 text-center text-black">
            <h1 className="text-2xl font-bold mb-2">Hospital Check-in Ticket</h1>
            <p className="text-sm mb-6">Please keep this ticket with you</p>

            <div className="mb-6 flex justify-center">
              <QRCodeSVG
                value={JSON.stringify({
                  PID: checkInResult.patientId,
                  PNAME: checkInResult.patientName
                })}
                size={150}
              />
            </div>

            <div className="text-left space-y-2 mb-4">
              <div className="flex justify-between border-b border-dashed border-gray-400 pb-1">
                <span className="font-semibold">Patient Name:</span>
                <span>{checkInResult.patientName}</span>
              </div>
              <div className="flex justify-between border-b border-dashed border-gray-400 pb-1">
                <span className="font-semibold">Patient ID:</span>
                <span className="font-mono">{checkInResult.patientId}</span>
              </div>
            </div>
            <p className="text-xs text-gray-500 mt-8">Generated on {formatDateTime(new Date(), timezone)}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function getCompletedStep(row: VitalsRow): string {
  const apptStatus = String(row.appointment_status || "").trim();
  if (apptStatus.toLowerCase() === "pharmacy") return "Pharmacy";
  if (apptStatus.toLowerCase() === "lab") return "Lab";
  if (apptStatus.toLowerCase() === "completed") return "Completed";
  if (apptStatus.toLowerCase() === "conslt" || String(row.consultation_status || "").toLowerCase() === "completed") {
    return "Consultation";
  }
  if (apptStatus.toLowerCase() === "vitals" || row.vitals_id) return "Vitals";
  return "Checked In";
}

function getStageBadge(status: string) {
  let stepText = status;
  const s = status.trim().toLowerCase();
  if (s === "conslt") {
    stepText = "Consultation";
  } else if (s === "checked in" || s === "scheduled" || s === "rescheduled") {
    stepText = "Checked In";
  } else if (s === "vitals") {
    stepText = "Vitals";
  } else if (s === "lab") {
    stepText = "Lab";
  } else if (s === "pharmacy") {
    stepText = "Pharmacy";
  } else if (s === "completed") {
    stepText = "Completed";
  }

  return (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-4 py-1.5 text-sm font-medium text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300">
      {stepText}
    </span>
  );
}


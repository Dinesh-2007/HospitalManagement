"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useGeoLocationsByName } from "@/lib/hooks/use-geo-locations";
import { validateDateOfBirth } from "../../../lib/date-validation";
import { formatDateTime } from "../../../lib/date-format";
import { useHospitalTimezone } from "../../../components/context/HospitalTimezoneContext";
import { useHospitalCurrency } from "../../../components/context/HospitalCurrencyContext";
import { useRBAC } from "../../../components/context/RBACContext";
import { PhoneInputField } from "../../../components/ui/phone-input";
import { LiveHospitalClock } from "../../../components/ui/live-hospital-clock";
import { isValidPhoneNumber, parsePhoneNumber } from "libphonenumber-js";
import {
  addFamilyMemberApi,
  fetchCheckInAvailability,
  fetchFamilyMembers,
  fetchFormRowsBatch,
  fetchReceptionDashboard,
  fetchVitals,
  patientSignIn,
  patientSignUp,
  performCheckIn,
  resolveConsultationFeeApi,
  updateDoctorOperationalStatusApi,
  type CheckInAvailabilityResponse,
  type DepartmentAvailabilitySummary,
  type ManualDoctorOverrideStatus,
  type ReceptionDashboardResponse,
  type ReceptionQueueRow,
} from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { OverviewTab, type ReceptionTabKey } from "./_components/overview-tab";
import { DepartmentAvailabilityTab } from "./_components/department-availability-tab";
import { DoctorLiveStatusTab } from "./_components/doctor-live-status-tab";
import { PatientQueueTab } from "./_components/patient-queue-tab";
import { DailyClosingReportTab } from "./_components/daily-closing-report-tab";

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
  const { isAdmin, canAccess } = useRBAC();
  const [date, setDate] = useState(() => todayDate);
  const [activeTab, setActiveTab] = useState<ReceptionTabKey>("overview");
  const [dashboardData, setDashboardData] = useState<ReceptionDashboardResponse | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [autoRefreshSeconds, setAutoRefreshSeconds] = useState<number>(30);
  const [queueQuickFilter, setQueueQuickFilter] = useState<string>("All");
  const [reportInitialDept, setReportInitialDept] = useState<string>("");
  const [reportInitialDoctor, setReportInitialDoctor] = useState<string>("");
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
  const [availabilityData, setAvailabilityData] = useState<CheckInAvailabilityResponse | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [deptSearch, setDeptSearch] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [showWalkInOtp, setShowWalkInOtp] = useState(false);
  const [walkInEnteredOtp, setWalkInEnteredOtp] = useState("");
  const [duplicateWarningAppointment, setDuplicateWarningAppointment] = useState<VitalsRow | null>(null);
  const [pendingWalkInStep, setPendingWalkInStep] = useState<"consultation" | "register" | null>(null);
  type WalkInFamilyMember = {
    id: number;
    patientId: string;
    name: string;
    dob: string;
    gender: string;
    relation: string;
    mobile: string;
  };
  const [primaryWalkInPatient, setPrimaryWalkInPatient] = useState<{
    patientId: string;
    internalId: string;
    name: string;
    dob: string;
    gender: string;
    mobile: string;
  } | null>(null);
  const [walkInFamilyMembers, setWalkInFamilyMembers] = useState<WalkInFamilyMember[]>([]);
  const [selectedWalkInMemberKey, setSelectedWalkInMemberKey] = useState<string>("self");
  const [showAddFamilyForm, setShowAddFamilyForm] = useState(false);
  const [familyMemberName, setFamilyMemberName] = useState("");
  const [familyMemberRelation, setFamilyMemberRelation] = useState("");
  const [familyMemberDob, setFamilyMemberDob] = useState("");
  const [addingFamilyMember, setAddingFamilyMember] = useState(false);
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
        const primaryName = String(data.row.patient_name || data.row.patientName || "");
        const primaryPid = String(data.row.patient_id || "");
        const primaryInternalId = String(data.row.id || "");
        const primaryDob = data.row.dob ? String(data.row.dob).slice(0, 10) : "";
        const primaryGender = String(data.row.gender || "");
        const primaryMobile = String(data.row.mobile || walkInPhone);

        setPrimaryWalkInPatient({
          patientId: primaryPid,
          internalId: primaryInternalId,
          name: primaryName,
          dob: primaryDob,
          gender: primaryGender,
          mobile: primaryMobile,
        });
        setSelectedWalkInMemberKey("self");
        setShowAddFamilyForm(false);

        setWalkInRegForm({
          patientName: primaryName,
          dob: primaryDob,
          gender: primaryGender,
          address: String(data.row.address || ""),
          country: String(data.row.country || ""),
          state: String(data.row.state || ""),
          city: String(data.row.city || ""),
          zipCode: String(data.row.zip_code || data.row.zipCode || ""),
          email: String(data.row.email || ""),
          phoneOffice: String(data.row.phone_office || data.row.phoneOffice || ""),
          phoneResi: String(data.row.phone_resi || data.row.phoneResi || ""),
          mobile: primaryMobile,
          hnNumber: String(data.row.hn_number || data.row.hnNumber || ""),
          profession: String(data.row.profession || ""),
          patientId: primaryPid,
          internalId: primaryInternalId,
        });

        try {
          const famRes = await fetchFamilyMembers<Record<string, unknown>>(
            hname,
            walkInPhone,
            primaryName,
            primaryPid,
          );
          const mappedFam: WalkInFamilyMember[] = (famRes.rows ?? [])
            .map((r) => ({
              id: Number(r.id ?? 0),
              patientId: String(r.patient_id ?? ""),
              name: String(
                r.patient_name ??
                `${String(r.first_name ?? "")} ${String(r.last_name ?? "")}`.trim(),
              ).trim(),
              dob: r.dob ? String(r.dob).slice(0, 10) : "",
              gender: String(r.gender ?? ""),
              relation: String(
                r.relationship_ship_linked_patient ??
                r.relationshipShipLinkedPatient ??
                "",
              ).trim(),
              mobile: String(r.mobile || primaryMobile),
            }))
            .filter((m) => m.name && m.id !== Number(primaryInternalId));
          setWalkInFamilyMembers(mappedFam);
        } catch {
          setWalkInFamilyMembers([]);
        }

        if (existingAppt) {
          setDuplicateWarningAppointment(existingAppt);
          setPendingWalkInStep("consultation");
          return;
        }
        setWalkInStep("consultation");
      } else {
        // Patient does not exist, go to registration step
        setPrimaryWalkInPatient(null);
        setWalkInFamilyMembers([]);
        setSelectedWalkInMemberKey("self");
        setShowAddFamilyForm(false);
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
    setPrimaryWalkInPatient({
      patientId: walkInRegForm.patientId || "",
      internalId: walkInRegForm.internalId || "",
      name: walkInRegForm.patientName,
      dob: walkInRegForm.dob,
      gender: walkInRegForm.gender,
      mobile: walkInRegForm.mobile || walkInPhone,
    });
    setSelectedWalkInMemberKey("self");
    setShowAddFamilyForm(false);
    setWalkInStep("consultation");
  };

  const handleSelectWalkInPerson = (key: string) => {
    setSelectedWalkInMemberKey(key);
    setWalkInError("");
    if (key === "self" && primaryWalkInPatient) {
      setWalkInRegForm((prev) => ({
        ...prev,
        patientName: primaryWalkInPatient.name,
        dob: primaryWalkInPatient.dob,
        gender: primaryWalkInPatient.gender,
        mobile: primaryWalkInPatient.mobile || walkInPhone,
        patientId: primaryWalkInPatient.patientId,
        internalId: primaryWalkInPatient.internalId,
      }));
      return;
    }
    const fam = walkInFamilyMembers.find((m) => String(m.id) === key);
    if (fam) {
      const samePhone = primaryWalkInPatient?.mobile || walkInPhone || fam.mobile;
      setWalkInRegForm((prev) => ({
        ...prev,
        patientName: fam.name,
        dob: fam.dob,
        gender: fam.gender,
        mobile: samePhone,
        patientId: fam.patientId,
        internalId: String(fam.id),
      }));
    }
  };

  const handleAddWalkInFamilyMember = async () => {
    setWalkInError("");
    const cleanName = familyMemberName.trim();
    const cleanRel = familyMemberRelation.trim();
    const cleanDob = familyMemberDob.trim();

    if (!cleanRel) {
      setWalkInError("Please select the family member's relation.");
      return;
    }
    if (!cleanName) {
      setWalkInError("Please enter the family member's name.");
      return;
    }
    if (!cleanDob) {
      setWalkInError("Please enter the family member's Date of Birth.");
      return;
    }
    const dobErr = validateDateOfBirth(cleanDob);
    if (dobErr) {
      setWalkInError(`Invalid family member Date of Birth: ${dobErr}`);
      return;
    }

    setAddingFamilyMember(true);
    try {
      const sharedPhone =
        primaryWalkInPatient?.mobile || walkInRegForm.mobile || walkInPhone;
      let parentPid = primaryWalkInPatient?.patientId || "";
      const parentName =
        primaryWalkInPatient?.name || walkInRegForm.patientName || "";

      // Ensure brand-new primary patient is persisted before linking family member
      if (primaryWalkInPatient && !primaryWalkInPatient.patientId && !primaryWalkInPatient.internalId) {
        const regRes = await patientSignUp<Record<string, unknown>>(hname, {
          phone: sharedPhone,
          patient: walkInRegForm,
        });
        parentPid = String(regRes.row?.patient_id || "");
        const newInternalId = String(regRes.row?.id || regRes.patientId || "");
        setPrimaryWalkInPatient((prev) =>
          prev
            ? { ...prev, patientId: parentPid, internalId: newInternalId }
            : null,
        );
      }

      const added = await addFamilyMemberApi<Record<string, unknown>>(hname, {
        parentPhone: sharedPhone,
        parentName,
        parentPatientId: parentPid,
        memberName: cleanName,
        relation: cleanRel,
        dob: cleanDob,
      });

      const newMember: WalkInFamilyMember = {
        id: Number(added.row?.id ?? Date.now()),
        patientId: String(added.row?.patient_id ?? added.patientId ?? ""),
        name: String(added.row?.patient_name ?? cleanName),
        dob: added.row?.dob ? String(added.row.dob).slice(0, 10) : cleanDob,
        gender: String(added.row?.gender ?? ""),
        relation: String(
          added.row?.relationship_ship_linked_patient ?? cleanRel,
        ),
        mobile: sharedPhone,
      };

      setWalkInFamilyMembers((prev) => [newMember, ...prev]);
      setSelectedWalkInMemberKey(String(newMember.id));
      setWalkInRegForm((prev) => ({
        ...prev,
        patientName: newMember.name,
        dob: newMember.dob,
        gender: newMember.gender,
        mobile: sharedPhone,
        patientId: newMember.patientId,
        internalId: String(newMember.id),
      }));
      setFamilyMemberName("");
      setFamilyMemberRelation("");
      setFamilyMemberDob("");
      setShowAddFamilyForm(false);
    } catch (err) {
      setWalkInError(
        err instanceof Error ? err.message : "Failed to add family member.",
      );
    } finally {
      setAddingFamilyMember(false);
    }
  };

  const loadAvailability = useCallback(async () => {
    if (!hname) return;
    setAvailabilityLoading(true);
    setAvailabilityError("");
    try {
      const data = await fetchCheckInAvailability(hname);
      const availableOnly = data.departments.filter(
        (d) => d.isAvailable && d.availableDoctors > 0,
      );
      setAvailabilityData({ ...data, departments: availableOnly });
      setWalkInDept((prevDept) => {
        if (prevDept && availableOnly.some((d) => d.name === prevDept)) {
          return prevDept;
        }
        return availableOnly[0]?.name ?? "";
      });
    } catch (err) {
      setAvailabilityError(
        err instanceof Error ? err.message : "Failed to load department availability.",
      );
    } finally {
      setAvailabilityLoading(false);
    }
  }, [hname]);

  useEffect(() => {
    if (!showWalkInModal || walkInStep !== "consultation") return;
    const id = window.setTimeout(() => {
      void loadAvailability();
    }, 0);
    return () => window.clearTimeout(id);
  }, [showWalkInModal, walkInStep, loadAvailability]);

  const availableDepartments = useMemo(() => {
    return (availabilityData?.departments ?? []).filter(
      (d) => d.isAvailable && d.availableDoctors > 0,
    );
  }, [availabilityData]);

  const filteredDepartments = useMemo(() => {
    const q = deptSearch.trim().toLowerCase();
    if (!q) return availableDepartments;
    return availableDepartments.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.code.toLowerCase().includes(q),
    );
  }, [availableDepartments, deptSearch]);

  const selectedDeptSummary: DepartmentAvailabilitySummary | null = useMemo(() => {
    return availableDepartments.find((d) => d.name === walkInDept) ?? null;
  }, [availableDepartments, walkInDept]);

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
      // Revalidate doctor availability before confirming check-in
      const latestAvailability = await fetchCheckInAvailability(hname);
      setAvailabilityData(latestAvailability);
      const latestDept = latestAvailability.departments.find((d) => d.name === walkInDept);
      const latestDoc = latestDept?.doctors.find((d) => d.name === walkInDoctor);
      if (!latestDoc || latestDoc.availabilityStatus !== "Available") {
        setWalkInError(
          latestDoc
            ? `${latestDoc.name} is currently ${latestDoc.availabilityStatus.toLowerCase()} (${latestDoc.availabilityReason}). Please select another doctor.`
            : "Selected doctor is no longer available. Please select another doctor.",
        );
        setWalkInSubmitting(false);
        return;
      }

      let patientId = walkInRegForm.patientId;
      const internalId = walkInRegForm.internalId;

      // If we are registering a new patient first (only if they don't exist in DB yet)
      if (walkInStep === "register" || (!patientId && !internalId)) {
        if (!patientId && !internalId) {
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

    const loadDashboard = useCallback(
      async (silent = false) => {
        if (!hname) return;
        if (!silent) setDashboardLoading(true);
        try {
          const dash = await fetchReceptionDashboard(hname, { date });
          setDashboardData(dash);
          setLastUpdatedAt(new Date().toISOString());
        } catch (err) {
          if (!silent) {
            setError(err instanceof Error ? err.message : "Failed to load reception dashboard.");
          }
        } finally {
          if (!silent) setDashboardLoading(false);
        }
      },
      [hname, date],
    );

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

    const refreshAll = useCallback(
      async (silent = false) => {
        await Promise.all([loadPatients(silent), loadDashboard(silent)]);
      },
      [loadPatients, loadDashboard],
    );

    useEffect(() => {
      const id = window.setTimeout(() => {
        void refreshAll(false);
      }, 0);
      return () => window.clearTimeout(id);
    }, [refreshAll]);

    useLiveRefresh(hname, CHECKIN_TOPICS, () => refreshAll(true), {
      paused: showWalkInModal || Boolean(duplicateWarningAppointment),
    });

    // Configurable auto-refresh for today's live view (disabled for historical dates)
    useEffect(() => {
      if (autoRefreshSeconds <= 0 || date !== todayDate) return;
      if (showWalkInModal || Boolean(duplicateWarningAppointment)) return;
      const intervalId = window.setInterval(() => {
        void refreshAll(true);
      }, autoRefreshSeconds * 1000);
      return () => window.clearInterval(intervalId);
    }, [autoRefreshSeconds, date, todayDate, showWalkInModal, duplicateWarningAppointment, refreshAll]);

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

          const availableDeptKeys = new Set(
            docs
              .filter((d) => d.isAvailableToday && d.department)
              .map((d) => d.department.trim().toLowerCase()),
          );
          const filteredDeps = Array.from(new Set(deps)).filter((dep) =>
            availableDeptKeys.has(dep.trim().toLowerCase()),
          );
          setDepartments(filteredDeps);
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
        await refreshAll(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      } finally {
        setCheckingIn(null);
      }
    };

    const canViewDailyReport =
      isAdmin ||
      canAccess("/billing/consultation-billing") ||
      canAccess("/bed-management/reports") ||
      canAccess("/settings");
    const canManageDoctorStatus =
      isAdmin || canAccess("/checkin") || canAccess("/settings");

    const openWalkInWithPreselect = useCallback((dept?: string, doctor?: string) => {
      setWalkInError("");
      setWalkInPhone("");
      setShowWalkInOtp(false);
      setWalkInDept(dept || "");
      setWalkInDoctor(doctor || "");
      setWalkInStep("phone");
      setPrimaryWalkInPatient(null);
      setWalkInFamilyMembers([]);
      setSelectedWalkInMemberKey("self");
      setShowAddFamilyForm(false);
      setFamilyMemberName("");
      setFamilyMemberRelation("");
      setFamilyMemberDob("");
      setShowWalkInModal(true);
    }, []);

    const handleNavigateTab = useCallback(
      (
        tab: ReceptionTabKey,
        filters?: { department?: string; doctor?: string; queueFilter?: string },
      ) => {
        if (filters?.department !== undefined) setSelectedDepartment(filters.department);
        if (filters?.doctor !== undefined) setSelectedDoctor(filters.doctor);
        if (filters?.queueFilter !== undefined) setQueueQuickFilter(filters.queueFilter);
        if (tab === "report") {
          setReportInitialDept(filters?.department ?? "");
          setReportInitialDoctor(filters?.doctor ?? "");
        }
        setActiveTab(tab);
      },
      [],
    );

    const navigateRoute = useCallback(
      (subPath: string) => {
        const target =
          hname && hname !== "HSMS"
            ? `/${encodeURIComponent(hname)}${subPath}`
            : subPath;
        router.push(target);
      },
      [hname, router],
    );

    const handleInitiateScheduledCheckIn = useCallback(
      (qRow: ReceptionQueueRow) => {
        const matched = rows.find(
          (r) => Number(r.appointment_id) === Number(qRow.appointmentId),
        );
        const targetRow: VitalsRow = matched ?? {
          appointment_id: qRow.appointmentId,
          appointment_patient_name: qRow.patientName,
          patient_name: qRow.patientName,
          patient_phone: qRow.patientPhone,
          department: qRow.department,
          doctor: qRow.doctor,
          appointment_date: qRow.appointmentDate,
          appointment_time: qRow.appointmentTime,
        };
        setAttendantCheckInRow(targetRow);
        setHasAttendant("");
        setAttendantName("");
        setAttendantPhone("");
        setAttendantGender("");
        setAttendantRelation("");
        setWantsQrCode("");
      },
      [rows],
    );

    const handlePrintQueueRow = useCallback((qRow: ReceptionQueueRow) => {
      setCheckInResult({
        patientId: qRow.patientId || "",
        appointmentNumber: qRow.referenceNumber || "",
        queueId: qRow.queueId || "",
        patientName: qRow.patientName,
        wantsQrCode: true,
      });
      window.setTimeout(() => window.print(), 100);
    }, []);

    const handleUpdateDoctorStatus = useCallback(
      async (payload: {
        doctorName: string;
        doctorCode?: string;
        status: ManualDoctorOverrideStatus;
        reason?: string;
      }) => {
        await updateDoctorOperationalStatusApi(hname, {
          ...payload,
          effectiveDate: date,
        });
        await refreshAll(true);
      },
      [hname, date, refreshAll],
    );

    const departmentOptions = useMemo(() => {
      const fromDash = dashboardData?.departments.map((d) => d.name) ?? [];
      return fromDash.length > 0 ? fromDash : departments;
    }, [dashboardData, departments]);

    const doctorOptions = useMemo(() => {
      const fromDash =
        dashboardData?.doctors
          .filter((d) => !selectedDepartment || d.department === selectedDepartment)
          .map((d) => d.name) ?? [];
      if (fromDash.length > 0) return fromDash;
      return doctorsList
        .filter((d) => !selectedDepartment || d.department === selectedDepartment)
        .map((d) => d.name);
    }, [dashboardData, doctorsList, selectedDepartment]);

    const tabs: { key: ReceptionTabKey; label: string; show: boolean }[] = [
      { key: "overview", label: "Overview", show: true },
      { key: "departments", label: "Department Availability", show: true },
      { key: "doctors", label: "Doctor Live Status", show: true },
      { key: "queue", label: "Patient Check-in & Queue", show: true },
      { key: "report", label: "Daily Closing & Collection Report", show: canViewDailyReport },
    ];

    return (
      <section className="w-full min-w-0 rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
        {/* Common Reception Dashboard Header */}
        <div className="flex flex-col gap-4 border-b border-gray-100 px-5 py-4 dark:border-gray-800 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white/90">
                Reception & Check-in Management
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Real-time outpatient operations, doctor availability, queue flow & daily closing
              </p>
            </div>
            <div className="hidden items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 sm:flex dark:border-gray-700 dark:bg-gray-800/60">
              <span className="text-xs font-semibold text-gray-800 dark:text-gray-200">{dateLabel}</span>
              <span className="text-gray-300 dark:text-gray-600">|</span>
              <LiveHospitalClock timezone={timezone} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="Select date"
              value={date}
              onChange={(e) => setDate(e.target.value || todayDate)}
              className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            />
            <select
              aria-label="Filter by department"
              value={selectedDepartment}
              onChange={(e) => {
                setSelectedDepartment(e.target.value);
                setSelectedDoctor("");
              }}
              className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              <option value="">All Departments</option>
              {departmentOptions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            <select
              aria-label="Auto-refresh interval"
              value={date !== todayDate ? 0 : autoRefreshSeconds}
              disabled={date !== todayDate}
              onChange={(e) => setAutoRefreshSeconds(Number(e.target.value))}
              title={date !== todayDate ? "Auto-refresh disabled for historical dates" : "Auto-refresh interval"}
              className="h-9 rounded-lg border border-gray-200 bg-white px-2 text-xs text-gray-700 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              <option value={15}>Auto: 15s</option>
              <option value={30}>Auto: 30s</option>
              <option value={60}>Auto: 60s</option>
              <option value={0}>Auto: Off</option>
            </select>

            <button
              type="button"
              onClick={() => void refreshAll(false)}
              disabled={dashboardLoading || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              <svg className={`h-3.5 w-3.5 ${dashboardLoading ? "animate-spin" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              Refresh
            </button>

            <button
              type="button"
              onClick={() => navigateRoute("/book-appointment")}
              className="h-9 rounded-lg border border-brand-300 bg-brand-50 px-3.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
            >
              Book Appointment
            </button>

            <button
              type="button"
              onClick={() => openWalkInWithPreselect(selectedDepartment || undefined, selectedDoctor || undefined)}
              className="h-9 rounded-lg bg-brand-500 px-4 text-xs font-semibold text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25"
            >
              + Add Walk-in
            </button>
          </div>
        </div>

        {/* 5 Internal Navigation Tabs + Live Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/70 px-5 py-2.5 dark:border-gray-800 dark:bg-gray-900/40">
          <div className="flex flex-wrap items-center gap-1.5">
            {tabs
              .filter((t) => t.show)
              .map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${isActive
                      ? "bg-white text-brand-600 shadow-xs ring-1 ring-gray-200 dark:bg-gray-800 dark:text-brand-400 dark:ring-gray-700"
                      : "text-gray-600 hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-white"
                      }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
            {date === todayDate && autoRefreshSeconds > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Live ({autoRefreshSeconds}s)
              </span>
            ) : (
              <span>Historical View ({date})</span>
            )}
            {lastUpdatedAt && (
              <span>Updated: {formatDateTime(lastUpdatedAt, timezone)}</span>
            )}
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-4 sm:p-5">
          {error ? (
            <div className="mb-4 rounded-lg border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700">
              {error}
            </div>
          ) : null}

          {checkInResult ? (
            <div className="mb-4 flex flex-col justify-between gap-4 rounded-lg border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <span className="block font-semibold">
                  Check-in successful for {checkInResult.patientName || checkInResult.patientId}
                </span>
                {checkInResult.queueId && (
                  <span className="block text-lg font-bold text-success-800">
                    Queue No: <span className="font-mono">{checkInResult.queueId}</span>
                  </span>
                )}
                {checkInResult.patientId && (
                  <span className="block text-xs text-success-600">
                    Patient ID: <span className="font-mono">{checkInResult.patientId}</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCheckInResult(null)}
                className="shrink-0 text-success-600 hover:text-success-800"
              >
                ✕
              </button>
            </div>
          ) : null}

          {activeTab === "overview" && (
            dashboardData ? (
              <OverviewTab
                data={dashboardData}
                hname={hname}
                canAccess={canAccess}
                isAdmin={isAdmin}
                onNavigateTab={handleNavigateTab}
                onOpenWalkIn={openWalkInWithPreselect}
                onOpenBookAppointment={() => navigateRoute("/book-appointment")}
                onOpenPatientSearch={() => {
                  setActiveTab("queue");
                  setQueueQuickFilter("All");
                }}
                onNavigateRoute={navigateRoute}
              />
            ) : (
              <div className="h-48 animate-pulse rounded-xl border border-gray-200 bg-gray-100/70 dark:border-gray-800 dark:bg-gray-800/50" />
            )
          )}

          {activeTab === "departments" && (
            <DepartmentAvailabilityTab
              departments={dashboardData?.departments ?? []}
              queue={dashboardData?.queue ?? []}
              selectedDepartment={selectedDepartment}
              onSelectDepartment={setSelectedDepartment}
              onAssignPatient={(dept, doc) => openWalkInWithPreselect(dept, doc)}
              onViewDoctorQueue={(dept, doc) =>
                handleNavigateTab("queue", {
                  department: dept,
                  doctor: doc,
                  queueFilter: "Waiting",
                })
              }
            />
          )}

          {activeTab === "doctors" && (
            <DoctorLiveStatusTab
              doctors={
                selectedDepartment
                  ? (dashboardData?.doctors ?? []).filter(
                    (d) => d.department === selectedDepartment,
                  )
                  : (dashboardData?.doctors ?? [])
              }
              departments={departmentOptions}
              auditLogs={dashboardData?.statusAuditLogs ?? []}
              canManageStatus={canManageDoctorStatus}
              canViewReport={canViewDailyReport}
              onViewQueue={(dept, doc) =>
                handleNavigateTab("queue", {
                  department: dept,
                  doctor: doc,
                  queueFilter: "All",
                })
              }
              onViewSchedule={() => navigateRoute("/doctor-schedule")}
              onAssignWalkIn={(dept, doc) => openWalkInWithPreselect(dept, doc)}
              onViewDailyReport={(dept, doc) =>
                handleNavigateTab("report", { department: dept, doctor: doc })
              }
              onUpdateStatus={handleUpdateDoctorStatus}
            />
          )}

          {activeTab === "queue" && (
            <PatientQueueTab
              queue={dashboardData?.queue ?? []}
              departments={departmentOptions}
              doctors={doctorOptions}
              selectedDepartment={selectedDepartment}
              selectedDoctor={selectedDoctor}
              quickStatusFilter={queueQuickFilter}
              onQuickStatusFilterChange={setQueueQuickFilter}
              onDepartmentChange={(val) => {
                setSelectedDepartment(val);
                setSelectedDoctor("");
              }}
              onDoctorChange={setSelectedDoctor}
              formatCurrency={formatCurrency}
              checkingInId={checkingIn}
              onInitiateScheduledCheckIn={handleInitiateScheduledCheckIn}
              onPrintSlip={handlePrintQueueRow}
              onOpenScheduleActions={() => navigateRoute("/doctor-schedule")}
              onOpenBilling={() => navigateRoute("/billing/consultation-billing")}
              canAccessBilling={isAdmin || canAccess("/billing/consultation-billing")}
              canAccessSchedule={isAdmin || canAccess("/doctor-schedule")}
            />
          )}

          {activeTab === "report" && canViewDailyReport && (
            <DailyClosingReportTab
              key={`${reportInitialDept}-${reportInitialDoctor}`}
              hname={hname}
              todayDate={date || todayDate}
              timezone={timezone}
              departments={departmentOptions}
              doctors={doctorOptions}
              initialDepartment={reportInitialDept}
              initialDoctor={reportInitialDoctor}
              formatCurrency={formatCurrency}
            />
          )}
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4 backdrop-blur-sm">
            <div
              className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl dark:border-gray-800 dark:bg-gray-900 transition-all ${walkInStep === "consultation" ? "max-w-5xl" : "max-w-2xl"
                }`}
            >
              <div className="shrink-0 flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-gray-800">
                <div>
                  <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">Add Walk-in Check-in</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {walkInStep === "phone" && "Step 1: Check patient existence by mobile number"}
                    {walkInStep === "register" && "Step 2: Register new patient details"}
                    {walkInStep === "consultation" && "Step 3: Select department and available doctor to check-in"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowWalkInModal(false);
                    setWalkInStep("phone");
                    setWalkInPhone("");
                    setWalkInError("");
                    setDeptSearch("");
                  }}
                  aria-label="Close modal"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200"
                >
                  ✕
                </button>
              </div>

              {walkInError ? (
                <div className="mx-6 mt-4 shrink-0 rounded-lg border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700 dark:border-error-800 dark:bg-error-950/40 dark:text-error-300">
                  {walkInError}
                </div>
              ) : null}

              {walkInStep !== "consultation" ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">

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
                </div>
              ) : null}

              {/* Step 3: Department-wise Doctor Availability Dashboard */}
              {walkInStep === "consultation" && (
                <form onSubmit={handleWalkInCheckIn} className="flex min-h-0 flex-1 flex-col">
                  <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
                    {/* Patient Summary Banner */}
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-2.5 text-xs text-gray-600 dark:border-brand-900/40 dark:bg-brand-950/20 dark:text-gray-300">
                      <div>
                        Patient: <span className="font-semibold text-gray-900 dark:text-white">{walkInRegForm.patientName}</span>
                        {/* Patient & Family Member Selection Card */}
                        <div className="space-y-3 rounded-xl border border-brand-100 bg-brand-50/50 p-4 dark:border-brand-900/40 dark:bg-brand-950/20">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
                              <div>
                                Visiting Patient: <span className="font-semibold text-gray-900 dark:text-white">{walkInRegForm.patientName}</span>
                              </div>
                              <div>
                                Mobile: <span className="font-mono font-semibold text-gray-900 dark:text-white">{walkInRegForm.mobile}</span>
                              </div>
                              {walkInRegForm.dob && (
                                <div>
                                  DOB: <span className="font-medium text-gray-800 dark:text-gray-200">{walkInRegForm.dob}</span>
                                </div>
                              )}
                              {walkInRegForm.patientId && (
                                <div>
                                  Patient ID: <span className="font-mono font-semibold text-gray-900 dark:text-white">{walkInRegForm.patientId}</span>
                                </div>
                              )}
                              {availabilityData?.today && (
                                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                                  Schedule Date: <span className="font-medium text-gray-700 dark:text-gray-200">{availabilityData.today}</span>
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setShowAddFamilyForm((prev) => !prev);
                                setWalkInError("");
                              }}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-brand-300 bg-white px-3 text-xs font-semibold text-brand-700 transition hover:bg-brand-50 dark:border-brand-700 dark:bg-gray-900 dark:text-brand-300 dark:hover:bg-brand-950/40"
                            >
                              {showAddFamilyForm ? "Close Family Form" : "+ Add Family Member"}
                            </button>
                          </div>
                          <div>
                            Mobile: <span className="font-mono font-semibold text-gray-900 dark:text-white">{walkInRegForm.mobile}</span>
                          </div>
                          {walkInRegForm.patientId && (
                            <div>
                              Patient ID: <span className="font-mono font-semibold text-gray-900 dark:text-white">{walkInRegForm.patientId}</span>

                              {/* Select Primary or Dashboard Family Members by Name */}
                              {primaryWalkInPatient && (
                                <div className="space-y-2 border-t border-brand-100/80 pt-3 dark:border-brand-900/40">
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <label className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                                      Select Patient / Family Member by Name ({1 + walkInFamilyMembers.length})
                                    </label>
                                    <select
                                      aria-label="Select patient or family member"
                                      value={selectedWalkInMemberKey}
                                      onChange={(e) => handleSelectWalkInPerson(e.target.value)}
                                      className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs font-medium text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-white sm:w-72"
                                    >
                                      <option value="self">
                                        {primaryWalkInPatient.name} (Self){primaryWalkInPatient.patientId ? ` • ${primaryWalkInPatient.patientId}` : ""}
                                      </option>
                                      {walkInFamilyMembers.map((member) => (
                                        <option key={member.id} value={String(member.id)}>
                                          {member.name} ({member.relation || "Family"}){member.dob ? ` • DOB: ${member.dob}` : ""}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  {walkInFamilyMembers.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleSelectWalkInPerson("self")}
                                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${selectedWalkInMemberKey === "self"
                                            ? "border-brand-500 bg-brand-500 text-white"
                                            : "border-gray-200 bg-white text-gray-700 hover:border-brand-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                                          }`}
                                      >
                                        {primaryWalkInPatient.name} (Self)
                                      </button>
                                      {walkInFamilyMembers.map((member) => (
                                        <button
                                          key={member.id}
                                          type="button"
                                          onClick={() => handleSelectWalkInPerson(String(member.id))}
                                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${selectedWalkInMemberKey === String(member.id)
                                              ? "border-brand-500 bg-brand-500 text-white"
                                              : "border-gray-200 bg-white text-gray-700 hover:border-brand-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                                            }`}
                                        >
                                          {member.name} ({member.relation || "Family"})
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                              {availabilityData?.today && (
                                <div className="ml-auto text-[11px] text-gray-500 dark:text-gray-400">
                                  Schedule Date: <span className="font-medium text-gray-700 dark:text-gray-200">{availabilityData.today}</span>

                                  {/* Inline Add Family Member Form */}
                                  {showAddFamilyForm && (
                                    <div className="mt-2 rounded-xl border border-brand-200 bg-white p-4 shadow-xs dark:border-gray-700 dark:bg-gray-900">
                                      <h5 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-200">
                                        Add Family Member (Same Phone Number)
                                      </h5>
                                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                        <div>
                                          <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                            Relation <span className="text-red-500">*</span>
                                          </label>
                                          <select
                                            value={familyMemberRelation}
                                            onChange={(e) => setFamilyMemberRelation(e.target.value)}
                                            className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                                          >
                                            <option value="">Select Relation</option>
                                            {(relationshipOptions.length > 0
                                              ? relationshipOptions
                                              : ["Spouse", "Son", "Daughter", "Child", "Father", "Mother", "Sibling", "Guardian", "Other"]
                                            ).map((rel) => (
                                              <option key={rel} value={rel}>
                                                {rel}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                        <div>
                                          <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                            Family Member Name <span className="text-red-500">*</span>
                                          </label>
                                          <input
                                            type="text"
                                            value={familyMemberName}
                                            onChange={(e) => setFamilyMemberName(e.target.value)}
                                            placeholder="Enter full name"
                                            className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                                          />
                                        </div>
                                        <div>
                                          <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                            Date of Birth <span className="text-red-500">*</span>
                                          </label>
                                          <input
                                            type="date"
                                            max="9999-12-31"
                                            value={familyMemberDob}
                                            onChange={(e) => setFamilyMemberDob(e.target.value)}
                                            className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                                          />
                                        </div>
                                        <div>
                                          <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                            Phone Number (Same as Primary)
                                          </label>
                                          <input
                                            type="text"
                                            readOnly
                                            value={primaryWalkInPatient?.mobile || walkInRegForm.mobile || walkInPhone}
                                            className="h-10 w-full rounded-lg border border-gray-200 bg-gray-100 px-3 font-mono text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-300"
                                          />
                                        </div>
                                      </div>
                                      <div className="mt-3 flex justify-end gap-2">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setShowAddFamilyForm(false);
                                            setFamilyMemberName("");
                                            setFamilyMemberRelation("");
                                            setFamilyMemberDob("");
                                          }}
                                          className="h-9 rounded-lg border border-gray-300 px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="button"
                                          disabled={addingFamilyMember}
                                          onClick={() => void handleAddWalkInFamilyMember()}
                                          className="h-9 rounded-lg bg-brand-500 px-4 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 transition"
                                        >
                                          {addingFamilyMember ? "Saving..." : "Save & Select Member"}
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>

                {/* Department Grid Section */}
                              <div className="space-y-3">
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                  <div className="flex items-center gap-2">
                                    <h4 className="text-sm font-semibold text-gray-800 dark:text-white">
                                      1. Select Department <span className="text-red-500">*</span>
                                    </h4>
                                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                                      {availableDepartments.length} {availableDepartments.length === 1 ? "department" : "departments"}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={deptSearch}
                                      onChange={(e) => setDeptSearch(e.target.value)}
                                      placeholder="Search departments..."
                                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-800 placeholder:text-gray-400 focus:border-brand-400 focus:outline-hidden dark:border-gray-700 dark:bg-gray-800 dark:text-white sm:w-56"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void loadAvailability()}
                                      disabled={availabilityLoading}
                                      title="Refresh availability"
                                      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                                    >
                                      <svg className={`h-3.5 w-3.5 ${availabilityLoading ? "animate-spin" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                      </svg>
                                      Refresh
                                    </button>
                                  </div>
                                </div>

                                {availabilityError ? (
                                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
                                    {availabilityError}
                                  </div>
                                ) : availabilityLoading && !availabilityData ? (
                                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                    {Array.from({ length: 6 }).map((_, idx) => (
                                      <div key={idx} className="h-24 animate-pulse rounded-xl border border-gray-200 bg-gray-100/70 dark:border-gray-800 dark:bg-gray-800/60" />
                                    ))}
                                  </div>
                                ) : availableDepartments.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 py-6 text-center text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-800/30 dark:text-gray-400">
                                    No departments have available doctors right now.
                                  </div>
                                ) : filteredDepartments.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 py-6 text-center text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-800/30 dark:text-gray-400">
                                    No available departments match your search.
                                  </div>
                                ) : (
                                  <div className="grid max-h-56 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                                    {filteredDepartments.map((dept) => {
                                      const isSelected = walkInDept === dept.name;
                                      return (
                                        <button
                                          key={dept.name}
                                          type="button"
                                          onClick={() => {
                                            if (walkInDept !== dept.name) {
                                              setWalkInDept(dept.name);
                                              setWalkInDoctor("");
                                            }
                                          }}
                                          className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${isSelected
                                            ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-500/20 dark:border-brand-400 dark:bg-brand-500/15"
                                            : dept.isAvailable
                                              ? "border-gray-200 bg-white hover:border-brand-300 hover:bg-gray-50/70 dark:border-gray-800 dark:bg-gray-800/50 dark:hover:border-gray-700"
                                              : "border-gray-200/80 bg-gray-50/80 opacity-80 hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900/60"
                                            }`}
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-2">
                                              <span
                                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isSelected
                                                  ? "bg-brand-500 text-white"
                                                  : dept.isAvailable
                                                    ? "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400"
                                                    : "bg-gray-200/70 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                                                  }`}
                                              >
                                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                                                </svg>
                                              </span>
                                              <div className="min-w-0">
                                                <div className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                                                  {dept.name}
                                                </div>
                                                {dept.code && (
                                                  <div className="truncate text-[11px] text-gray-400 dark:text-gray-500">
                                                    {dept.code}
                                                  </div>
                                                )}
                                              </div>
                                            </div>
                                            <span
                                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${dept.isAvailable
                                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                                : "bg-gray-200/80 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                                }`}
                                            >
                                              {dept.isAvailable ? "Available" : "Unavailable"}
                                            </span>
                                          </div>

                                          <div className="mt-2.5 grid grid-cols-3 gap-1 border-t border-gray-100 pt-2 text-[11px] dark:border-gray-800">
                                            <div>
                                              <span className="block text-gray-400 dark:text-gray-500">Doctors</span>
                                              <span className="font-semibold text-gray-800 dark:text-gray-200">{dept.totalDoctors}</span>
                                            </div>
                                            <div>
                                              <span className="block text-gray-400 dark:text-gray-500">Available</span>
                                              <span className={`font-semibold ${dept.availableDoctors > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-gray-500"}`}>
                                                {dept.availableDoctors}
                                              </span>
                                            </div>
                                            <div>
                                              <span className="block text-gray-400 dark:text-gray-500">Waiting</span>
                                              <span className="font-semibold text-amber-600 dark:text-amber-400">{dept.patientsWaiting}</span>
                                            </div>
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Doctor Availability Table */}
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <h4 className="text-sm font-semibold text-gray-800 dark:text-white">
                                    2. Select Doctor {walkInDept ? `— ${walkInDept}` : ""} <span className="text-red-500">*</span>
                                  </h4>
                                  {selectedDeptSummary && (
                                    <span className="text-xs text-gray-500 dark:text-gray-400">
                                      {selectedDeptSummary.availableDoctors} of {selectedDeptSummary.totalDoctors} available
                                    </span>
                                  )}
                                </div>

                                {selectedDeptSummary ? (
                                  <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                                    <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
                                      <thead className="bg-gray-50 dark:bg-gray-800/80">
                                        <tr>
                                          <th className="px-3.5 py-2.5 text-left font-medium text-gray-600 dark:text-gray-300">Doctor Name</th>
                                          <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Total Appts</th>
                                          <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Checked-in</th>
                                          <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Walked-out</th>
                                          <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Remaining Appts</th>
                                          <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Patients Waiting</th>
                                          <th className="px-3.5 py-2.5 text-right font-medium text-gray-600 dark:text-gray-300">Availability Status</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-gray-900">
                                        {selectedDeptSummary.doctors.map((doc) => {
                                          const isSelectable = doc.availabilityStatus === "Available";
                                          const isDocSelected = walkInDoctor === doc.name;
                                          return (
                                            <tr
                                              key={doc.name}
                                              onClick={() => {
                                                if (isSelectable) setWalkInDoctor(doc.name);
                                              }}
                                              className={`transition ${isSelectable
                                                ? isDocSelected
                                                  ? "cursor-pointer bg-brand-50/80 dark:bg-brand-500/15"
                                                  : "cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/60"
                                                : "cursor-not-allowed bg-gray-50/50 opacity-65 dark:bg-gray-900/40"
                                                }`}
                                            >
                                              <td className="px-3.5 py-2.5 font-medium text-gray-900 dark:text-white">
                                                <div className="flex items-center gap-2.5">
                                                  <input
                                                    type="radio"
                                                    name="walkInDoctor"
                                                    disabled={!isSelectable}
                                                    checked={isDocSelected}
                                                    onChange={() => {
                                                      if (isSelectable) setWalkInDoctor(doc.name);
                                                    }}
                                                    className="h-4 w-4 border-gray-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40"
                                                  />
                                                  <div className="min-w-0">
                                                    <div className="truncate font-semibold">{doc.name}</div>
                                                    {(doc.specialization || doc.scheduleWindow) && (
                                                      <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
                                                        {[doc.specialization, doc.scheduleWindow].filter(Boolean).join(" · ")}
                                                      </div>
                                                    )}
                                                  </div>
                                                </div>
                                              </td>
                                              <td className="px-3 py-2.5 text-center text-gray-700 dark:text-gray-300">{doc.totalAppointments}</td>
                                              <td className="px-3 py-2.5 text-center text-gray-700 dark:text-gray-300">{doc.checkedIn}</td>
                                              <td className="px-3 py-2.5 text-center text-gray-700 dark:text-gray-300">{doc.walkedOut}</td>
                                              <td className="px-3 py-2.5 text-center font-semibold text-gray-800 dark:text-gray-200">
                                                {doc.remainingAppointments !== null ? doc.remainingAppointments : "Open"}
                                              </td>
                                              <td className="px-3 py-2.5 text-center font-semibold text-amber-600 dark:text-amber-400">
                                                {doc.patientsWaiting}
                                              </td>
                                              <td className="px-3.5 py-2.5 text-right">
                                                <span
                                                  title={doc.availabilityReason}
                                                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${doc.availabilityStatus === "Available"
                                                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                                    : doc.availabilityStatus === "Full"
                                                      ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                                                      : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                                    }`}
                                                >
                                                  {doc.availabilityStatus}
                                                </span>
                                                {doc.availabilityStatus !== "Available" && (
                                                  <div className="mt-0.5 text-[10px] text-gray-400 dark:text-gray-500">
                                                    {doc.availabilityReason}
                                                  </div>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                        {selectedDeptSummary.doctors.length === 0 && (
                                          <tr>
                                            <td colSpan={7} className="px-4 py-6 text-center text-gray-500 dark:text-gray-400">
                                              No doctors configured for this department.
                                            </td>
                                          </tr>
                                        )}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 py-4 text-center text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-800/30 dark:text-gray-400">
                                    Select a department card above to view doctor availability.
                                  </div>
                                )}
                              </div>

                              {/* Consultation Type & Fee */}
                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Consultation Type</label>
                                  <select
                                    value={walkInConsultationType}
                                    onChange={(e) => setWalkInConsultationType(e.target.value)}
                                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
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
                                  <div className="flex h-11 items-center rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm font-bold text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white">
                                    {!walkInDoctor
                                      ? "Select a doctor"
                                      : walkInResolvedFee !== null
                                        ? formatCurrency(walkInResolvedFee)
                                        : "No fee configured for today"}
                                  </div>
                                </div>
                              </div>

                              {/* Attendant Information */}
                              <div className="border-t border-gray-100 pt-4 dark:border-gray-800">
                                <h4 className="mb-2.5 text-sm font-semibold text-gray-800 dark:text-white">Attendant Information</h4>
                                <div className="mb-3 text-sm text-gray-600 dark:text-gray-300">
                                  Is an attendant accompanying the patient?
                                  <div className="mt-2 flex items-center gap-4">
                                    <label className="flex cursor-pointer items-center gap-2">
                                      <input type="radio" name="walkInHasAttendant" value="yes" checked={walkInHasAttendant === "yes"} onChange={(e) => setWalkInHasAttendant(e.target.value as "yes" | "no" | "")} className="h-4 w-4 text-brand-600 focus:ring-brand-500" /> Yes
                                    </label>
                                    <label className="flex cursor-pointer items-center gap-2">
                                      <input type="radio" name="walkInHasAttendant" value="no" checked={walkInHasAttendant === "no"} onChange={(e) => setWalkInHasAttendant(e.target.value as "yes" | "no" | "")} className="h-4 w-4 text-brand-600 focus:ring-brand-500" /> No
                                    </label>
                                  </div>
                                </div>
                                {walkInHasAttendant === "yes" && (
                                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Attendant Name <span className="text-red-500">*</span></label>
                                      <input type="text" value={walkInAttendantName} onChange={(e) => setWalkInAttendantName(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 px-4 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white" />
                                    </div>
                                    <div>
                                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Phone Number <span className="text-red-500">*</span></label>
                                      <PhoneInputField value={walkInAttendantPhone} onChange={setWalkInAttendantPhone} required />
                                    </div>
                                    <div>
                                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Gender <span className="text-red-500">*</span></label>
                                      <select value={walkInAttendantGender} onChange={(e) => setWalkInAttendantGender(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white">
                                        <option value="">Select</option>
                                        <option value="Male">Male</option>
                                        <option value="Female">Female</option>
                                        <option value="Other">Other</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Relation <span className="text-red-500">*</span></label>
                                      <select value={walkInAttendantRelation} onChange={(e) => setWalkInAttendantRelation(e.target.value)} required className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white">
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

              {/* Sticky Action Footer */}
                          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/90 px-6 py-3.5 dark:border-gray-800 dark:bg-gray-900">
                            <div className="text-xs text-gray-600 dark:text-gray-300">
                              {walkInDept && walkInDoctor ? (
                                <span>
                                  Selected: <strong className="text-gray-900 dark:text-white">{walkInDept}</strong> · <strong className="text-brand-600 dark:text-brand-400">{walkInDoctor}</strong>
                                </span>
                              ) : (
                                <span>Select a department and an available doctor to proceed</span>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowWalkInModal(false);
                                  setWalkInStep("phone");
                                  setWalkInPhone("");
                                  setWalkInError("");
                                  setDeptSearch("");
                                }}
                                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={walkInSubmitting || !walkInDept || !walkInDoctor}
                                className="rounded-lg bg-brand-500 px-6 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
                              >
                                {walkInSubmitting ? "Checking in..." : "Check-in"}
                              </button>
                            </div>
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
                            <div className="mt-6 flex flex-wrap gap-2.5 justify-end">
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
                                  if (walkInFamilyMembers.length > 0) {
                                    handleSelectWalkInPerson(String(walkInFamilyMembers[0].id));
                                  } else {
                                    setShowAddFamilyForm(true);
                                  }
                                  setWalkInStep(targetStep);
                                }}
                                className="rounded-lg border border-brand-300 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-950/40 dark:text-brand-300 transition"
                              >
                                {walkInFamilyMembers.length > 0
                                  ? "Select / Add Family Member"
                                  : "+ Check-in Family Member"}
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


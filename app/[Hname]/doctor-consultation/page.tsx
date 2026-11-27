"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { useParams } from "next/navigation";
import { PrescriptionTable } from "./prescription-table";
import { MultiSelectDropdown } from "./_components/multi-select-dropdown";
import { ScreeningImagingTable } from "./_components/screening-imaging-table";
import { DoctorTreatmentNoteGroup } from "./_components/doctor-treatment-note-group";
import { CarePlanTable } from "./_components/care-plan-table";
import {
  type AppointmentHistoryRow,
  calculateAge,
  type ConsultationRow,
  DEFAULT_FORM_VALUES,
  DETAIL_TABS,
  type DetailTab,
  display,
  formatDisplayDate,
  formatDisplayTime,
  type IcdEntity,
  isVitalsCompleted,
  loadDoctorProfile,
  patientName,
  type PatientType,
  type QueueTab,
  text,
  type VitalsRow,
} from "./types";
import { getCurrentUser, getCurrentUserRole } from "../../actions/user";
import { useHospitalTimezone } from "../../../components/context/HospitalTimezoneContext";
import {
  createFormRow,
  fetchAppointments,
  fetchFormRows,
  fetchIcdEntity,
  fetchVitals,
  type FormFieldPayload,
  lookupIcdCode,
  searchIcd11,
  updateAppointment,
  updateFormRow,
} from "@/lib/api";

function doctorMatches(doc1?: string | null, doc2?: string | null): boolean {
  if (!doc2 || doc2.toLowerCase() === "all" || doc2.trim() === "") return true;
  if (!doc1) return false;
  const clean = (s: string) => s.toLowerCase().replace(/^dr\.?\s*/, "").trim();
  const c1 = clean(doc1);
  const c2 = clean(doc2);
  return c1 === c2 || c1.includes(c2) || c2.includes(c1);
}

export default function DoctorConsultationPage() {
  const params = useParams();
  const hname = params?.Hname as string;

  // Hospital-timezone-aware "today" — fixes UTC vs local date mismatch
  const { todayDate: todayDateFromCtx } = useHospitalTimezone();
  // Use a ref so loadData (which is called in a useEffect) always reads the latest value
  const todayDateRef = useRef(todayDateFromCtx);
  useEffect(() => { todayDateRef.current = todayDateFromCtx; }, [todayDateFromCtx]);

  const [queueTab, setQueueTab] = useState<QueueTab>("Upcoming");
  const [detailTab, setDetailTab] = useState<DetailTab>("Patient Details");
  const [doctorsList, setDoctorsList] = useState<{ name: string }[]>([]);
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [userRole, setUserRole] = useState("");
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);

  const [vitalsRows, setVitalsRows] = useState<VitalsRow[]>([]);
  const [consultationRows, setConsultationRows] = useState<ConsultationRow[]>([]);
  const [selectedPatientRow, setSelectedPatientRow] = useState<VitalsRow | null>(null);
  const [historyRows, setHistoryRows] = useState<AppointmentHistoryRow[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<"Draft" | "Completed" | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  useEffect(() => {
    if (!successMessage) return;
    const timer = setTimeout(() => {
      setSuccessMessage("");
    }, 4000);
    return () => clearTimeout(timer);
  }, [successMessage]);

  const [icdQuery, setIcdQuery] = useState("");
  const [icdResults, setIcdResults] = useState<IcdEntity[]>([]);
  const [isIcdSearching, setIsIcdSearching] = useState(false);
  const [showIcdDropdown, setShowIcdDropdown] = useState(false);
  const [symptomOptions, setSymptomOptions] = useState<string[]>([]);
  const [allergyOptions, setAllergyOptions] = useState<string[]>([]);

  const [editingRecordId, setEditingRecordId] = useState<number | null>(null);
  const [patientType, setPatientType] = useState<PatientType>("OP");
  const [formValues, setFormValues] = useState<Record<string, string>>(DEFAULT_FORM_VALUES);

  const handleSignatureUpload = (file: File | null) => {
    if (!file) {
      updateFormValue("attenderSignature", "");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      updateFormValue("attenderSignature", result);
    };
    reader.readAsDataURL(file);
  };

  // Fetch doctors and auto-select on mount
  useEffect(() => {
    async function initPage() {
      if (!hname) return;
      try {
        const [user, role] = await Promise.all([getCurrentUser(hname), getCurrentUserRole(hname)]);
        if (role) {
          setUserRole(role);
        }

        const docRows = await fetchFormRows<Record<string, unknown>>(hname, "consultant_doctor_master");
        const docs = docRows.map((r) => ({
          name: String(r.doctor_consultant_name || r.doctorConsultantName || r.consultant_doctor_name || r.name || ""),
        })).filter((r) => r.name);
        setDoctorsList(docs);

        if (role && role.toLowerCase() !== "admin" && user) {
          const profile = await loadDoctorProfile(hname, user);
          if (profile) {
            const fullName = `${profile.first_name} ${profile.last_name}`.trim();
            const matchedDoc = docs.find((d) => {
              const dName = d.name.toLowerCase();
              return dName === fullName.toLowerCase() || dName.includes(fullName.toLowerCase()) || fullName.toLowerCase().includes(dName);
            });
            if (matchedDoc) {
              setSelectedDoctor(matchedDoc.name);
            }
          }
        }
      } catch (err) {
        console.error("Failed to load initial page data", err);
      }
    }
    void initPage();
  }, [hname]);

  // Fetch symptoms on mount
  useEffect(() => {
    async function fetchSymptoms() {
      if (!hname) return;
      try {
        const rows = await fetchFormRows<Record<string, unknown>>(hname, "symptoms_master");
        const options = rows
          .map((r) => String(r.description || ""))
          .filter(Boolean);
        setSymptomOptions(options);
      } catch (err) {
        console.error("Failed to load symptoms", err);
      }
    }
    void fetchSymptoms();
  }, [hname]);

  // Fetch allergies on mount
  useEffect(() => {
    async function fetchAllergies() {
      if (!hname) return;
      try {
        const rows = await fetchFormRows<Record<string, unknown>>(hname, "allergy_master");
        const options = rows
          .map((r) => String(r.description || ""))
          .filter(Boolean);
        setAllergyOptions(options);
      } catch (err) {
        console.error("Failed to load allergies", err);
      }
    }
    void fetchAllergies();
  }, [hname]);

  const loadData = async () => {
    if (!hname) return;
    setIsLoading(true);
    setErrorMessage("");
    try {
      const todayDate = todayDateRef.current; // timezone-aware YYYY-MM-DD
      const [vRows, cRows] = await Promise.all([
        fetchVitals<VitalsRow>(hname, { doctor: selectedDoctor || "all", date: todayDate }),
        fetchFormRows<ConsultationRow>(hname, "doctor_consultation_entry"),
      ]);

      setVitalsRows(vRows);
      setConsultationRows(cRows);
    } catch {
      setErrorMessage("Failed to load records.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hname, selectedDoctor, todayDateFromCtx]);

  useEffect(() => {
    async function loadHistory() {
      if (!selectedPatientRow) { setHistoryRows([]); return; }
      useEffect(() => {
        async function loadHistory() {
          if (!selectedPatientRow) { setHistoryRows([]); return; }

          const rawPid = text(selectedPatientRow, ["appointment_patient_id", "registration_id", "registration_patient_id", "patient_id"]);
          const pName = patientName(selectedPatientRow);
          const patientId = rawPid && rawPid.toLowerCase() !== pName.toLowerCase() ? rawPid : "";
          const rawPid = text(selectedPatientRow, ["appointment_patient_id", "registration_id", "registration_patient_id", "patient_id", "appt_patient_id"]);
          const pName = patientName(selectedPatientRow) || text(selectedPatientRow, ["patientDetails", "patient_details", "appt_patient_name"]);
          const pPhone = text(selectedPatientRow, ["patient_phone", "mobile", "appt_patient_phone", "phone"]);
          const rawPid = text(selectedPatientRow, ["appointment_patient_id", "registration_id", "registration_patient_id", "patient_id", "appt_patient_id"]);
          const pName = patientName(selectedPatientRow) || text(selectedPatientRow, ["patientDetails", "patient_details", "appt_patient_name"]);
          const pPhone = text(selectedPatientRow, ["patient_phone", "mobile", "appt_patient_phone", "phone"]);

          if (!patientId) { setHistoryRows([]); return; }
          const queryKey = (rawPid && rawPid.toLowerCase() !== pName.toLowerCase()) ? rawPid : (pPhone || pName);
          const queryKey = (rawPid && rawPid.toLowerCase() !== pName.toLowerCase()) ? rawPid : (pPhone || pName);

          if (!queryKey) { setHistoryRows([]); return; }
          setIsHistoryLoading(true);
          try {
            const data = await fetchAppointments<AppointmentHistoryRow>(hname, { patientId });
            const data = await fetchAppointments<AppointmentHistoryRow>(hname, {
              patientId: queryKey,
              patientName: pName || undefined,
            });
            setHistoryRows(data.rows ?? []);
          } catch (err) {
            setHistoryRows([]);
            setErrorMessage(err instanceof Error ? err.message : "Failed to load patient history.");
          } finally {
            setIsHistoryLoading(false);
            if (!queryKey) { setHistoryRows([]); return; }
            setIsHistoryLoading(true);
            try {
              const data = await fetchAppointments<AppointmentHistoryRow>(hname, {
                patientId: queryKey,
                patientName: pName || undefined,
              });
              setHistoryRows(data.rows ?? []);
            } catch (err) {
              setHistoryRows([]);
              setErrorMessage(err instanceof Error ? err.message : "Failed to load patient history.");
            } finally {
              setIsHistoryLoading(false);
            }
          }
        }
        void loadHistory();
      }, [hname, selectedPatientRow]);
      void loadHistory();
    }, [hname, selectedPatientRow]);

  // Upcoming = only patients who have completed vitals and are not completed, sorted by time
  // Upcoming patients who haven't completed consultation yet, sorted by time
  const upcomingRows = useMemo(() => {
    return [...vitalsRows]
      .filter((row) => {
        if (!isVitalsCompleted(row)) return false;
        // Upcoming patients who haven't completed consultation yet, sorted by time
        const upcomingRows = useMemo(() => {
          return [...vitalsRows]
            .filter((row) => {
              if (!isVitalsCompleted(row)) return false;

              const apptStatus = text(row, ["appointment_status"]);
              if (apptStatus === "Completed" || apptStatus === "Conslt") return false;
              const apptStatus = text(row, ["appointment_status"]);
              if (apptStatus === "Completed" || apptStatus === "Conslt") return false;

              const vToken = text(row, ["appointment_id"]);
              const vName = patientName(row);
              const vPid = text(row, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
              const vVitalsId = text(row, ["vitals_id"]);
              const vDisplayId = text(row, ["appointment_id_display"]);
              const vToken = text(row, ["appointment_id"]);
              const vName = patientName(row);
              const vPid = text(row, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
              const vVitalsId = text(row, ["vitals_id"]);
              const vDisplayId = text(row, ["appointment_id_display"]);

              // Check if THIS specific appointment has already been completed or drafted in consultationRows
              const hasConsultationRecord = consultationRows.some((c) => {
                const status = text(c, ["status"]);
                if (status !== "Completed" && status !== "Draft") return false;
                const status = text(c, ["status"]).toLowerCase();
                if (status !== "completed" && status !== "draft" && status !== "conslt") return false;
                const cToken = text(c, ["tokenNumber", "token_number"]);
                // Check if THIS specific appointment has already been completed or drafted in consultationRows
                const hasConsultationRecord = consultationRows.some((c) => {
                  const st = text(c, ["status"]).toLowerCase();
                  if (st !== "completed" && st !== "draft" && st !== "conslt") return false;
                  const cToken = text(c, ["tokenNumber", "token_number"]);
                  const cName = text(c, ["patientDetails", "patient_details"]);
                  const cPid = text(c, ["patient_id", "registration_patient_id"]);
                  const cVitalsId = text(c, ["vitals_id"]);

                  if (vToken && cToken && String(vToken) === String(cToken)) return true;
                  if (vDisplayId && cToken && String(vDisplayId) === String(cToken)) return true;
                  if (vVitalsId && cVitalsId && String(vVitalsId) === String(cVitalsId)) return true;
                  if (vPid && cPid && String(vPid).toLowerCase() === String(cPid).toLowerCase()) return true;
                  if (vName && cName && String(vName).toLowerCase() === String(cName).toLowerCase()) return true;

                  return false;
                });

                return !hasConsultationRecord;
                if (hasConsultationRecord) return false;

                const rowDoc = text(row, ["doctor"]);
                if (selectedDoctor && rowDoc && !doctorMatches(rowDoc, selectedDoctor)) {
                  return false;
                }

                return true;
              })
                .sort((a, b) => {
                  const timeA = text(a, ["appointment_time"]);
                  const timeB = text(b, ["appointment_time"]);
                  if (!timeA && !timeB) return 0;
                  if (!timeA) return 1;
                  if (!timeB) return -1;
                  return timeA.localeCompare(timeB);
                });
            }, [vitalsRows, consultationRows]);
        }, [vitalsRows, consultationRows, selectedDoctor]);

        const draftRows = useMemo(() => {
          let rows = consultationRows.filter(r => text(r, ["status"]) === "Draft");
          if (selectedDoctor) rows = rows.filter(r => text(r, ["doctor"]) === selectedDoctor);
          let rows = consultationRows.filter(r => text(r, ["status"]).toLowerCase() === "draft");
          if (selectedDoctor) {
            rows = rows.filter(r => {
              const doc = text(r, ["doctor", "dutyDoctorName", "duty_doctor_name", "consultantDoctor", "consultant_doctor"]);
              return doctorMatches(doc, selectedDoctor);
            });
          }
          return rows;
        }, [consultationRows, selectedDoctor]);
        const draftRows = useMemo(() => {
          let rows = consultationRows.filter(r => text(r, ["status"]).toLowerCase() === "draft");
          if (selectedDoctor) {
            rows = rows.filter(r => {
              const doc = text(r, ["doctor", "dutyDoctorName", "duty_doctor_name", "consultantDoctor", "consultant_doctor"]);
              return doctorMatches(doc, selectedDoctor);
            });
          }
          return rows;
        }, [consultationRows, selectedDoctor]);

        const completedRows = useMemo(() => {
          let rows = consultationRows.filter(r => text(r, ["status"]) === "Completed");
          if (selectedDoctor) rows = rows.filter(r => text(r, ["doctor"]) === selectedDoctor);
          let rows = consultationRows.filter(r => {
            const st = text(r, ["status"]).toLowerCase();
            return st === "completed" || st === "conslt";
          });
          if (selectedDoctor) {
            rows = rows.filter(r => {
              const doc = text(r, ["doctor", "dutyDoctorName", "duty_doctor_name", "consultantDoctor", "consultant_doctor"]);
              return doctorMatches(doc, selectedDoctor);
              const completedRows = useMemo(() => {
                let rows = consultationRows.filter(r => {
                  const st = text(r, ["status"]).toLowerCase();
                  return st === "completed" || st === "conslt";
                });
              }
  return rows;
            }, [consultationRows, selectedDoctor]);
            if (selectedDoctor) {
              rows = rows.filter(r => {
                const doc = text(r, ["doctor", "dutyDoctorName", "duty_doctor_name", "consultantDoctor", "consultant_doctor"]);
                return doctorMatches(doc, selectedDoctor);
              });
            }
            return rows;
          }, [consultationRows, selectedDoctor]);

        const handleVitalsClick = (row: VitalsRow) => {
          setSelectedPatientRow(row);
          setDetailTab("Patient Details");
          setEditingRecordId(null);
          setPatientType("OP");
          setFormValues({ ...DEFAULT_FORM_VALUES, tokenNumber: text(row, ["appointment_id"]), patientDetails: patientName(row) });
          setErrorMessage("");
          setSuccessMessage("");
          // Auto-select doctor for patient in admin side
          const docName = text(row, ["doctor"]);
          if (docName && userRole.toLowerCase() === "admin") {
            setSelectedDoctor(docName);
          }
        };

        const handleConsultationClick = (row: ConsultationRow) => {
          const tokenNumber = text(row, ["tokenNumber", "token_number"]);
          const selectedName = text(row, ["patientDetails", "patient_details"]);
          const matchedPatient = vitalsRows.find(vr =>
            (tokenNumber && text(vr, ["appointment_id"]) === tokenNumber) ||
            (selectedName && patientName(vr) === selectedName)
          );
          setPatientType(text(row, ["patientType", "patient_type"]) === "IP" ? "IP" : "OP");
          setSelectedPatientRow(matchedPatient ?? { appointment_id: tokenNumber, appointment_patient_name: selectedName });
          setSelectedPatientRow(
            matchedPatient ?? {
              ...row,
              appointment_id: tokenNumber,
              appointment_patient_name: selectedName,
              patient_details: selectedName,
            },
          );
          setDetailTab("Consultation Form");
          setEditingRecordId(row.id ? Number(row.id) : null);
          // Auto-select doctor for patient in admin side
          const docName = text(row, ["doctor", "dutyDoctorName", "duty_doctor_name"]);
          const docName = text(row, ["doctor", "dutyDoctorName", "duty_doctor_name", "consultantDoctor", "consultant_doctor"]);
          if (docName && (userRole.toLowerCase() === "admin" || !selectedDoctor)) {
            setSelectedDoctor(docName);
          }
          setFormValues({
            ...DEFAULT_FORM_VALUES,
            tokenNumber,
            patientDetails: selectedName,
            allergies: text(row, ["allergies"]) || "No",
            allergiesDetail: text(row, ["allergiesDetail", "allergies_detail"]) || "[]",
            presentIllness: text(row, ["presentIllness", "present_illness"]),
            patientPastHistory: text(row, ["patientPastHistory", "patient_past_history"]),
            provisionalDiagnosis: text(row, ["provisionalDiagnosis", "provisional_diagnosis"]),
            symptoms: text(row, ["symptoms"]) || "[]",
            diagnosisName: text(row, ["diagnosisName", "diagnosis_name"]),
            labInvestigations: text(row, ["labInvestigations", "lab_investigations"]),
            screeningImaging: text(row, ["screeningImaging", "screening_imaging"]) || "[]",
            treatment: text(row, ["treatment"]) || "",
            treatmentDoctors: text(row, ["treatmentDoctors", "treatment_notes", "treatment_doctors"]) || "[]",
            remarks: text(row, ["remarks"]),
            instructions: text(row, ["instructions"]),
            nextVisitDate: text(row, ["nextVisitDate", "next_visit_date", "followUpDays", "follow_up_days"]),
            followUpDays: text(row, ["followUpDays", "follow_up_days"]),
            patientOutcome: text(row, ["patientOutcome", "patient_outcome"]),
            patientOutcomeNotes: text(row, ["patientOutcomeNotes", "patient_outcome_notes"]) || "",
            disposition: text(row, ["disposition"]),
            referralDetails: text(row, ["referralDetails", "referral_details"]) || "",
            referralDateTime: text(row, ["referralDateTime", "referral_date_time"]) || "",
            dutyDoctorName: text(row, ["dutyDoctorName", "duty_doctor_name"]) || "",
            medicalOfficer: text(row, ["medicalOfficer", "medical_officer"]) || "",
            attenderSignature: text(row, ["attenderSignature", "attender_signature"]) || "",
            recordsHandledOverBy: text(row, ["recordsHandledOverBy", "records_handed_over_by"]) || "",
            consultationAmount: text(row, ["consultationAmount", "consultation_amount"]),
            prescriptionData: text(row, ["prescriptionData", "prescription_data"]),
            prescriptionNotes: text(row, ["prescriptionNotes", "prescription_notes"]) || "",
            sended: text(row, ["sended"]),
            carePlans: text(row, ["carePlans", "care_plans"]) || "[]",
          });
          setErrorMessage("");
          setSuccessMessage("");
        };

        // Auto-select first/next patient when list loads or updates and no patient is selected
        useEffect(() => {
          if (isLoading) return;
          if (queueTab === "Upcoming" && upcomingRows.length > 0) {
            const isCurrentlySelected =
              selectedPatientRow &&
              upcomingRows.some(
                (r) =>
                  (r.vitals_id && text(selectedPatientRow, ["vitals_id"]) === String(r.vitals_id)) ||
                  (r.appointment_id && text(selectedPatientRow, ["appointment_id"]) === String(r.appointment_id)) ||
                  (patientName(selectedPatientRow) && patientName(selectedPatientRow) === patientName(r))
              );
            if (!isCurrentlySelected) {
              const firstRow = upcomingRows[0];
              const t = window.setTimeout(() => handleVitalsClick(firstRow), 0);
              return () => window.clearTimeout(t);
            }
          } else if (queueTab === "Draft" && draftRows.length > 0) {
            const isCurrentlySelected =
              editingRecordId && draftRows.some((r) => Number(r.id) === Number(editingRecordId));
            if (!isCurrentlySelected && !selectedPatientRow) {
              const firstDraft = draftRows[0];
              const t = window.setTimeout(() => handleConsultationClick(firstDraft), 0);
              return () => window.clearTimeout(t);
            }
          }
        }, [upcomingRows, draftRows, queueTab, isLoading]);

        const patientDetailFields = useMemo(() => {
          if (!selectedPatientRow) return [];
          const rawPid = text(selectedPatientRow, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
          const pName = patientName(selectedPatientRow);
          const pid = (rawPid.toLowerCase() === pName.toLowerCase()) ? "" : rawPid;
          return [
            ["Patient ID", pid],
            ["Patient Name", pName],
            ["Contact Number", text(selectedPatientRow, ["registration_mobile", "mobile", "patient_phone"])],
            ["Date of Birth", formatDisplayDate(text(selectedPatientRow, ["registration_dob", "dob"]))],
            ["Age", (() => {
              const rawAge = text(selectedPatientRow, ["registration_age", "age", "vitals_age"]);
              const dobVal = text(selectedPatientRow, ["registration_dob", "dob"]);
              const calcAge = rawAge || (dobVal ? (calculateAge(dobVal) !== null ? String(calculateAge(dobVal)) : "") : "");
              return calcAge ? `${calcAge} Yrs` : "";
            })()],
            ["Gender", text(selectedPatientRow, ["registration_gender", "gender"])],
            ["Address", text(selectedPatientRow, ["registration_address", "address"])],
            ["City", text(selectedPatientRow, ["registration_city", "city"])],
            ["State", text(selectedPatientRow, ["registration_state", "state"])],
            ["Country", text(selectedPatientRow, ["registration_country", "country"])],
            ["Zip Code", text(selectedPatientRow, ["registration_zip_code", "zip_code"])],
            ["Email", text(selectedPatientRow, ["registration_email", "email"])],
            ["Appointment Number", (() => {
              const num = text(selectedPatientRow, ["appointment_number"]);
              if (!num) return "";
              const pType = text(selectedPatientRow, ["patient_type"]) || (selectedPatientRow?.appointment_id ? "Appointment" : "Walk in");
              const isWalkInPatient = String(pType).toLowerCase() === "walk-in" || String(pType).toLowerCase() === "walk in";
              const apptDate = text(selectedPatientRow, ["appointment_date"]) || todayDateFromCtx;
              const dateCompact = apptDate ? apptDate.slice(0, 10).replace(/-/g, "") : "";
              return isWalkInPatient
                ? (dateCompact ? `WK-${dateCompact}-${String(num).padStart(4, "0")}` : `WK-${String(num).padStart(4, "0")}`)
                : (dateCompact ? `APT-${dateCompact}-${String(num).padStart(4, "0")}` : `APT-${String(num).padStart(4, "0")}`);
            })()],
          ].filter(([, val]) => val !== "");
        }, [selectedPatientRow, todayDateFromCtx]);

        const vitalsDetailFields = useMemo(() => {
          if (!selectedPatientRow) return [];
          const rawAge = text(selectedPatientRow, ["age", "vitals_age", "registration_age"]);
          const dobVal = text(selectedPatientRow, ["dob", "registration_dob"]);
          const computedAge = rawAge || (dobVal ? (calculateAge(dobVal) !== null ? String(calculateAge(dobVal)) : "") : "");
          return [
            ["Age", computedAge ? `${computedAge} Yrs` : ""],
            ["Height (cm)", text(selectedPatientRow, ["height_cm"])],
            ["Weight (kg)", text(selectedPatientRow, ["weight_kg"])],
            ["BMI", text(selectedPatientRow, ["bmi"])],
            ["Temperature (F/C)", text(selectedPatientRow, ["temperature"])],
            ["Pulse Rate (beats/min)", text(selectedPatientRow, ["pulse_rate"])],
            ["Respiratory Rate (breaths/min)", text(selectedPatientRow, ["respiratory_rate"])],
            ["Systolic BP", text(selectedPatientRow, ["systolic_bp"])],
            ["Diastolic BP", text(selectedPatientRow, ["diastolic_bp"])],
            ["SpO2 (%)", text(selectedPatientRow, ["spo2"])],
            ["Blood Sugar", text(selectedPatientRow, ["blood_sugar"])],
            ["Remarks", text(selectedPatientRow, ["remarks"])],
          ];
        }, [selectedPatientRow]);

        const previousHistoryRows = useMemo(() => {
          const currentAppointmentId = selectedPatientRow
            ? text(selectedPatientRow, ["appointment_id", "tokenNumber", "token_number"])
            : "";
          return historyRows
            .filter((row) => !currentAppointmentId || String(row.id ?? "") !== currentAppointmentId)
            .sort((a, b) =>
              `${text(b, ["appointment_date"])} ${text(b, ["appointment_time"])}`.localeCompare(
                `${text(a, ["appointment_date"])} ${text(a, ["appointment_time"])}`
              )
            );
        }, [historyRows, selectedPatientRow]);

        const isConsultationCompleted = useMemo(() => {
          if (queueTab === "Completed") return true;
          const status = text(formValues, ["status"]).toLowerCase();
          if (status === "completed" || status === "conslt") return true;
          if (selectedPatientRow) {
            const rowStatus = text(selectedPatientRow, ["status", "appointment_status"]).toLowerCase();
            if (rowStatus === "completed" || rowStatus === "conslt") return true;
          }
          return false;
        }, [queueTab, formValues.status, selectedPatientRow]);

        const goToNextTab = () => {
          const idx = DETAIL_TABS.indexOf(detailTab);
          if (idx < DETAIL_TABS.length - 1) setDetailTab(DETAIL_TABS[idx + 1]);
        };

        const saveForm = async (status: "Draft" | "Completed", isSended?: boolean) => {
          if (isConsultationCompleted) return;
          setSubmittingAction(status);
          setErrorMessage("");
          setSuccessMessage("");
          try {
            const finalSended = (isSended || status === "Completed") ? "Yes" : formValues.sended;
            const fieldsPayload: FormFieldPayload[] = Object.keys(DEFAULT_FORM_VALUES)
              .filter((k) => !["tokenNumber", "patientDetails", "sended"].includes(k))
              .map((k): FormFieldPayload => ({
                id: k,
                type: k === "carePlans" ? "multiselect" : k === "nextVisitDate" ? "date" : "text",
              }))
              .concat([
                { id: "status", type: "text" },
                { id: "doctor", type: "text" },
                { id: "tokenNumber", type: "text" },
                { id: "patientDetails", type: "text" },
                { id: "patientType", type: "text" },
                { id: "sended", type: "text" },
              ]);

            const valuesPayload = {
              ...formValues,
              status,
              doctor: selectedDoctor,
              patientType,
              sended: finalSended,
            };

            if (editingRecordId) {
              await updateFormRow(hname, "doctor_consultation_entry", {
                id: Number(editingRecordId),
                cardTitle: "Doctor Consultation Entry",
                fields: fieldsPayload,
                values: valuesPayload,
              });
            } else {
              await createFormRow(hname, "doctor_consultation_entry", {
                cardTitle: "Doctor Consultation Entry",
                fields: fieldsPayload,
                values: valuesPayload,
              });
            }

            setSuccessMessage(status === "Completed" ? "Consultation completed successfully." : "Consultation saved as draft.");
            setSelectedPatientRow(null);
            setFormValues({ ...DEFAULT_FORM_VALUES });
            setPatientType("OP");
            setEditingRecordId(null);
            void loadData();

            // If completing, also mark appointment as completed
            if (status === "Completed" && formValues.tokenNumber) {
              try {
                await updateAppointment(hname, {
                  id: formValues.tokenNumber,
                  status: "Conslt",
                });
              } catch (e) {
                console.error("Failed to mark appointment as completed:", e);
              }
            }

            setQueueTab(status === "Draft" ? "Draft" : "Upcoming");
          } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Failed to save.");
          } finally {
            setSubmittingAction(null);
          }
        };

        const handleSendToPharmacy = () => {
          saveForm("Draft", true);
        };

        const updateFormValue = (key: keyof ConsultationRow, value: string) => {
          setFormValues(prev => ({ ...prev, [key]: value }));
        };

        useEffect(() => {
          if (!icdQuery || icdQuery.length < 3) {
            const t = window.setTimeout(() => {
              setIcdResults([]);
              setShowIcdDropdown(false);
            }, 0);
            return () => window.clearTimeout(t);
          }
          const timer = setTimeout(async () => {
            setIsIcdSearching(true);
            try {
              const queryVal = icdQuery.trim();
              // 1. Standard text search
              let entities: IcdEntity[] = await searchIcd11(queryVal);

              // 2. If text search returned nothing, and the query looks like a code (e.g. "1A02"), try exact code lookup
              if (entities.length === 0 && queryVal.length >= 4 && /^[A-Z0-9.]+$/i.test(queryVal)) {
                const codeData = await lookupIcdCode(queryVal).catch(() => null);
                if (codeData?.stemId) {
                  const stemPath = codeData.stemId.replace("http://id.who.int", "");
                  const entityData = await fetchIcdEntity(stemPath).catch(() => null);
                  if (entityData) {
                    const titleText =
                      typeof entityData.title === "object"
                        ? entityData.title?.["@value"]
                        : entityData.title;
                    entities = [{
                      id: codeData.stemId,
                      theCode: codeData.code,
                      title: titleText || "Unknown",
                    }];
                  }
                }
              }

              setIcdResults(entities);
              setShowIcdDropdown(true);
            } catch (err) {
              console.error(err);
            } finally {
              setIsIcdSearching(false);
            }
          }, 400);

          return () => clearTimeout(timer);
        }, [icdQuery]);

        const handleIcdSelect = (entity: IcdEntity) => {
          const tempDiv = document.createElement("div");
          tempDiv.innerHTML = entity.title;
          const cleanTitle = tempDiv.textContent || tempDiv.innerText || "";

          // Sometimes theCode contains multiple codes joined with / or &. Let's just use it as is.
          const codePart = entity.theCode ? `[${entity.theCode}] ` : "";
          const icdText = `${codePart}${cleanTitle}`.trim();

          setFormValues(prev => ({
            ...prev,
            diagnosisName: prev.diagnosisName ? `${prev.diagnosisName}, ${icdText}` : icdText
          }));
          setIcdQuery("");
          setShowIcdDropdown(false);
        };

        function PatientTypeBadge({ type }: { type: string }) {
          const isOP = type !== "IP";
          return (
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isOP ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300" : "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300"}`}>
              {isOP ? "OP" : "IP"}
            </span>
          );
        }

        const isLastTab = detailTab === "History";

        return (
          <>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

              {/* Left Panel */}
              <div className={`col-span-1 flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white shadow-xs dark:border-gray-800 dark:bg-gray-900/50 h-[calc(100vh-8rem)] overflow-hidden transition-all duration-300 ${leftPanelCollapsed ? "lg:col-span-1 p-3" : "lg:col-span-2 xl:col-span-3 p-4"}`}>

                {/* Collapse toggle button */}
                <div className={`flex shrink-0 ${leftPanelCollapsed ? "justify-center" : "justify-end"}`}>
                  <button
                    type="button"
                    title={leftPanelCollapsed ? "Expand panel" : "Collapse panel"}
                    onClick={() => setLeftPanelCollapsed(v => !v)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 transition"
                  >
                    <svg className={`h-4 w-4 transition-transform duration-300 ${leftPanelCollapsed ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                </div>

                {/* Collapsed state: just show tab icons */}
                {leftPanelCollapsed ? (
                  <div className="flex flex-col items-center gap-4">

                  </div>
                ) : (
                  <>


                    {/* Doctor selector */}
                    {userRole.toLowerCase() === "admin" && (
                      <div>
                        <label className="text-sm font-medium text-gray-700 dark:text-gray-350">Select Doctor</label>
                        <select
                          value={selectedDoctor}
                          onChange={e => setSelectedDoctor(e.target.value)}
                          className="mt-1 block h-10 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:text-white"
                        >
                          <option value="">All Doctors</option>
                          {doctorsList.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
                        </select>
                      </div>
                    )}

                    {/* Queue tab switcher */}
                    <div className="flex shrink-0 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
                      {(["Upcoming", "Draft", "Completed"] as QueueTab[]).map(tab => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setQueueTab(tab)}
                          className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${queueTab === tab ? "bg-white text-gray-900 shadow-xs dark:bg-gray-700 dark:text-white" : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"}`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>

                    {/* Patient list */}
                    <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                      {isLoading ? (
                        <div className="text-center text-sm text-gray-500 p-4">Loading...</div>
                      ) : queueTab === "Upcoming" ? (
                        upcomingRows.length === 0 ? (
                    <div className="text-center text-sm text-gray-500 p-4">No patients with completed vitals.</div>
                    <div className="text-center text-sm text-gray-500 p-4">No upcoming patients.</div>
                  <div className="text-center text-sm text-gray-500 p-4">No upcoming patients.</div>
                        ) : (
                          upcomingRows.map((row, i) => {
                            const isSelected = Boolean(
                              selectedPatientRow &&
                              ((row.vitals_id && text(selectedPatientRow, ["vitals_id"]) === String(row.vitals_id)) ||
                                (row.appointment_id && text(selectedPatientRow, ["appointment_id"]) === String(row.appointment_id)) ||
                                (patientName(selectedPatientRow) && patientName(selectedPatientRow) === patientName(row)))
                            );
                            return (
                              <button
                                key={String(row.vitals_id ?? row.appointment_id ?? i)}
                                type="button"
                                onClick={() => handleVitalsClick(row)}
                                className={`w-full text-left flex flex-col gap-1 rounded-xl p-3 transition ${isSelected
                                  ? "border-2 border-brand-300 bg-brand-50/70 shadow-xs dark:border-brand-500/60 dark:bg-brand-950/40 ring-1 ring-brand-400/20"
                                  : "border border-gray-100 bg-white hover:bg-gray-50/80 dark:border-gray-800 dark:bg-gray-900/40 dark:hover:bg-gray-800/50"
                                  }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className={`text-sm font-semibold ${isSelected ? "text-brand-950 dark:text-brand-200" : "text-gray-800 dark:text-white/90"}`}>
                                    {text(row, ["registration_patient_name", "appointment_patient_name", "patient_name"])}
                                  </span>
                                  {isSelected && (
                                    <span className="h-2 w-2 rounded-full bg-brand-500 ring-2 ring-brand-200 dark:ring-brand-900" />
                                  )}
                                </div>
                                {(() => {
                                  const rawPid = text(row, ["registration_patient_id", "appointment_patient_id", "patient_id"]);
                                  const name = text(row, ["registration_patient_name", "appointment_patient_name", "patient_name"]);
                                  const isValidPid = rawPid && rawPid.toLowerCase() !== name.toLowerCase();
                                  return isValidPid ? (
                                    <span className="text-xs font-mono text-brand-600 bg-brand-50 rounded px-1.5 py-0.5 self-start dark:bg-brand-900/30 dark:text-brand-300">
                                      {rawPid}
                                    </span>
                                  ) : null;
                                })()}
                                <div className="text-xs text-gray-500">{text(row, ["appointment_time"]) || "Walk-in"}</div>
                                <div className="flex items-center justify-between text-xs text-gray-500">
                                  <span>{text(row, ["appointment_time"]) || "Walk-in"}</span>
                                  {isVitalsCompleted(row) ? (
                                    <span className="text-[10px] text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-400 font-medium px-1.5 py-0.5 rounded">Vitals Ready</span>
                                  ) : (
                                    <span className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-400 font-medium px-1.5 py-0.5 rounded">{text(row, ["appointment_status"]) || "Scheduled"}</span>
                                  )}
                                </div>
                              </button>
                            );
                          })
                        )
                      ) : queueTab === "Draft" ? (
                        draftRows.length === 0 ? (
                          <div className="text-center text-sm text-gray-500 p-4">No drafts.</div>
                        ) : (
                          draftRows.map(row => {
                            const isSelected = Boolean(
                              (editingRecordId && Number(row.id) === Number(editingRecordId)) ||
                              (selectedPatientRow &&
                                ((text(row, ["tokenNumber", "token_number"]) &&
                                  text(selectedPatientRow, ["appointment_id"]) === text(row, ["tokenNumber", "token_number"])) ||
                                  (text(row, ["patientDetails", "patient_details"]) &&
                                    patientName(selectedPatientRow) === text(row, ["patientDetails", "patient_details"]))))
                            );
                            return (
                              <button
                                key={row.id}
                                type="button"
                                onClick={() => handleConsultationClick(row)}
                                className={`w-full text-left flex flex-col gap-1 rounded-xl p-3 transition ${isSelected
                                  ? "border-2 border-brand-300 bg-brand-50/70 shadow-xs dark:border-brand-500/60 dark:bg-brand-950/40 ring-1 ring-brand-400/20"
                                  : "border border-gray-100 bg-white hover:bg-gray-50/80 dark:border-gray-800 dark:bg-gray-900/40 dark:hover:bg-gray-800/50"
                                  }`}
                              >
                                <div className="flex items-center gap-2 justify-between">
                                  <span className={`text-sm font-semibold truncate ${isSelected ? "text-brand-950 dark:text-brand-200" : "text-gray-800 dark:text-white/90"}`}>
                                    {text(row, ["patientDetails", "patient_details"]) || "Unknown Patient"}
                                  </span>
                                  <PatientTypeBadge type={text(row, ["patientType", "patient_type"])} />
                                </div>
                                <div className="text-xs text-gray-500">Token: {text(row, ["tokenNumber", "token_number"]) || "N/A"}</div>
                              </button>
                            );
                          })
                        )
                      ) : (
                        completedRows.length === 0 ? (
                          <div className="text-center text-sm text-gray-500 p-4">No completed consultations.</div>
                        ) : (
                          completedRows.map(row => {
                            const isSelected = Boolean(
                              (editingRecordId && Number(row.id) === Number(editingRecordId)) ||
                              (selectedPatientRow &&
                                ((text(row, ["tokenNumber", "token_number"]) &&
                                  text(selectedPatientRow, ["appointment_id"]) === text(row, ["tokenNumber", "token_number"])) ||
                                  (text(row, ["patientDetails", "patient_details"]) &&
                                    patientName(selectedPatientRow) === text(row, ["patientDetails", "patient_details"]))))
                            );
                            return (
                              <button
                                key={row.id}
                                type="button"
                                onClick={() => handleConsultationClick(row)}
                                className={`w-full text-left flex flex-col gap-1 rounded-xl p-3 transition ${isSelected
                                  ? "border-2 border-brand-300 bg-brand-50/70 shadow-xs dark:border-brand-500/60 dark:bg-brand-950/40 ring-1 ring-brand-400/20"
                                  : "border border-gray-100 bg-white hover:bg-gray-50/80 dark:border-gray-800 dark:bg-gray-900/40 dark:hover:bg-gray-800/50"
                                  }`}
                              >
                                <div className="flex items-center gap-2 justify-between">
                                  <span className={`text-sm font-semibold truncate ${isSelected ? "text-brand-950 dark:text-brand-200" : "text-gray-800 dark:text-white/90"}`}>
                                    {text(row, ["patientDetails", "patient_details"]) || "Unknown Patient"}
                                  </span>
                                  <PatientTypeBadge type={text(row, ["patientType", "patient_type"])} />
                                </div>
                                <div className="text-xs text-gray-500">Diagnosis: {text(row, ["diagnosisName", "diagnosis_name"]) || "N/A"}</div>
                              </button>
                            );
                          })
                        )
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Right Panel */}
              <div className={`col-span-1 flex flex-col h-[calc(100vh-8rem)] rounded-2xl border border-gray-200 bg-white shadow-xs dark:border-gray-800 dark:bg-gray-900/50 transition-all duration-300 ${leftPanelCollapsed ? "lg:col-span-11 xl:col-span-11" : "lg:col-span-9 xl:col-span-9"}`}>

                {/* Tab bar with Next button */}
                <div className="border-b border-gray-100 px-6 pt-4 dark:border-gray-800 flex items-center justify-between shrink-0">
                  <div className="flex gap-6">
                    {DETAIL_TABS.map(tab => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setDetailTab(tab)}
                        className={`pb-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5 ${detailTab === tab ? "border-brand-500 text-brand-500 dark:border-brand-400 dark:text-brand-400" : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"}`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  {!isLastTab && (
                    <button
                      type="button"
                      onClick={goToNextTab}
                      className="mb-1 flex items-center gap-1.5 rounded-lg border border-brand-500 px-3 py-1.5 text-xs font-semibold text-brand-500 hover:bg-brand-50 transition dark:hover:bg-brand-900/20"
                    >
                      Next
                      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  )}
                </div>


                <div className="p-6 flex-1 overflow-y-auto">

                  {/* Non-consultation tab content */}
                  {detailTab !== "Consultation Form" && (
                    <div className="mb-6 rounded-xl border border-gray-100 bg-gray-50/50 p-4 dark:border-gray-800 dark:bg-gray-800/20">

                      {detailTab === "Patient Details" && (
                        selectedPatientRow ? (
                          <div className="space-y-6">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                              {patientDetailFields.map(([label, val]) => (
                                <div key={label as string}>
                                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">{label as string}</label>
                                  <div className="flex min-h-[2.5rem] w-full items-center rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm dark:border-gray-700 dark:bg-gray-900/50 dark:text-gray-200">
                                    {display(val as string)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="text-sm text-gray-500">Please select a patient from the queue to view details.</div>
                        )
                      )}

                      {detailTab === "Vitals" && (
                        selectedPatientRow ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                            {vitalsDetailFields.map(([label, val]) => (
                              <div key={label as string}>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">{label as string}</label>
                                <div className="flex min-h-[2.5rem] w-full items-center rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm dark:border-gray-700 dark:bg-gray-900/50 dark:text-gray-200">
                                  {display(val as string)}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-sm text-gray-500">Please select a patient from the queue to view vitals.</div>
                        )
                      )}

                      {detailTab === "History" && (
                        selectedPatientRow ? (
                          isHistoryLoading ? (
                            <div className="text-sm text-gray-500">Loading history...</div>
                          ) : previousHistoryRows.length > 0 ? (
                            <div className="space-y-3">
                              {previousHistoryRows.map(row => (
                                <div key={row.id ?? `${text(row, ["appointment_date"])}-${text(row, ["appointment_time"])}-${text(row, ["doctor"])}`} className="flex gap-4 items-center text-sm border border-gray-100 bg-white p-3 rounded-lg shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                                  <div className="font-medium whitespace-nowrap text-gray-900 dark:text-gray-100">
                                    {formatDisplayDate(text(row, ["appointment_date"]))} {text(row, ["appointment_time"]) ? formatDisplayTime(text(row, ["appointment_time"])) : ""}
                                  </div>
                                  <div className="flex-1 text-gray-700 dark:text-gray-300">{text(row, ["doctor"]) || "Unknown Doctor"}</div>
                                  <div className="text-gray-500 whitespace-nowrap flex-1">{text(row, ["department"])}</div>
                                  <div className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-600 font-medium dark:bg-gray-800 dark:text-gray-300">{text(row, ["status"]) || "Completed"}</div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-sm text-gray-500">New patient — no previous visits found in this hospital.</div>
                          )
                        ) : (
                          <div className="text-sm text-gray-500">Please select a patient from the queue to view history.</div>
                        )
                      )}


                    </div>
                  )}

                  {/* Consultation Form tab */}
                  {detailTab === "Consultation Form" && (
                    !selectedPatientRow ? (
                      <div className="flex flex-col items-center justify-center h-[50vh] text-center p-8 bg-gray-50/50 rounded-xl border border-dashed border-gray-200 dark:bg-gray-800/10 dark:border-gray-800">
                        <svg className="mx-auto h-12 w-12 text-gray-400 dark:text-gray-600 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                        </svg>
                        <h3 className="mt-2 text-sm font-semibold text-gray-900 dark:text-white">No Patient Selected</h3>
                        <p className="mt-1 text-xs text-gray-500">Please select a patient from the queue first to start the consultation.</p>
                      </div>
                    ) : (
                      <form className="flex flex-col gap-8" onSubmit={e => e.preventDefault()}>
                        {successMessage && <div className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">{successMessage}</div>}
                        {errorMessage && <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>}

                        {/* Completed Consultation Seen Access Banner */}
                        {isConsultationCompleted && (
                          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3.5 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 shadow-xs">
                            <div className="flex items-center gap-3">
                              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                              </div>
                              <div>
                                <p className="text-sm font-semibold">Consultation Finalized (Seen / View Only)</p>
                                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                                  This consultation has been completed and finalized. All fields are locked in read-only seen access.
                                </p>
                              </div>
                            </div>
                            <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white uppercase tracking-wider">
                              Seen Access
                            </span>
                          </div>
                        )}

                        {/* Section 1: Clinical Assessment */}
                        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                          <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800">
                            1. Clinical Assessment
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="md:col-span-2">
                              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Present Illness</label>
                              <textarea value={formValues.presentIllness} onChange={e => updateFormValue("presentIllness", e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" />
                              <textarea
                                readOnly={isConsultationCompleted}
                                value={formValues.presentIllness}
                                onChange={e => updateFormValue("presentIllness", e.target.value)}
                                rows={3}
                                className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Patient Past History</label>
                              <textarea value={formValues.patientPastHistory} onChange={e => updateFormValue("patientPastHistory", e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" placeholder="Enter patient past history..." />
                              <textarea
                                readOnly={isConsultationCompleted}
                                value={formValues.patientPastHistory}
                                onChange={e => updateFormValue("patientPastHistory", e.target.value)}
                                rows={3}
                                className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                placeholder={isConsultationCompleted ? "No history recorded" : "Enter patient past history..."}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Provisional Diagnosis</label>
                              <textarea value={formValues.provisionalDiagnosis} onChange={e => updateFormValue("provisionalDiagnosis", e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" placeholder="Enter provisional diagnosis..." />
                              <textarea
                                readOnly={isConsultationCompleted}
                                value={formValues.provisionalDiagnosis}
                                onChange={e => updateFormValue("provisionalDiagnosis", e.target.value)}
                                rows={3}
                                className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                placeholder={isConsultationCompleted ? "No provisional diagnosis" : "Enter provisional diagnosis..."}
                              />
                            </div>
                            <div className={formValues.allergies === "Yes" ? "" : "md:col-span-2"}>
                              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Allergies</label>
                              <div className="flex gap-4">
                                {(["Yes", "No"]).map(opt => (
                                  <label key={opt} className="flex items-center gap-2 cursor-pointer">
                                    <label key={opt} className={`flex items-center gap-2 ${isConsultationCompleted ? "cursor-not-allowed opacity-75" : "cursor-pointer"}`}>
                                      <input
                                        type="radio"
                                        name="allergies"
                                        value={opt}
                                        disabled={isConsultationCompleted}
                                        checked={formValues.allergies === opt}
                                        onChange={() => updateFormValue("allergies", opt)}
                                        className="h-4 w-4 text-brand-500 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800"
                                      />
                                      <span className="text-sm text-gray-700 dark:text-gray-300">{opt}</span>
                                    </label>
                        ))}
                                  </div>
                    </div>
                              {formValues.allergies === "Yes" && (
                                <div>
                                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Specify Allergies</label>
                                  <MultiSelectDropdown
                                    options={allergyOptions}
                                    value={formValues.allergiesDetail}
                                    onChange={val => updateFormValue("allergiesDetail", val)}
                                    placeholder="Select Allergy..."
                                    disabled={isConsultationCompleted}
                                  />
                                </div>
                              )}
                              <div className="md:col-span-2">
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Symptoms</label>
                                <MultiSelectDropdown
                                  options={symptomOptions}
                                  value={formValues.symptoms}
                                  onChange={val => updateFormValue("symptoms", val)}
                                  placeholder="Select Symptoms..."
                                  disabled={isConsultationCompleted}
                                />
                              </div>
                              <div className="relative">
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">ICD-11 Search</label>
                                <input
                                  type="text"
                                  disabled={isConsultationCompleted}
                                  value={icdQuery}
                                  onChange={e => setIcdQuery(e.target.value)}
                                  onFocus={() => { if (icdResults.length > 0) setShowIcdDropdown(true); }}
                                  onFocus={() => { if (icdResults.length > 0 && !isConsultationCompleted) setShowIcdDropdown(true); }}
                                  onBlur={() => setTimeout(() => setShowIcdDropdown(false), 200)}
                                  className="h-10 w-full rounded-lg border border-gray-300 px-3 pr-10 text-sm dark:bg-gray-900 dark:border-gray-700 dark:text-white"
                                  placeholder="Type to search ICD-11..."
                                  className={`h-10 w-full rounded-lg border px-3 pr-10 text-sm ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 dark:bg-gray-900 dark:border-gray-700 dark:text-white"}`}
                                  placeholder={isConsultationCompleted ? "ICD-11 locked" : "Type to search ICD-11..."}
                                  autoComplete="off"
                                />
                                <svg className="absolute right-3 top-9 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                {isIcdSearching && (
                                  <div className="absolute right-3 top-9 text-xs text-brand-500">Searching...</div>
                                )}
                                {showIcdDropdown && icdResults.length > 0 && (
                                  {!isConsultationCompleted && showIcdDropdown && icdResults.length > 0 && (
                                <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800">
                                  {icdResults.map((res) => (
                                    <button
                                      key={res.id}
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        handleIcdSelect(res);
                                      }}
                                      onClick={() => handleIcdSelect(res)}
                                      className="w-full px-4 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-700 dark:text-gray-200 border-b border-gray-100 dark:border-gray-700 last:border-0"
                                    >
                                      <span className="font-semibold">{res.theCode ? `[${res.theCode}] ` : ""}</span>
                                      <span dangerouslySetInnerHTML={{ __html: res.title }} />
                                    </button>
                                  ))}
                                </div>
                      )}
                              </div>
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Diagnosis Name</label>
                                <input type="text" value={formValues.diagnosisName} onChange={e => updateFormValue("diagnosisName", e.target.value)} className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" />
                                <input
                                  type="text"
                                  readOnly={isConsultationCompleted}
                                  value={formValues.diagnosisName}
                                  onChange={e => updateFormValue("diagnosisName", e.target.value)}
                                  className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Section 2: Investigations */}
                          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                            <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800">
                              2. Investigations
                            </h3>
                            <div className="space-y-6">
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Lab Investigations</label>
                                <textarea value={formValues.labInvestigations} onChange={e => updateFormValue("labInvestigations", e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" placeholder="Enter lab tests..." />
                                <textarea
                                  readOnly={isConsultationCompleted}
                                  value={formValues.labInvestigations}
                                  onChange={e => updateFormValue("labInvestigations", e.target.value)}
                                  rows={3}
                                  className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                  placeholder={isConsultationCompleted ? "No lab tests recorded" : "Enter lab tests..."}
                                />
                              </div>
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Screening & Imaging</label>
                                <ScreeningImagingTable
                                  value={formValues.screeningImaging}
                                  onChange={val => updateFormValue("screeningImaging", val)}
                                  readOnly={isConsultationCompleted}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Section 3: Treatment */}
                          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                            <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800">
                              3. Treatment
                            </h3>
                            <div className="space-y-6">
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">General Treatment Note</label>
                                <textarea
                                  readOnly={isConsultationCompleted}
                                  value={formValues.treatment}
                                  onChange={e => updateFormValue("treatment", e.target.value)}
                                  rows={4}
                                  className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                  placeholder="Enter general treatment instructions..."
                                  className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                  placeholder={isConsultationCompleted ? "No general treatment instructions recorded" : "Enter general treatment instructions..."}
                                />
                              </div>
                              <div>
                                <DoctorTreatmentNoteGroup
                                  doctors={doctorsList.map(d => d.name)}
                                  value={formValues.treatmentDoctors}
                                  onChange={val => updateFormValue("treatmentDoctors", val)}
                                  readOnly={isConsultationCompleted}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Section 4: Prescription */}
                          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                            <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800 flex items-center justify-between">
                              4. Prescription
                            </h3>
                            <div className="space-y-2">
                              <PrescriptionTable
                                value={formValues.prescriptionData}
                                onChange={val => updateFormValue("prescriptionData", val)}
                                isSended={queueTab === "Draft" ? false : (formValues.sended === "Yes" || queueTab === "Completed")}
                                isSended={queueTab === "Draft" ? false : (formValues.sended === "Yes" || queueTab === "Completed" || isConsultationCompleted)}
                                onSendToPharmacy={handleSendToPharmacy}
                                isSubmitting={submittingAction !== null}
                                readOnly={isConsultationCompleted}
                              />
                              <div className="mt-4">
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Prescription Notes / Instructions</label>
                                <textarea
                                  readOnly={isConsultationCompleted}
                                  value={formValues.prescriptionNotes}
                                  onChange={e => updateFormValue("prescriptionNotes", e.target.value)}
                                  rows={3}
                                  className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                  placeholder="Enter additional prescription details or special instructions..."
                                  className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                  placeholder={isConsultationCompleted ? "No prescription notes recorded" : "Enter additional prescription details or special instructions..."}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Section 5: Advice */}
                          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                            <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800">
                              5. Advice
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                              <div className="md:col-span-2">
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Remarks</label>
                                <textarea value={formValues.remarks} onChange={e => updateFormValue("remarks", e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" />
                                <textarea
                                  readOnly={isConsultationCompleted}
                                  value={formValues.remarks}
                                  onChange={e => updateFormValue("remarks", e.target.value)}
                                  rows={2}
                                  className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                />
                              </div>
                              <div className="md:col-span-2">
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Instructions</label>
                                <textarea value={formValues.instructions} onChange={e => updateFormValue("instructions", e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" />
                                <textarea
                                  readOnly={isConsultationCompleted}
                                  value={formValues.instructions}
                                  onChange={e => updateFormValue("instructions", e.target.value)}
                                  rows={2}
                                  className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                />
                              </div>
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Next visit date</label>
                                <input
                                  type="date"
                                  disabled={isConsultationCompleted}
                                  value={formValues.nextVisitDate}
                                  onChange={e => updateFormValue("nextVisitDate", e.target.value)}
                                  onClick={e => {
                                    if (isConsultationCompleted) return;
                                    try {
                                      (e.target as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                                    } catch { }
                                  }}
                                  className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white cursor-pointer"
                                  className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white cursor-pointer"}`}
                                />
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-400">Patient Category</label>
                                <div className="flex gap-4">
                                  {(["OP", "IP"] as PatientType[]).map(type => (
                                    <button
                                      key={type}
                                      type="button"
                                      disabled={isConsultationCompleted}
                                      onClick={() => setPatientType(type)}
                                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 transition-all select-none focus:outline-none ${patientType === type
                            className={`flex items-center gap-2 rounded-lg border px-4 py-2 transition-all select-none focus:outline-none ${isConsultationCompleted ? "cursor-not-allowed opacity-80" : "cursor-pointer"} ${patientType === type
                                        ? type === "OP" ? "border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-900/20" : "border-purple-500 bg-purple-50 dark:border-purple-400 dark:bg-purple-900/20"
                                        : "border-gray-200 bg-white hover:border-gray-300 dark:border-gray-700 dark:bg-gray-900/40 dark:hover:border-gray-600"}`}
                                    >
                                      <span className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${patientType === type ? (type === "OP" ? "border-blue-500" : "border-purple-500") : "border-gray-400 dark:border-gray-500"}`}>
                                        {patientType === type && <span className={`h-2 w-2 rounded-full ${type === "OP" ? "bg-blue-500" : "bg-purple-500"}`} />}
                                      </span>
                                      <span className={`text-sm font-medium ${patientType === type ? (type === "OP" ? "text-blue-700 dark:text-blue-300" : "text-purple-700 dark:text-purple-300") : "text-gray-600 dark:text-gray-400"}`}>
                                        {type === "OP" ? "OP — Outpatient" : "IP — Inpatient"}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                              {patientType === "IP" && (
                                <div className="md:col-span-2 rounded-xl border border-purple-200 bg-purple-50/25 p-5 dark:border-purple-900/30 dark:bg-purple-950/10">
                                  <h4 className="text-sm font-semibold text-purple-900 dark:text-purple-300 mb-2">Care Plan (Inpatient)</h4>
                                  <CarePlanTable
                                    value={formValues.carePlans || "[]"}
                                    onChange={val => updateFormValue("carePlans", val)}
                                    todayDate={todayDateFromCtx}
                                    readOnly={isConsultationCompleted}
                                  />
                                </div>
                              )}
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Patient Outcome</label>
                                <select value={formValues.patientOutcome} onChange={e => updateFormValue("patientOutcome", e.target.value)} className="h-10 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white">
                                  <select
                                    disabled={isConsultationCompleted}
                                    value={formValues.patientOutcome}
                                    onChange={e => updateFormValue("patientOutcome", e.target.value)}
                                    className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                  >
                                    <option value="">Select Outcome</option>
                                    <option value="Improved">Improved</option>
                                    <option value="Unchanged">Unchanged</option>
                                    <option value="Worsened">Worsened</option>
                                    <option value="Died">Died</option>
                                  </select>
                              </div>
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Patient Outcome Notes</label>
                                <textarea value={formValues.patientOutcomeNotes} onChange={e => updateFormValue("patientOutcomeNotes", e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white" placeholder="Enter patient outcome notes..." />
                                <textarea
                                  readOnly={isConsultationCompleted}
                                  value={formValues.patientOutcomeNotes}
                                  onChange={e => updateFormValue("patientOutcomeNotes", e.target.value)}
                                  rows={2}
                                  className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                  placeholder={isConsultationCompleted ? "No outcome notes recorded" : "Enter patient outcome notes..."}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Section 6: Disposition (Only for Inpatient / IP) */}
                          {patientType === "IP" && (
                            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                              <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800">
                                6. Disposition
                              </h3>
                              <div className="space-y-4">
                                <div>
                                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Disposition</label>
                                  <select value={formValues.disposition} onChange={e => updateFormValue("disposition", e.target.value)} className="h-10 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white">
                                    <select
                                      disabled={isConsultationCompleted}
                                      value={formValues.disposition}
                                      onChange={e => updateFormValue("disposition", e.target.value)}
                                      className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                    >
                                      <option value="">Select Disposition</option>
                                      <option value="Admission">Admission</option>
                                      <option value="Discharge">Discharge</option>
                                      <option value="LAMA">LAMA</option>
                                      <option value="Transferred / Refer to other hospital">Transferred / Refer to other hospital</option>
                                    </select>
                                </div>

                                {formValues.disposition === "Transferred / Refer to other hospital" && (
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100 dark:border-gray-800">
                                    <div>
                                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Referral / Transfer Details</label>
                                      <textarea
                                        readOnly={isConsultationCompleted}
                                        value={formValues.referralDetails}
                                        onChange={e => updateFormValue("referralDetails", e.target.value)}
                                        rows={3}
                                        className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                        placeholder="Enter hospital name, reason for transfer, or notes..."
                                        className={`w-full rounded-lg border p-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-600 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-300" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                        placeholder={isConsultationCompleted ? "No transfer details recorded" : "Enter hospital name, reason for transfer, or notes..."}
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Transfer Date & Time</label>
                                      <input
                                        type="datetime-local"
                                        disabled={isConsultationCompleted}
                                        value={formValues.referralDateTime}
                                        onChange={e => updateFormValue("referralDateTime", e.target.value)}
                                        className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                        className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                      />
                                    </div>
                                  </div>
                                )}

                              </div>
                            </div>
                          )}

                          {/* Section 7: Others */}
                          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900/50">
                            <h3 className="mb-5 text-lg font-semibold text-gray-800 dark:text-gray-100 border-b border-gray-100 pb-3 dark:border-gray-800">
                              7. Others
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Duty Doctor Name (View Only)</label>
                                <input
                                  type="text"
                                  value={selectedDoctor || formValues.dutyDoctorName || ""}
                                  readOnly
                                  disabled
                                  className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm text-gray-500 cursor-not-allowed dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                                />
                              </div>

                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Medical Officer</label>
                                <select
                                  disabled={isConsultationCompleted}
                                  value={formValues.medicalOfficer}
                                  onChange={e => updateFormValue("medicalOfficer", e.target.value)}
                                  className="h-10 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                  className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                >
                                  <option value="">Select Medical Officer</option>
                                  {doctorsList.map(doc => (
                                    <option key={doc.name} value={doc.name}>{doc.name}</option>
                                  ))}
                                </select>
                              </div>

                              {patientType === "IP" && (
                                <div>
                                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Attender Signature</label>
                                  <div className="flex flex-col gap-3">
                                    <div className="flex items-center gap-3">
                                      <label className="flex h-10 flex-1 cursor-pointer items-center justify-between rounded-lg border border-gray-300 bg-white px-4 text-sm text-gray-600 transition hover:border-brand-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90">
                                        <label className={`flex h-10 flex-1 items-center justify-between rounded-lg border px-4 text-sm transition ${isConsultationCompleted ? "cursor-not-allowed bg-gray-50 text-gray-400 border-gray-200 dark:border-gray-800 dark:bg-gray-900/50" : "cursor-pointer border-gray-300 bg-white text-gray-600 hover:border-brand-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"}`}>
                                          <span className="truncate text-xs">
                                            {formValues.attenderSignature ? "Signature Uploaded" : "Upload Signature Image..."}
                                          </span>
                                          <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={e => handleSignatureUpload(e.target.files?.[0] ?? null)}
                                          />
                                          {!isConsultationCompleted && (
                                            <input
                                              type="file"
                                              accept="image/*"
                                              className="hidden"
                                              onChange={e => handleSignatureUpload(e.target.files?.[0] ?? null)}
                                            />
                                          )}
                                        </label>
                                        {formValues.attenderSignature && (
                                          {
                                            formValues.attenderSignature && !isConsultationCompleted && (
                                              <button
                                                type="button"
                                                onClick={() => updateFormValue("attenderSignature", "")}
                                                className="text-xs font-semibold text-red-500 hover:text-red-700"
                                              >
                                                Clear
                                              </button>
                                            )
                                          }
                          </div>
                                    {formValues.attenderSignature && (
                                      <div className="relative mt-1 h-20 w-40 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-700 dark:bg-gray-950 flex items-center justify-center">
                                        <img
                                          src={formValues.attenderSignature}
                                          alt="Attender Signature Preview"
                                          className="max-h-full max-w-full object-contain"
                                        />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div>
                                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">Records Handed Over By</label>
                                <select
                                  disabled={isConsultationCompleted}
                                  value={formValues.recordsHandledOverBy}
                                  onChange={e => updateFormValue("recordsHandledOverBy", e.target.value)}
                                  className="h-10 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                  className={`h-10 w-full rounded-lg border px-3 text-sm focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${isConsultationCompleted ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400" : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"}`}
                                >
                                  <option value="">Select Doctor</option>
                                  {doctorsList.map(doc => (
                                    <option key={doc.name} value={doc.name}>{doc.name}</option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          </div>

                          {/* Form Actions */}
                          <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setFormValues({ ...DEFAULT_FORM_VALUES });
                                setPatientType("OP");
                                setEditingRecordId(null);
                              }}
                              className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800 transition shadow-sm"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={submittingAction !== null || !selectedDoctor}
                              onClick={() => saveForm("Draft")}
                              className="rounded-lg border border-brand-500 px-5 py-2.5 text-sm font-medium text-brand-500 hover:bg-brand-50 disabled:opacity-50 transition shadow-sm dark:hover:bg-brand-900/20"
                              title={!selectedDoctor ? "Please select a doctor first" : "Save as draft"}
                            >
                              {submittingAction === "Draft" ? "Saving..." : "Save as Draft"}
                            </button>
                            <button
                              type="button"
                              disabled={submittingAction !== null || !selectedDoctor}
                              onClick={() => saveForm("Completed")}
                              className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50 transition shadow-sm"
                              title={!selectedDoctor ? "Please select a doctor first" : "Complete consultation"}
                            >
                              {submittingAction === "Completed" ? "Completing..." : "Complete"}
                            </button>
                          </div>
                          {isConsultationCompleted ? (
                            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-gray-100 dark:border-gray-800">
                              <span className="inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                                Completed Consultation (Seen Access)
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPatientRow(null);
                                  setEditingRecordId(null);
                                  setFormValues({ ...DEFAULT_FORM_VALUES });
                                  setDetailTab("Patient Details");
                                }}
                                className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800 transition shadow-sm"
                              >
                                Back to Queue
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setFormValues({ ...DEFAULT_FORM_VALUES });
                                  setPatientType("OP");
                                  setEditingRecordId(null);
                                }}
                                className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800 transition shadow-sm"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={submittingAction !== null || !selectedDoctor}
                                onClick={() => saveForm("Draft")}
                                className="rounded-lg border border-brand-500 px-5 py-2.5 text-sm font-medium text-brand-500 hover:bg-brand-50 disabled:opacity-50 transition shadow-sm dark:hover:bg-brand-900/20"
                                title={!selectedDoctor ? "Please select a doctor first" : "Save as draft"}
                              >
                                {submittingAction === "Draft" ? "Saving..." : "Save as Draft"}
                              </button>
                              <button
                                type="button"
                                disabled={submittingAction !== null || !selectedDoctor}
                                onClick={() => saveForm("Completed")}
                                className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50 transition shadow-sm"
                                title={!selectedDoctor ? "Please select a doctor first" : "Complete consultation"}
                              >
                                {submittingAction === "Completed" ? "Completing..." : "Complete"}
                              </button>
                            </div>
                          )}
                      </form>
                    )
                  )}
                </div>
              </div>
            </div>

            {/* Top Right Success Toast Notification */}
            {successMessage && (
              <div className="fixed top-5 right-5 z-50 flex items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 shadow-lg shadow-emerald-500/10 dark:border-emerald-800/50 dark:bg-gray-900 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div className="mr-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Success</p>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{successMessage}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSuccessMessage("")}
                  className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-200 transition"
                  aria-label="Close notification"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            )}
          </>
        );
      }

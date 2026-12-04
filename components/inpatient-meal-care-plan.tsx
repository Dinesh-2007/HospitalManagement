"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { MultiSelect } from "./ui/multi-select";
import {
  type ActiveInpatientDto,
  checkInpatientEligibilityApi,
  createMealPlanApi,
  fetchMealPlanInitApi,
  fetchResourceDashboardApi,
  type DashboardStaffBreakdownItem,
  type InpatientMealPlanDto,
  type MealPlanDoctorDto,
  type MealScheduleSlotDto,
  saveMealScheduleTemplateApi,
  updateMealPlanApi,
  updateMealPlanStatusApi,
} from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";

const MEAL_PLAN_TOPICS = ["care_plans", "infrastructure"] as const;

const DIET_TYPE_OPTIONS = [
  "Normal Diet",
  "Diabetic Diet",
  "Low Salt Diet",
  "Liquid Diet",
  "Soft Diet",
  "High Protein Diet",
  "Low Fat Diet",
  "Renal Diet",
  "Cardiac Diet",
  "NPO (Nothing by Mouth)",
  "Custom Diet",
] as const;

function statusBadgeClasses(status: string): string {
  switch (status) {
    case "Active":
      return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60";
    case "Scheduled":
      return "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60";
    case "Completed":
      return "bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700";
    case "Cancelled":
      return "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/60";
    default:
      return "bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700";
  }
}

function formatDisplayDate(value: string | null | undefined): string {
  if (!value) return "Open-ended";
  const dStr = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return value;
  const [y, m, d] = dStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(y, m - 1, d));
}

export function InpatientMealCarePlan() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) || "");
  const { todayDate: ctxTodayDate } = useHospitalTimezone();

  // Master & lookup data
  const [todayDate, setTodayDate] = useState(ctxTodayDate);
  const [inpatients, setInpatients] = useState<ActiveInpatientDto[]>([]);
  const [doctors, setDoctors] = useState<MealPlanDoctorDto[]>([]);
  const [allergyOptions, setAllergyOptions] = useState<string[]>([]);
  const [hospitalTemplate, setHospitalTemplate] = useState<MealScheduleSlotDto[]>([]);
  const [mealPlans, setMealPlans] = useState<InpatientMealPlanDto[]>([]);
  const [onDutyDeptStaff, setOnDutyDeptStaff] = useState<DashboardStaffBreakdownItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Step 1: In-patient eligibility check state
  const [checkQuery, setCheckQuery] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<{
    checked: boolean;
    verified: boolean;
    reason: string;
    matchedPatient: ActiveInpatientDto | null;
    multipleMatches: ActiveInpatientDto[];
  }>({
    checked: false,
    verified: false,
    reason: "",
    matchedPatient: null,
    multipleMatches: [],
  });

  // Step 2: Meal plan form state
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [dietType, setDietType] = useState<string>("Normal Diet");
  const [customDietName, setCustomDietName] = useState("");
  const [startDate, setStartDate] = useState(ctxTodayDate);
  const [endDate, setEndDate] = useState("");
  const [foodAllergies, setFoodAllergies] = useState<string[]>([]);
  const [customAllergyInput, setCustomAllergyInput] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [prescribedBy, setPrescribedBy] = useState("");
  const [scheduleSlots, setScheduleSlots] = useState<MealScheduleSlotDto[]>([]);

  // Feedback & submitting states
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  // Table filters & modals
  const [searchFilter, setSearchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [dietFilter, setDietFilter] = useState("All");
  const [viewingPlan, setViewingPlan] = useState<InpatientMealPlanDto | null>(null);

  const loadInitData = useCallback(
    async (silent = false) => {
      if (!hname) return;
      if (!silent) setIsLoading(true);
      try {
        const res = await fetchMealPlanInitApi(hname, {
          search: searchFilter.trim() || undefined,
          status: statusFilter,
          dietType: dietFilter,
        });
        setTodayDate(res.todayDate || ctxTodayDate);
        setInpatients(res.inpatients ?? []);
        setDoctors(res.doctors ?? []);
        setAllergyOptions((prev) =>
          Array.from(new Set([...(res.allergyOptions ?? []), ...prev])),
        );
        setHospitalTemplate(res.hospitalScheduleTemplate ?? []);
        setMealPlans(res.mealPlans ?? []);
        setScheduleSlots((prev) =>
          prev.length === 0 ? (res.hospitalScheduleTemplate ?? []) : prev,
        );
      } catch (err) {
        if (!silent) {
          setFormError(
            err instanceof Error ? err.message : "Failed to load care plan data.",
          );
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [hname, ctxTodayDate, searchFilter, statusFilter, dietFilter],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadInitData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadInitData]);

  useLiveRefresh(hname, MEAL_PLAN_TOPICS, () => loadInitData(true));

  useEffect(() => {
    if (!formSuccess) return;
    const t = window.setTimeout(() => setFormSuccess(""), 5000);
    return () => window.clearTimeout(t);
  }, [formSuccess]);

  const selectedInpatient = useMemo(() => {
    if (!selectedPatientId) return null;
    return (
      inpatients.find(
        (ip) => ip.patientId.toLowerCase() === selectedPatientId.toLowerCase(),
      ) ?? checkResult.matchedPatient
    );
  }, [inpatients, selectedPatientId, checkResult.matchedPatient]);

  useEffect(() => {
    const deptName = selectedInpatient?.departmentName?.trim();
    if (!hname || !deptName) {
      const id = window.setTimeout(() => setOnDutyDeptStaff([]), 0);
      return () => window.clearTimeout(id);
    }
    let cancelled = false;
    fetchResourceDashboardApi(hname, { date: todayDate })
      .then((res) => {
        if (cancelled) return;
        const deptRow = res.departments.find(
          (d) => d.name.toLowerCase() === deptName.toLowerCase(),
        );
        if (!deptRow) {
          setOnDutyDeptStaff([]);
          return;
        }
        const allocated = res.staffBreakdown.filter(
          (s) =>
            s.statusTag === "Allocated" &&
            s.assignedDepartmentName?.toLowerCase() === deptName.toLowerCase(),
        );
        setOnDutyDeptStaff(allocated);
      })
      .catch(() => {
        if (!cancelled) setOnDutyDeptStaff([]);
      });
    return () => {
      cancelled = true;
    };
  }, [hname, selectedInpatient?.departmentName, todayDate]);

  const allAllergyOptions = useMemo(
    () =>
      Array.from(
        new Set([...allergyOptions, ...foodAllergies, ...(selectedInpatient?.knownAllergies ?? [])]),
      ).filter(Boolean),
    [allergyOptions, foodAllergies, selectedInpatient],
  );

  const isNpoDiet = dietType === "NPO (Nothing by Mouth)";

  const applySelectedInpatient = (ip: ActiveInpatientDto, preserveEditing = false) => {
    setSelectedPatientId(ip.patientId);
    if (!preserveEditing) {
      if (ip.knownAllergies.length > 0) {
        setFoodAllergies(ip.knownAllergies);
      } else {
        setFoodAllergies([]);
      }
      if (ip.doctorName) {
        const matchedDoc = doctors.find(
          (d) => d.name.toLowerCase() === ip.doctorName.toLowerCase(),
        );
        setPrescribedBy(matchedDoc?.name || ip.doctorName);
      }
    }
  };

  const handleCheckInpatient = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = checkQuery.trim();
    if (!q || !hname) {
      setCheckResult({
        checked: true,
        verified: false,
        reason: "Enter a Mobile Number or Patient ID to verify In-Patient status.",
        matchedPatient: null,
        multipleMatches: [],
      });
      return;
    }

    setIsChecking(true);
    setFormError("");
    try {
      const res = await checkInpatientEligibilityApi(hname, q);
      if (res.verified && res.inpatient) {
        setCheckResult({
          checked: true,
          verified: true,
          reason: res.reason,
          matchedPatient: res.inpatient,
          multipleMatches: res.matches ?? [res.inpatient],
        });
        applySelectedInpatient(res.inpatient);
        if (scheduleSlots.length === 0 && hospitalTemplate.length > 0) {
          setScheduleSlots(hospitalTemplate.map((s) => ({ ...s })));
        }
        if (!startDate) setStartDate(todayDate);
      } else {
        setCheckResult({
          checked: true,
          verified: false,
          reason: res.reason,
          matchedPatient: null,
          multipleMatches: [],
        });
        if (!editingPlanId) {
          setSelectedPatientId("");
        }
      }
    } catch (err) {
      setCheckResult({
        checked: true,
        verified: false,
        reason:
          err instanceof Error ? err.message : "Failed to verify In-Patient status.",
        matchedPatient: null,
        multipleMatches: [],
      });
    } finally {
      setIsChecking(false);
    }
  };

  const handleSelectPatientDropdown = (pid: string) => {
    setSelectedPatientId(pid);
    const ip = inpatients.find((item) => item.patientId === pid) ?? null;
    if (ip) {
      setCheckResult({
        checked: true,
        verified: true,
        reason: `Verified In-Patient: ${ip.patientName} (${ip.patientId}).`,
        matchedPatient: ip,
        multipleMatches: [ip],
      });
      applySelectedInpatient(ip, Boolean(editingPlanId));
    }
  };

  const handleAddCustomAllergy = () => {
    const clean = customAllergyInput.trim();
    if (!clean) return;
    setAllergyOptions((prev) => Array.from(new Set([...prev, clean])));
    setFoodAllergies((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setCustomAllergyInput("");
  };

  const handleScheduleChange = (
    idx: number,
    field: keyof MealScheduleSlotDto,
    value: string | boolean,
  ) => {
    setScheduleSlots((prev) =>
      prev.map((slot, i) => (i === idx ? { ...slot, [field]: value } : slot)),
    );
  };

  const handleAddScheduleSlot = () => {
    setScheduleSlots((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}`,
        time: "06:00 PM",
        mealSlot: "Additional Feed",
        menuItems: "",
        notes: "",
        enabled: true,
      },
    ]);
  };

  const handleRemoveScheduleSlot = (idx: number) => {
    setScheduleSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleResetToHospitalTemplate = () => {
    setScheduleSlots(hospitalTemplate.map((s) => ({ ...s })));
  };

  const handleSaveAsHospitalDefault = async () => {
    if (!hname || scheduleSlots.length === 0) return;
    setFormError("");
    setFormSuccess("");
    setIsSavingTemplate(true);
    try {
      const res = await saveMealScheduleTemplateApi(hname, scheduleSlots);
      setHospitalTemplate(res.slots);
      setFormSuccess("Daily Food Schedule saved as the hospital's default template.");
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Failed to save hospital default schedule.",
      );
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const resetMealForm = () => {
    setEditingPlanId(null);
    setSelectedPatientId("");
    setCheckQuery("");
    setCheckResult({
      checked: false,
      verified: false,
      reason: "",
      matchedPatient: null,
      multipleMatches: [],
    });
    setDietType("Normal Diet");
    setCustomDietName("");
    setStartDate(todayDate);
    setEndDate("");
    setFoodAllergies([]);
    setCustomAllergyInput("");
    setSpecialInstructions("");
    setPrescribedBy("");
    setScheduleSlots(hospitalTemplate.map((s) => ({ ...s })));
    setFormError("");
  };

  const handleEditPlan = (plan: InpatientMealPlanDto) => {
    const isStandardDiet = DIET_TYPE_OPTIONS.some(
      (opt) => opt !== "Custom Diet" && opt === plan.diet_type,
    );
    setEditingPlanId(plan.id);
    setSelectedPatientId(plan.patient_id);
    setCheckQuery(plan.patient_id);
    const matchingIp = inpatients.find((ip) => ip.patientId === plan.patient_id) ?? {
      patientId: plan.patient_id,
      patientName: plan.patient_name,
      patientPhone: plan.patient_phone || "",
      admissionNumber: plan.admission_number,
      bedAllocationId: plan.bed_allocation_id,
      buildingName: "",
      floorName: "",
      departmentName: "",
      wardName: plan.ward_name || "",
      roomName: plan.room_name || "",
      bedName: plan.bed_name || "",
      wardRoomBed:
        [plan.ward_name, plan.room_name, plan.bed_name].filter(Boolean).join(" / ") ||
        "Bed Allocated",
      doctorName: plan.doctor_name || "",
      allocatedAt: null,
      knownAllergies: plan.food_allergies,
      source: "bed_allocation",
    };
    setCheckResult({
      checked: true,
      verified: true,
      reason: `Editing Meal Plan for In-Patient ${plan.patient_name} (${plan.patient_id}).`,
      matchedPatient: matchingIp,
      multipleMatches: [matchingIp],
    });
    setDietType(isStandardDiet ? plan.diet_type : "Custom Diet");
    setCustomDietName(isStandardDiet ? "" : plan.diet_type);
    setStartDate(plan.start_date);
    setEndDate(plan.end_date || "");
    setFoodAllergies(plan.food_allergies ?? []);
    setSpecialInstructions(plan.special_instructions || "");
    setPrescribedBy(plan.prescribed_by);
    setScheduleSlots(
      plan.daily_schedule?.length
        ? plan.daily_schedule.map((s) => ({ ...s }))
        : hospitalTemplate.map((s) => ({ ...s })),
    );
    setFormError("");
    setFormSuccess("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmitMealPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setFormSuccess("");

    if (!selectedPatientId || !checkResult.verified) {
      setFormError(
        "Please verify that the patient is an active In-Patient using Mobile Number or Patient ID first.",
      );
      return;
    }

    const effectiveDietType =
      dietType === "Custom Diet" ? customDietName.trim() : dietType;
    if (!effectiveDietType) {
      setFormError("Please specify the Custom Diet name.");
      return;
    }
    if (!startDate) {
      setFormError("Meal Plan Start Date is required.");
      return;
    }
    if (endDate && endDate < startDate) {
      setFormError("Meal Plan End Date cannot be earlier than Start Date.");
      return;
    }
    if (!prescribedBy) {
      setFormError("Please select the prescribing doctor.");
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        patientId: selectedPatientId,
        dietType: effectiveDietType,
        startDate,
        endDate: endDate || null,
        foodAllergies,
        specialInstructions: specialInstructions.trim() || null,
        prescribedBy,
        dailySchedule: isNpoDiet ? [] : scheduleSlots,
      };

      if (editingPlanId) {
        await updateMealPlanApi(hname, { id: editingPlanId, ...payload });
        setFormSuccess("Inpatient meal care plan updated successfully.");
      } else {
        await createMealPlanApi(hname, payload);
        setFormSuccess("Inpatient meal care plan created successfully.");
      }
      resetMealForm();
      await loadInitData(true);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save inpatient meal plan.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleStatusChange = async (
    plan: InpatientMealPlanDto,
    nextStatus: "Active" | "Completed" | "Cancelled",
  ) => {
    setFormError("");
    setFormSuccess("");
    try {
      await updateMealPlanStatusApi(hname, plan.id, nextStatus);
      setFormSuccess(`Meal plan #${plan.id} marked as ${nextStatus}.`);
      await loadInitData(true);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to update meal plan status.",
      );
    }
  };

  const canEnterMealPlan = checkResult.verified && Boolean(selectedPatientId);

  return (
    <div className="space-y-6">
      {/* Feedback banners */}
      {formError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          {formError}
        </div>
      )}
      {formSuccess && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          {formSuccess}
        </div>
      )}

      {/* Step 1: Verify Patient is In-Patient */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-1 border-b border-gray-100 pb-4 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                1
              </span>
              <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
                Verify In-Patient Eligibility
              </h3>
            </div>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              First check whether the patient is currently admitted as an In-Patient using their Mobile Number or Patient ID before entering a meal plan.
            </p>
          </div>
          <div className="text-xs font-medium text-gray-500 dark:text-gray-400">
            Active In-Patients: <span className="font-bold text-gray-800 dark:text-white">{inpatients.length}</span>
          </div>
        </div>

        <form onSubmit={handleCheckInpatient} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
              Mobile Number or Patient ID *
            </label>
            <input
              type="text"
              value={checkQuery}
              onChange={(e) => setCheckQuery(e.target.value)}
              placeholder="Enter 10-digit Mobile Number or Patient ID (e.g. PID-0001)..."
              className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={isChecking}
            className="h-11 rounded-lg bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 transition"
          >
            {isChecking ? "Checking..." : "Check In-Patient"}
          </button>
          {checkResult.checked && (
            <button
              type="button"
              onClick={resetMealForm}
              className="h-11 rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800 transition"
            >
              Reset
            </button>
          )}
        </form>

        {/* Verification Feedback Banner */}
        {checkResult.checked && (
          <div
            className={`mt-4 rounded-xl border p-4 text-sm ${
              checkResult.verified
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
                : "border-red-200 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
            }`}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="font-semibold">
                  {checkResult.verified ? "In-Patient Verified" : "Not an Active In-Patient"}
                </div>
                <p className="mt-0.5 text-xs opacity-90">{checkResult.reason}</p>
              </div>
              {checkResult.verified && selectedInpatient && (
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-md bg-white/80 px-2.5 py-1 font-mono font-semibold text-emerald-800 dark:bg-gray-900/60 dark:text-emerald-300">
                    {selectedInpatient.admissionNumber}
                  </span>
                  <span className="rounded-md bg-white/80 px-2.5 py-1 font-medium text-emerald-800 dark:bg-gray-900/60 dark:text-emerald-300">
                    {selectedInpatient.wardRoomBed}
                  </span>
                </div>
              )}
            </div>

            {checkResult.verified && onDutyDeptStaff.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-emerald-200/70 pt-2.5 text-[11px] dark:border-emerald-900/50">
                <span className="font-semibold">
                  On-Duty Roster ({selectedInpatient?.departmentName}):
                </span>
                {onDutyDeptStaff.slice(0, 6).map((st) => (
                  <span
                    key={st.staffId}
                    className="rounded bg-white/85 px-2 py-0.5 text-[11px] font-medium text-emerald-900 dark:bg-gray-900/60 dark:text-emerald-200"
                  >
                    {st.staffName} ({st.categoryName} · {st.assignedShiftLabel})
                  </span>
                ))}
              </div>
            )}

            {checkResult.multipleMatches.length > 1 && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-emerald-200/70 pt-3 dark:border-emerald-900/50">
                <span className="text-xs font-medium">Multiple matches:</span>
                {checkResult.multipleMatches.map((m) => (
                  <button
                    key={m.patientId}
                    type="button"
                    onClick={() => handleSelectPatientDropdown(m.patientId)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      selectedPatientId === m.patientId
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100"
                    }`}
                  >
                    {m.patientId} — {m.patientName} ({m.wardRoomBed})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 2 & 3: Meal Plan Form & Daily Food Schedule */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-2 border-b border-gray-100 pb-4 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                2
              </span>
              <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
                {editingPlanId ? `Edit Inpatient Meal Plan #${editingPlanId}` : "Inpatient Meal Plan Details"}
              </h3>
            </div>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {canEnterMealPlan
                ? "Patient admission details are auto-populated. Configure Diet Type, Dates, Food Allergies, and Daily Food Schedule below."
                : "Verify an In-Patient above to unlock and auto-populate the Meal Plan entry form."}
            </p>
          </div>
          {editingPlanId && (
            <button
              type="button"
              onClick={resetMealForm}
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {!canEnterMealPlan ? (
          <div className="mt-6 rounded-xl border border-dashed border-gray-300 bg-gray-50/70 p-8 text-center dark:border-gray-700 dark:bg-gray-900/30">
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Verify an active In-Patient first using Mobile Number or Patient ID above.
            </p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Once verified as an In-Patient, Patient ID, Patient Name, Admission Number, Ward / Room / Bed, and Doctor Name will be auto-populated so you can prescribe their meal care plan.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmitMealPlan} className="mt-6 space-y-8">
            {/* Patient & Diet Form Grid */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {/* Patient ID - Dynamic patient dropdown */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Patient ID *
                </label>
                <select
                  value={selectedPatientId}
                  onChange={(e) => handleSelectPatientDropdown(e.target.value)}
                  required
                  className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                >
                  <option value="">Select Verified In-Patient</option>
                  {inpatients.map((ip) => (
                    <option key={ip.patientId} value={ip.patientId}>
                      {ip.patientId} — {ip.patientName} ({ip.admissionNumber})
                    </option>
                  ))}
                  {selectedInpatient &&
                    !inpatients.some((ip) => ip.patientId === selectedInpatient.patientId) && (
                      <option value={selectedInpatient.patientId}>
                        {selectedInpatient.patientId} — {selectedInpatient.patientName}
                      </option>
                    )}
                </select>
              </div>

              {/* Patient Name - Auto-populated */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Patient Name (Auto-populated)
                </label>
                <input
                  type="text"
                  readOnly
                  value={selectedInpatient?.patientName || ""}
                  className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-200"
                />
              </div>

              {/* Admission Number - Auto-populated */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Admission Number (Auto-populated)
                </label>
                <input
                  type="text"
                  readOnly
                  value={selectedInpatient?.admissionNumber || ""}
                  className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 font-mono text-sm font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-200"
                />
              </div>

              {/* Ward / Room / Bed - Auto-populated */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Ward / Room / Bed (Auto-populated)
                </label>
                <input
                  type="text"
                  readOnly
                  value={selectedInpatient?.wardRoomBed || ""}
                  className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-200"
                />
              </div>

              {/* Doctor Name - Auto-populated */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Doctor Name (Auto-populated)
                </label>
                <input
                  type="text"
                  readOnly
                  value={selectedInpatient?.doctorName || "Not assigned yet"}
                  className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-200"
                />
              </div>

              {/* Prescribed By - Doctor selection */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Prescribed By *
                </label>
                <select
                  value={prescribedBy}
                  onChange={(e) => setPrescribedBy(e.target.value)}
                  required
                  className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                >
                  <option value="">Select Prescribing Doctor</option>
                  {doctors.map((doc) => (
                    <option key={doc.id} value={doc.name}>
                      {doc.name} {doc.department ? `(${doc.department})` : ""}
                    </option>
                  ))}
                  {prescribedBy && !doctors.some((d) => d.name === prescribedBy) && (
                    <option value={prescribedBy}>{prescribedBy}</option>
                  )}
                </select>
              </div>

              {/* Diet Type Dropdown */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Diet Type *
                </label>
                <select
                  value={dietType}
                  onChange={(e) => setDietType(e.target.value)}
                  required
                  className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                >
                  {DIET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              {dietType === "Custom Diet" && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Custom Diet Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customDietName}
                    onChange={(e) => setCustomDietName(e.target.value)}
                    placeholder="Enter custom diet specification..."
                    className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:text-white"
                  />
                </div>
              )}

              {/* Meal Plan Start Date */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Meal Plan Start Date *
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:text-white"
                />
              </div>

              {/* Meal Plan End Date */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Meal Plan End Date
                </label>
                <input
                  type="date"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:text-white"
                />
              </div>

              {/* Food Allergies - Dynamic Selection */}
              <div className="md:col-span-2 lg:col-span-3">
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Food Allergies (Dynamic Selection)
                </label>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <MultiSelect
                      id="food-allergies-select"
                      options={allAllergyOptions}
                      value={foodAllergies}
                      onChange={setFoodAllergies}
                      placeholder="Select food or patient allergies..."
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customAllergyInput}
                      onChange={(e) => setCustomAllergyInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddCustomAllergy();
                        }
                      }}
                      placeholder="Add custom food allergy..."
                      className="h-11 flex-1 rounded-lg border border-gray-300 bg-transparent px-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomAllergy}
                      className="h-11 rounded-lg border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                    >
                      + Add
                    </button>
                  </div>
                </div>
              </div>

              {/* Special Instructions */}
              <div className="md:col-span-2 lg:col-span-3">
                <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Special Instructions
                </label>
                <textarea
                  rows={3}
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  placeholder="Enter fluid restrictions, feeding route (oral/RT), consistency, calorie targets, or kitchen notes..."
                  className="w-full rounded-lg border border-gray-300 bg-transparent p-3 text-sm text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:text-white"
                />
              </div>
            </div>

            {/* Step 3: Configurable Daily Food Schedule */}
            <div className="rounded-xl border border-gray-200 bg-gray-50/40 p-5 dark:border-gray-800 dark:bg-gray-900/30">
              <div className="flex flex-col gap-3 border-b border-gray-200 pb-4 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
                    Daily Food Schedule (Configurable by Hospital)
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Customize time slots, meal names, and prescribed food items for this patient, or save them as the hospital default template.
                  </p>
                </div>
                {!isNpoDiet && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddScheduleSlot}
                      className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                    >
                      + Add Slot
                    </button>
                    <button
                      type="button"
                      onClick={handleResetToHospitalTemplate}
                      className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                    >
                      Reset to Default
                    </button>
                    <button
                      type="button"
                      disabled={isSavingTemplate}
                      onClick={handleSaveAsHospitalDefault}
                      className="rounded-lg border border-brand-500 px-3 py-1.5 text-xs font-semibold text-brand-600 hover:bg-brand-50 disabled:opacity-50 dark:text-brand-400 dark:hover:bg-brand-950/30"
                    >
                      {isSavingTemplate ? "Saving Default..." : "Save as Hospital Default"}
                    </button>
                  </div>
                )}
              </div>

              {isNpoDiet ? (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                  Patient is marked as <strong>NPO (Nothing by Mouth)</strong>. Oral daily meal slots are suspended while NPO is active.
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950/40">
                  <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
                    <thead className="bg-gray-50 dark:bg-gray-900/60">
                      <tr>
                        <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 w-12">Active</th>
                        <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 w-36">Time</th>
                        <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 w-44">Meal Slot</th>
                        <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Food / Menu Items</th>
                        <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 w-48">Notes</th>
                        <th className="px-3 py-2.5 text-right text-xs font-semibold text-gray-600 dark:text-gray-300 w-16">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {scheduleSlots.map((slot, idx) => (
                        <tr key={slot.id} className={!slot.enabled ? "opacity-55" : ""}>
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={slot.enabled}
                              onChange={(e) => handleScheduleChange(idx, "enabled", e.target.checked)}
                              className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={slot.time}
                              onChange={(e) => handleScheduleChange(idx, "time", e.target.value)}
                              placeholder="07:00 AM"
                              className="h-9 w-full rounded-md border border-gray-200 bg-transparent px-2.5 text-xs font-medium text-gray-800 dark:border-gray-700 dark:text-white"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={slot.mealSlot}
                              onChange={(e) => handleScheduleChange(idx, "mealSlot", e.target.value)}
                              placeholder="Breakfast"
                              className="h-9 w-full rounded-md border border-gray-200 bg-transparent px-2.5 text-xs font-medium text-gray-800 dark:border-gray-700 dark:text-white"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={slot.menuItems}
                              onChange={(e) => handleScheduleChange(idx, "menuItems", e.target.value)}
                              placeholder="Idli, Pongal, Upma..."
                              className="h-9 w-full rounded-md border border-gray-200 bg-transparent px-2.5 text-xs text-gray-800 dark:border-gray-700 dark:text-white"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={slot.notes || ""}
                              onChange={(e) => handleScheduleChange(idx, "notes", e.target.value)}
                              placeholder="Optional note..."
                              className="h-9 w-full rounded-md border border-gray-200 bg-transparent px-2.5 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-300"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveScheduleSlot(idx)}
                              className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400"
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Submit Actions */}
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 pt-4 dark:border-gray-800">
              <button
                type="button"
                onClick={resetMealForm}
                className="h-11 rounded-lg border border-gray-300 px-5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                Clear
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="h-11 rounded-lg bg-brand-500 px-6 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 transition"
              >
                {isSaving
                  ? "Saving..."
                  : editingPlanId
                    ? "Update Meal Plan"
                    : "Save Inpatient Meal Plan"}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Saved Inpatient Meal Plans Table */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-4 border-b border-gray-100 pb-4 dark:border-gray-800 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
              Saved Inpatient Meal Care Plans
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Active, scheduled, and completed diet care plans for admitted In-Patients.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Search patient, ID, admission..."
              className="h-10 w-56 rounded-lg border border-gray-300 bg-transparent px-3 text-xs text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:text-white"
            />
            <select
              value={dietFilter}
              onChange={(e) => setDietFilter(e.target.value)}
              className="h-10 rounded-lg border border-gray-300 bg-transparent px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              <option value="All">All Diets</option>
              {DIET_TYPE_OPTIONS.filter((d) => d !== "Custom Diet").map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-lg border border-gray-300 bg-transparent px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Completed">Completed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead className="bg-gray-50 dark:bg-gray-900/50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Patient</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Admission</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Ward / Room / Bed</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Diet Type</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Period</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Food Allergies</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Prescribed By</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">Status</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 dark:text-gray-300">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-gray-500">
                    Loading meal plans...
                  </td>
                </tr>
              ) : mealPlans.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-gray-500">
                    No inpatient meal care plans found.
                  </td>
                </tr>
              ) : (
                mealPlans.map((plan) => {
                  const wardRoomBed =
                    [plan.ward_name, plan.room_name, plan.bed_name]
                      .filter(Boolean)
                      .join(" / ") || "—";
                  return (
                    <tr key={plan.id} className="hover:bg-gray-50/60 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900 dark:text-white">
                          {plan.patient_name}
                        </div>
                        <div className="text-xs font-mono text-gray-500">
                          {plan.patient_id}
                          {plan.patient_phone ? ` • ${plan.patient_phone}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-300">
                        {plan.admission_number}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-700 dark:text-gray-300">
                        {wardRoomBed}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-gray-800 dark:text-gray-100">
                        {plan.diet_type}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300 whitespace-nowrap">
                        {formatDisplayDate(plan.start_date)} → {formatDisplayDate(plan.end_date)}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">
                        {plan.food_allergies?.length ? (
                          <div className="flex flex-wrap gap-1">
                            {plan.food_allergies.map((a) => (
                              <span
                                key={a}
                                className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                              >
                                {a}
                              </span>
                            ))}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-700 dark:text-gray-300">
                        {plan.prescribed_by}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClasses(
                            plan.computed_status,
                          )}`}
                        >
                          {plan.computed_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2 text-xs font-medium">
                          <button
                            type="button"
                            onClick={() => setViewingPlan(plan)}
                            className="text-brand-600 hover:text-brand-700 dark:text-brand-400"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditPlan(plan)}
                            className="text-gray-700 hover:text-gray-900 dark:text-gray-300"
                          >
                            Edit
                          </button>
                          {plan.computed_status === "Active" && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(plan, "Completed")}
                              className="text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                            >
                              Complete
                            </button>
                          )}
                          {plan.computed_status !== "Cancelled" && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(plan, "Cancelled")}
                              className="text-red-600 hover:text-red-700 dark:text-red-400"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* View Meal Plan Schedule Modal */}
      {viewingPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-950">
            <div className="flex items-start justify-between border-b border-gray-100 pb-4 dark:border-gray-800">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                  {viewingPlan.patient_name} ({viewingPlan.patient_id})
                </h3>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {viewingPlan.admission_number} • {[viewingPlan.ward_name, viewingPlan.room_name, viewingPlan.bed_name].filter(Boolean).join(" / ") || "Inpatient"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingPlan(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-900"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-gray-500">Diet Type:</span>
                <p className="font-semibold text-gray-900 dark:text-white">{viewingPlan.diet_type}</p>
              </div>
              <div>
                <span className="text-gray-500">Prescribed By:</span>
                <p className="font-semibold text-gray-900 dark:text-white">{viewingPlan.prescribed_by}</p>
              </div>
              <div>
                <span className="text-gray-500">Attending Doctor:</span>
                <p className="font-semibold text-gray-900 dark:text-white">{viewingPlan.doctor_name || "—"}</p>
              </div>
              <div>
                <span className="text-gray-500">Period:</span>
                <p className="font-semibold text-gray-900 dark:text-white">
                  {formatDisplayDate(viewingPlan.start_date)} → {formatDisplayDate(viewingPlan.end_date)}
                </p>
              </div>
              <div className="col-span-2">
                <span className="text-gray-500">Food Allergies:</span>
                <p className="font-semibold text-gray-900 dark:text-white">
                  {viewingPlan.food_allergies?.length ? viewingPlan.food_allergies.join(", ") : "None"}
                </p>
              </div>
            </div>

            {viewingPlan.special_instructions && (
              <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs dark:border-gray-800 dark:bg-gray-900/50">
                <div className="font-semibold text-gray-700 dark:text-gray-300">Special Instructions</div>
                <p className="mt-1 text-gray-600 dark:text-gray-400">{viewingPlan.special_instructions}</p>
              </div>
            )}

            <div className="mt-5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Daily Food Schedule
              </h4>
              {viewingPlan.diet_type.toLowerCase().startsWith("npo") ||
              viewingPlan.daily_schedule.length === 0 ? (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
                  NPO (Nothing by Mouth) — no oral food schedule.
                </div>
              ) : (
                <div className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
                  {viewingPlan.daily_schedule
                    .filter((s) => s.enabled !== false)
                    .map((slot) => (
                      <div key={slot.id} className="flex items-start justify-between gap-4 px-4 py-2.5 text-xs">
                        <div className="w-24 shrink-0 font-mono font-semibold text-brand-600 dark:text-brand-400">
                          {slot.time}
                        </div>
                        <div className="w-32 shrink-0 font-semibold text-gray-800 dark:text-gray-200">
                          {slot.mealSlot}
                        </div>
                        <div className="flex-1 text-gray-600 dark:text-gray-300">
                          {slot.menuItems || "—"}
                          {slot.notes ? (
                            <span className="block text-[11px] text-gray-400">{slot.notes}</span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setViewingPlan(null)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { PageLayout } from "./page-layout";
import { PencilIcon } from "./icons";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
import { formatDateOnly, formatDateTime } from "@/lib/date-format";
import {
  createConsultationFeeApi,
  fetchConsultationFees,
  resolveConsultationFeeApi,
  toggleConsultationFeeStatusApi,
  updateConsultationFeeApi,
  type ConsultationFeeRecord,
  type DoctorMasterOption,
  type EffectiveFeeStatus,
} from "@/lib/api";

const DEFAULT_CONSULTATION_TYPES = [
  "General Consultation",
  "Follow-up",
  "Specialist Consultation",
  "Emergency Consultation",
  "Walk-in Consultation",
  "Online Consultation",
];

type FormValues = {
  doctorId: string;
  consultationType: string;
  customConsultationType: string;
  consultationFee: string;
  activeFrom: string;
  inactiveFrom: string;
  status: "Active" | "Inactive";
  remarks: string;
  supersedeOpenEnded: boolean;
};

function computePreviewStatus(
  storedStatus: "Active" | "Inactive",
  activeFrom: string,
  inactiveFrom: string,
  todayDate: string,
): EffectiveFeeStatus {
  if (storedStatus === "Inactive") return "Inactive";
  if (!activeFrom) return "Active";
  if (todayDate < activeFrom) return "Scheduled";
  if (inactiveFrom && todayDate >= inactiveFrom) return "Expired";
  return "Active";
}

function statusBadgeClass(status: EffectiveFeeStatus): string {
  switch (status) {
    case "Active":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/50 dark:bg-emerald-950/40 dark:text-emerald-300";
    case "Scheduled":
      return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/50 dark:bg-blue-950/40 dark:text-blue-300";
    case "Expired":
      return "border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300";
    case "Inactive":
      return "border-red-200 bg-red-50 text-red-700 dark:border-red-800/50 dark:bg-red-950/40 dark:text-red-300";
  }
}

function rangesOverlapClient(
  aStart: string,
  aEnd: string | null,
  bStart: string,
  bEnd: string | null,
): boolean {
  const aBeforeBEnd = bEnd === null || aStart < bEnd;
  const bBeforeAEnd = aEnd === null || bStart < aEnd;
  return aBeforeBEnd && bBeforeAEnd;
}

function createEmptyForm(todayDate: string): FormValues {
  return {
    doctorId: "",
    consultationType: "General Consultation",
    customConsultationType: "",
    consultationFee: "",
    activeFrom: todayDate || "",
    inactiveFrom: "",
    status: "Active",
    remarks: "",
    supersedeOpenEnded: false,
  };
}

export function ConsultationFeeManagementPage() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) || "HSMS");

  const { todayDate, timezone } = useHospitalTimezone();
  const { formatCurrency, currencySymbol } = useHospitalCurrency();

  const [doctors, setDoctors] = useState<DoctorMasterOption[]>([]);
  const [rows, setRows] = useState<ConsultationFeeRecord[]>([]);
  const [allDoctorScheduleRows, setAllDoctorScheduleRows] = useState<ConsultationFeeRecord[]>([]);
  const [consultationTypeOptions, setConsultationTypeOptions] = useState<string[]>(
    DEFAULT_CONSULTATION_TYPES,
  );
  const [serverTodayDate, setServerTodayDate] = useState<string>(todayDate);

  // Filters, sorting, pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [effectiveDateFilter, setEffectiveDateFilter] = useState("");
  const [sortBy, setSortBy] = useState<string>("active_from");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Loading & feedback
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState("");
  const [submitError, setSubmitError] = useState("");

  // Form & editing state
  const [editingRecord, setEditingRecord] = useState<ConsultationFeeRecord | null>(null);
  const [form, setForm] = useState<FormValues>(() => createEmptyForm(todayDate));

  // Modals
  const [viewingRecord, setViewingRecord] = useState<ConsultationFeeRecord | null>(null);
  const [confirmDeactivateRow, setConfirmDeactivateRow] = useState<ConsultationFeeRecord | null>(null);
  const [isTogglingStatus, setIsTogglingStatus] = useState(false);

  // Live Fee Simulator state (optional preview tool)
  const [previewDate, setPreviewDate] = useState(todayDate);
  const [previewFeeResult, setPreviewFeeResult] = useState<{
    loading: boolean;
    fee: number | null;
    found: boolean;
  } | null>(null);

  const effectiveToday = serverTodayDate || todayDate;

  const loadFees = useCallback(async () => {
    if (!hname) return;
    setIsLoading(true);
    try {
      const data = await fetchConsultationFees(hname, {
        search: searchQuery.trim() || undefined,
        department: departmentFilter !== "All" ? departmentFilter : undefined,
        status: statusFilter !== "All" ? statusFilter : undefined,
        effectiveDate: effectiveDateFilter || undefined,
        sortBy,
        sortDir,
        page,
        pageSize,
        includeDoctors: true,
      });

      setRows(data.rows ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
      if (data.todayDate) setServerTodayDate(data.todayDate);
      if (data.doctors) setDoctors(data.doctors);
      if (data.consultationTypes?.length) {
        setConsultationTypeOptions(
          Array.from(new Set([...DEFAULT_CONSULTATION_TYPES, ...data.consultationTypes])),
        );
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to load consultation fees.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    hname,
    searchQuery,
    departmentFilter,
    statusFilter,
    effectiveDateFilter,
    sortBy,
    sortDir,
    page,
    pageSize,
  ]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadFees();
    });
    return () => {
      cancelled = true;
    };
  }, [loadFees]);

  // Also load all schedules for the currently selected doctor in the form
  // so we can perform instant client-side overlap checks and show the doctor's pricing timeline.
  const selectedDoctorIdNum = Number(form.doctorId);
  const refreshSelectedDoctorSchedules = useCallback(async () => {
    if (!hname || !Number.isInteger(selectedDoctorIdNum) || selectedDoctorIdNum <= 0) {
      setAllDoctorScheduleRows([]);
      return;
    }
    try {
      const res = await fetchConsultationFees(hname, {
        doctorId: selectedDoctorIdNum,
        page: 1,
        pageSize: 200,
        sortBy: "active_from",
        sortDir: "asc",
      });
      setAllDoctorScheduleRows(res.rows ?? []);
    } catch {
      setAllDoctorScheduleRows([]);
    }
  }, [hname, selectedDoctorIdNum]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void refreshSelectedDoctorSchedules();
    });
    return () => {
      cancelled = true;
    };
  }, [refreshSelectedDoctorSchedules]);

  // Keep default activeFrom aligned if timezone context resolves after mount
  useEffect(() => {
    if (!effectiveToday || (editingRecord && previewDate) || (form.activeFrom && previewDate)) {
      return;
    }
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (!editingRecord && !form.activeFrom) {
        setForm((prev) => ({ ...prev, activeFrom: effectiveToday }));
      }
      if (!previewDate) {
        setPreviewDate(effectiveToday);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveToday, editingRecord, form.activeFrom, previewDate]);

  // Auto-dismiss success banner
  useEffect(() => {
    if (!submitMessage) return;
    const t = window.setTimeout(() => setSubmitMessage(""), 5000);
    return () => window.clearTimeout(t);
  }, [submitMessage]);

  const selectedDoctor = useMemo(
    () => doctors.find((d) => String(d.id) === String(form.doctorId)) ?? null,
    [doctors, form.doctorId],
  );

  const departmentOptions = useMemo(() => {
    const deps = doctors.map((d) => d.department).filter(Boolean);
    return Array.from(new Set(deps)).sort((a, b) => a.localeCompare(b));
  }, [doctors]);

  const resolvedConsultationType = useMemo(() => {
    if (form.consultationType === "__custom__") {
      return form.customConsultationType.trim();
    }
    return form.consultationType.trim();
  }, [form.consultationType, form.customConsultationType]);

  // Client-side overlap & date validation
  const validationState = useMemo(() => {
    const errors: string[] = [];
    let openEndedConflict: ConsultationFeeRecord | null = null;
    let hardConflicts: ConsultationFeeRecord[] = [];

    if (!form.doctorId) {
      errors.push("Doctor selection is mandatory.");
    }
    if (!resolvedConsultationType) {
      errors.push("Consultation Type is mandatory.");
    }
    const feeNum = Number(form.consultationFee);
    if (form.consultationFee !== "" && (!Number.isFinite(feeNum) || feeNum <= 0)) {
      errors.push("Consultation fee must be greater than zero.");
    }
    if (!form.activeFrom) {
      errors.push("Active From date is mandatory.");
    }
    if (form.inactiveFrom && form.activeFrom && form.inactiveFrom <= form.activeFrom) {
      errors.push("Inactive From date must be strictly later than Active From date.");
    }

    if (
      form.status === "Active" &&
      form.doctorId &&
      resolvedConsultationType &&
      form.activeFrom &&
      (!form.inactiveFrom || form.inactiveFrom > form.activeFrom)
    ) {
      const candidates = allDoctorScheduleRows.filter(
        (r) =>
          r.id !== editingRecord?.id &&
          r.status !== "Inactive" &&
          r.stored_status !== "Inactive" &&
          r.consultation_type.trim().toLowerCase() ===
            resolvedConsultationType.toLowerCase(),
      );

      const newEnd = form.inactiveFrom || null;
      const overlapping = candidates.filter((r) =>
        rangesOverlapClient(
          form.activeFrom,
          newEnd,
          r.active_from,
          r.inactive_from,
        ),
      );

      if (
        overlapping.length === 1 &&
        overlapping[0].inactive_from === null &&
        overlapping[0].active_from < form.activeFrom
      ) {
        openEndedConflict = overlapping[0];
        if (!form.supersedeOpenEnded) {
          hardConflicts = overlapping;
        }
      } else {
        hardConflicts = overlapping;
      }
    }

    return {
      errors,
      openEndedConflict,
      hardConflicts,
    };
  }, [
    form,
    resolvedConsultationType,
    allDoctorScheduleRows,
    editingRecord?.id,
  ]);

  // Live effective fee lookup preview for selected doctor + type + previewDate
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (!hname || !selectedDoctor || !resolvedConsultationType || !previewDate) {
        setPreviewFeeResult(null);
        return;
      }
      setPreviewFeeResult((prev) => ({
        loading: true,
        fee: prev?.fee ?? null,
        found: prev?.found ?? false,
      }));
      resolveConsultationFeeApi(hname, {
        doctorId: selectedDoctor.id,
        consultationType: resolvedConsultationType,
        date: previewDate,
      })
        .then((res) => {
          if (!cancelled) {
            setPreviewFeeResult({
              loading: false,
              fee: res.consultationFee,
              found: res.found,
            });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPreviewFeeResult({ loading: false, fee: null, found: false });
          }
        });
    });
    return () => {
      cancelled = true;
    };
  }, [hname, selectedDoctor, resolvedConsultationType, previewDate, rows]);

  const previewAutoStatus = useMemo(
    () =>
      computePreviewStatus(
        form.status,
        form.activeFrom,
        form.inactiveFrom,
        effectiveToday,
      ),
    [form.status, form.activeFrom, form.inactiveFrom, effectiveToday],
  );

  const resetForm = () => {
    setEditingRecord(null);
    setForm(createEmptyForm(effectiveToday));
    setSubmitError("");
  };

  const handleEdit = (rec: ConsultationFeeRecord) => {
    const isStandard = consultationTypeOptions.some(
      (opt) => opt.toLowerCase() === rec.consultation_type.toLowerCase(),
    );
    setEditingRecord(rec);
    setForm({
      doctorId: String(rec.doctor_id),
      consultationType: isStandard ? rec.consultation_type : "__custom__",
      customConsultationType: isStandard ? "" : rec.consultation_type,
      consultationFee: String(rec.consultation_fee),
      activeFrom: rec.active_from,
      inactiveFrom: rec.inactive_from || "",
      status: rec.stored_status === "Inactive" ? "Inactive" : "Active",
      remarks: rec.remarks || "",
      supersedeOpenEnded: false,
    });
    setSubmitError("");
    setSubmitMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    setSubmitMessage("");

    if (!form.doctorId) {
      setSubmitError("Please select a doctor.");
      return;
    }
    if (!resolvedConsultationType) {
      setSubmitError("Please select or enter a Consultation Type.");
      return;
    }
    const feeVal = Number(form.consultationFee);
    if (!Number.isFinite(feeVal) || feeVal <= 0) {
      setSubmitError("Consultation fee must be greater than zero.");
      return;
    }
    if (!form.activeFrom) {
      setSubmitError("Active From date is mandatory.");
      return;
    }
    if (form.inactiveFrom && form.inactiveFrom <= form.activeFrom) {
      setSubmitError("Inactive From date must be later than Active From date.");
      return;
    }
    if (validationState.hardConflicts.length > 0) {
      const c = validationState.hardConflicts[0];
      setSubmitError(
        `Overlapping date range with record #${c.id} (${formatCurrency(c.consultation_fee)}, ${formatDateOnly(c.active_from)} to ${c.inactive_from ? formatDateOnly(c.inactive_from) : "No end date"}).`,
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingRecord) {
        const res = await updateConsultationFeeApi(hname, {
          id: editingRecord.id,
          doctorId: Number(form.doctorId),
          consultationType: resolvedConsultationType,
          consultationFee: feeVal,
          activeFrom: form.activeFrom,
          inactiveFrom: form.inactiveFrom || null,
          status: form.status,
          remarks: form.remarks.trim() || undefined,
          supersedeOpenEnded: form.supersedeOpenEnded,
        });
        const preservedNote =
          res.billedInvoicesPreserved > 0
            ? ` (${res.billedInvoicesPreserved} historical billed invoice(s) kept their original fee snapshot.)`
            : "";
        setSubmitMessage(
          `Pricing record #${res.row.id} updated successfully.${preservedNote}`,
        );
      } else {
        const res = await createConsultationFeeApi(hname, {
          doctorId: Number(form.doctorId),
          consultationType: resolvedConsultationType,
          consultationFee: feeVal,
          activeFrom: form.activeFrom,
          inactiveFrom: form.inactiveFrom || null,
          status: form.status,
          remarks: form.remarks.trim() || undefined,
          supersedeOpenEnded: form.supersedeOpenEnded,
        });
        const supersededNote = res.supersededId
          ? ` Previous open-ended record #${res.supersededId} was ended on ${formatDateOnly(form.activeFrom)}.`
          : "";
        setSubmitMessage(
          `Consultation fee ${formatCurrency(res.row.consultation_fee)} saved for ${res.row.doctor_name}.${supersededNote}`,
        );
      }

      resetForm();
      await Promise.all([loadFees(), refreshSelectedDoctorSchedules()]);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to save consultation fee.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!confirmDeactivateRow) return;
    const targetStatus =
      confirmDeactivateRow.stored_status === "Inactive" ? "Active" : "Inactive";
    setIsTogglingStatus(true);
    setSubmitError("");
    setSubmitMessage("");
    try {
      const res = await toggleConsultationFeeStatusApi(hname, {
        id: confirmDeactivateRow.id,
        status: targetStatus,
      });
      setSubmitMessage(
        `Pricing record #${res.row.id} marked as ${res.row.status}.`,
      );
      if (editingRecord?.id === res.row.id) {
        resetForm();
      }
      setConfirmDeactivateRow(null);
      await Promise.all([loadFees(), refreshSelectedDoctorSchedules()]);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to update pricing status.",
      );
      setConfirmDeactivateRow(null);
    } finally {
      setIsTogglingStatus(false);
    }
  };

  const handleSortToggle = (column: string) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDir(column === "consultation_fee" ? "asc" : "desc");
    }
    setPage(1);
  };

  const inputCls =
    "h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800";
  const readonlyInputCls =
    "h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm font-medium text-gray-700 dark:border-gray-800 dark:bg-gray-800/60 dark:text-gray-300 cursor-not-allowed";
  const labelCls =
    "mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400";
  const hintCls = "mt-1.5 text-xs text-gray-500 dark:text-gray-400";

  const selectedDoctorTimeline = useMemo(() => {
    if (!selectedDoctor || !resolvedConsultationType) return [];
    return allDoctorScheduleRows
      .filter(
        (r) =>
          r.consultation_type.trim().toLowerCase() ===
          resolvedConsultationType.toLowerCase(),
      )
      .sort((a, b) => a.active_from.localeCompare(b.active_from));
  }, [allDoctorScheduleRows, selectedDoctor, resolvedConsultationType]);

  return (
    <PageLayout title="Masters - Consultant Doctor Management - Consultation Fee Management">
      {/* Main Form Card */}
      <section className="w-full min-w-0 rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-medium text-gray-800 dark:text-white/90">
              {editingRecord
                ? `Edit Consultation Fee (#${editingRecord.id})`
                : "Consultation Fee Management"}
            </h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Define doctor-specific consultation fees with inclusive Active From and exclusive Inactive From effective dates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {editingRecord && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
              >
                + New Pricing Rule
              </button>
            )}
            <Link
              href={hname ? `/${encodeURIComponent(hname)}/masters` : "/masters"}
              className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              Back to Masters
            </Link>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {submitMessage && (
            <div className="mb-5 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
              <span>{submitMessage}</span>
              <button
                type="button"
                onClick={() => setSubmitMessage("")}
                className="ml-4 text-xs font-bold hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {submitError && (
            <div className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              <span>{submitError}</span>
              <button
                type="button"
                onClick={() => setSubmitError("")}
                className="ml-4 text-xs font-bold hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {editingRecord && editingRecord.billed_count > 0 && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
              <strong>Snapshot Protection Notice:</strong> {editingRecord.billed_count} billed consultation invoice(s) already reference this pricing record. Updating these values will apply only to unbilled / new consultations and will never alter existing billed invoices.
            </div>
          )}

          {doctors.length === 0 && !isLoading && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
              No doctors found in{" "}
              <Link
                href={`/${encodeURIComponent(hname)}/masters/consultant-doctor-management/consultant-doctor`}
                className="font-semibold underline"
              >
                Consultant Doctor Master
              </Link>
              . Please create at least one doctor record first.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Doctor ID Dropdown */}
              <div>
                <label htmlFor="feeDoctorId" className={labelCls}>
                  Doctor ID <span className="text-red-500">*</span>
                </label>
                <select
                  id="feeDoctorId"
                  required
                  value={form.doctorId}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      doctorId: e.target.value,
                      supersedeOpenEnded: false,
                    }))
                  }
                  className={inputCls}
                >
                  <option value="">Select Doctor ID / Code</option>
                  {doctors.map((doc) => (
                    <option key={doc.id} value={String(doc.id)}>
                      {doc.code} — {doc.name}
                    </option>
                  ))}
                </select>
                <p className={hintCls}>Synced from Consultant Doctor Master</p>
              </div>

              {/* Doctor Name Dynamic Dropdown */}
              <div>
                <label htmlFor="feeDoctorName" className={labelCls}>
                  Doctor Name <span className="text-red-500">*</span>
                </label>
                <select
                  id="feeDoctorName"
                  required
                  value={form.doctorId}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      doctorId: e.target.value,
                      supersedeOpenEnded: false,
                    }))
                  }
                  className={inputCls}
                >
                  <option value="">Select Doctor Name</option>
                  {doctors.map((doc) => (
                    <option key={doc.id} value={String(doc.id)}>
                      {doc.name} ({doc.code})
                    </option>
                  ))}
                </select>
              </div>

              {/* Department Auto-Populated */}
              <div>
                <label htmlFor="feeDepartment" className={labelCls}>
                  Department
                </label>
                <input
                  id="feeDepartment"
                  type="text"
                  readOnly
                  value={selectedDoctor?.department || "—"}
                  placeholder="Auto-populated from doctor"
                  className={readonlyInputCls}
                />
                <p className={hintCls}>Auto-populated from selected doctor</p>
              </div>

              {/* Consultation Type */}
              <div>
                <label htmlFor="feeConsultationType" className={labelCls}>
                  Consultation Type <span className="text-red-500">*</span>
                </label>
                <select
                  id="feeConsultationType"
                  required
                  value={form.consultationType}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      consultationType: e.target.value,
                      supersedeOpenEnded: false,
                    }))
                  }
                  className={inputCls}
                >
                  {consultationTypeOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom Consultation Type</option>
                </select>
                {form.consultationType === "__custom__" && (
                  <input
                    type="text"
                    required
                    placeholder="Enter custom consultation type..."
                    value={form.customConsultationType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        customConsultationType: e.target.value,
                      }))
                    }
                    className={`${inputCls} mt-2`}
                  />
                )}
              </div>

              {/* Consultation Fee */}
              <div>
                <label htmlFor="feeAmount" className={labelCls}>
                  Consultation Fee ({currencySymbol}) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-gray-500">
                    {currencySymbol}
                  </span>
                  <input
                    id="feeAmount"
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    placeholder="e.g. 300"
                    value={form.consultationFee}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        consultationFee: e.target.value,
                      }))
                    }
                    className={`${inputCls} pl-8`}
                  />
                </div>
                <p className={hintCls}>Must be greater than zero</p>
              </div>

              {/* Status Automatic / Toggle */}
              <div>
                <label className={labelCls}>Status (Automatic / Toggle)</label>
                <div className="flex h-11 items-center justify-between rounded-lg border border-gray-300 px-3.5 dark:border-gray-700">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                        previewAutoStatus,
                      )}`}
                    >
                      {previewAutoStatus}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {form.status === "Inactive"
                        ? "Manually disabled"
                        : previewAutoStatus === "Scheduled"
                          ? "Future effective date"
                          : previewAutoStatus === "Expired"
                            ? "Past Inactive From"
                            : "Effective today"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        status: prev.status === "Active" ? "Inactive" : "Active",
                      }))
                    }
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      form.status === "Active"
                        ? "bg-gray-100 text-gray-700 hover:bg-red-50 hover:text-red-700 dark:bg-gray-800 dark:text-gray-300"
                        : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                    }`}
                  >
                    {form.status === "Active" ? "Set Inactive" : "Enable"}
                  </button>
                </div>
                <p className={hintCls}>
                  Activates &amp; expires automatically by effective dates
                </p>
              </div>

              {/* Active From */}
              <div>
                <label htmlFor="feeActiveFrom" className={labelCls}>
                  Active From (Inclusive) <span className="text-red-500">*</span>
                </label>
                <input
                  id="feeActiveFrom"
                  type="date"
                  required
                  value={form.activeFrom}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      activeFrom: e.target.value,
                      supersedeOpenEnded: false,
                    }))
                  }
                  className={inputCls}
                />
                <p className={hintCls}>
                  Effective starting 00:00 on this date
                </p>
              </div>

              {/* Inactive From */}
              <div>
                <label htmlFor="feeInactiveFrom" className={labelCls}>
                  Inactive From (Exclusive)
                </label>
                <input
                  id="feeInactiveFrom"
                  type="date"
                  min={form.activeFrom || undefined}
                  value={form.inactiveFrom}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      inactiveFrom: e.target.value,
                    }))
                  }
                  className={inputCls}
                />
                <p className={hintCls}>
                  Stops on this date (leave blank for open-ended)
                </p>
              </div>

              {/* Effective Date Lookup Tester */}
              <div>
                <label htmlFor="feePreviewDate" className={labelCls}>
                  Test Effective Price On Date
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="feePreviewDate"
                    type="date"
                    value={previewDate}
                    onChange={(e) => setPreviewDate(e.target.value)}
                    className={inputCls}
                  />
                  <div className="flex h-11 shrink-0 items-center rounded-lg border border-gray-200 bg-gray-50 px-3 text-xs font-semibold text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 min-w-[100px] justify-center">
                    {!selectedDoctor
                      ? "Select Doc"
                      : previewFeeResult?.loading
                        ? "..."
                        : previewFeeResult?.found && previewFeeResult.fee !== null
                          ? formatCurrency(previewFeeResult.fee)
                          : "No Rule"}
                  </div>
                </div>
                <p className={hintCls}>
                  Active From &le; Date &lt; Inactive From
                </p>
              </div>

              {/* Remarks */}
              <div className="lg:col-span-3">
                <label htmlFor="feeRemarks" className={labelCls}>
                  Remarks
                </label>
                <textarea
                  id="feeRemarks"
                  rows={2}
                  value={form.remarks}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, remarks: e.target.value }))
                  }
                  placeholder="Optional pricing notes (e.g., Seasonal revision, Specialist tariff)..."
                  className="w-full rounded-lg border border-gray-300 bg-transparent px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800"
                />
              </div>
            </div>

            {/* Real-time validation & Open-ended supersede helper */}
            {validationState.openEndedConflict && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
                <p className="font-medium">
                  Existing open-ended pricing record (#{validationState.openEndedConflict.id}:{" "}
                  {formatCurrency(validationState.openEndedConflict.consultation_fee)} from{" "}
                  {formatDateOnly(validationState.openEndedConflict.active_from)} with no end date) overlaps this start date.
                </p>
                <label className="mt-2.5 flex cursor-pointer items-center gap-2.5 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={form.supersedeOpenEnded}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        supersedeOpenEnded: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-amber-400 text-brand-500 focus:ring-brand-500"
                  />
                  <span>
                    Automatically end record #{validationState.openEndedConflict.id} on{" "}
                    {formatDateOnly(form.activeFrom)} (exclusive) and apply this new schedule from{" "}
                    {formatDateOnly(form.activeFrom)} without gaps or overlaps
                  </span>
                </label>
              </div>
            )}

            {validationState.hardConflicts.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
                <strong>Date Overlap Detected:</strong> Conflicts with record #
                {validationState.hardConflicts[0].id} (
                {formatCurrency(validationState.hardConflicts[0].consultation_fee)},{" "}
                {formatDateOnly(validationState.hardConflicts[0].active_from)} to{" "}
                {validationState.hardConflicts[0].inactive_from
                  ? formatDateOnly(validationState.hardConflicts[0].inactive_from)
                  : "No end date"}
                ). Overlapping date ranges are not allowed for the same doctor and consultation type.
              </div>
            )}

            {/* Existing Pricing Schedule Strip for Selected Doctor & Consultation Type */}
            {selectedDoctor && selectedDoctorTimeline.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-800 dark:bg-gray-900/30">
                <div className="mb-2.5 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400">
                    Existing Schedules — {selectedDoctor.name} ({resolvedConsultationType})
                  </h4>
                  <span className="text-xs text-gray-500">
                    {selectedDoctorTimeline.length} schedule(s)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedDoctorTimeline.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-gray-700 dark:bg-gray-900"
                    >
                      <span className="font-bold text-gray-900 dark:text-white">
                        {formatCurrency(item.consultation_fee)}
                      </span>
                      <span className="text-gray-500">
                        {formatDateOnly(item.active_from)} &rarr;{" "}
                        {item.inactive_from ? formatDateOnly(item.inactive_from) : "No end date"}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(
                          item.status,
                        )}`}
                      >
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Form Actions */}
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 pt-5 dark:border-gray-800">
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
              >
                {editingRecord ? "Cancel Edit" : "Clear Form"}
              </button>
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  doctors.length === 0 ||
                  validationState.hardConflicts.length > 0 ||
                  (Boolean(form.inactiveFrom) &&
                    Boolean(form.activeFrom) &&
                    form.inactiveFrom <= form.activeFrom)
                }
                className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting
                  ? "Saving..."
                  : editingRecord
                    ? "Update Pricing Record"
                    : "Save Consultation Fee"}
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Saved Pricing Records Table Section */}
      <section className="w-full min-w-0 rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-medium text-gray-800 dark:text-white/90">
              Saved Pricing Records
            </h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              All doctor consultation fee schedules ({total} matching record{total === 1 ? "" : "s"}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span>Hospital Date:</span>
            <span className="rounded-md bg-gray-100 px-2.5 py-1 font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200">
              {formatDateOnly(effectiveToday)}
            </span>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-6">
          {/* Filters Bar */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-white/[0.02] sm:grid-cols-2 lg:grid-cols-6">
            {/* Search by Doctor Name or Code */}
            <div className="lg:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Search Doctor / Code
              </label>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search doctor name or code..."
                className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
              />
            </div>

            {/* Department Filter */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Department
              </label>
              <select
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
              >
                <option value="All">All Departments</option>
                {departmentOptions.map((dep) => (
                  <option key={dep} value={dep}>
                    {dep}
                  </option>
                ))}
              </select>
            </div>

            {/* Status Filter */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Status
              </label>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Expired">Expired</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            {/* Effective Date Filter */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Effective On Date
              </label>
              <input
                type="date"
                value={effectiveDateFilter}
                onChange={(e) => {
                  setEffectiveDateFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
              />
            </div>

            {/* Sort By + Reset */}
            <div className="flex flex-col justify-end">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Sort By
              </label>
              <div className="flex h-9 items-center overflow-hidden rounded-lg border border-gray-300 bg-white dark:border-gray-700 dark:bg-gray-900">
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setPage(1);
                  }}
                  className="h-full flex-1 bg-transparent px-2 text-xs text-gray-700 focus:outline-hidden dark:text-gray-300"
                >
                  <option value="active_from">Active From</option>
                  <option value="inactive_from">Inactive From</option>
                  <option value="consultation_fee">Fee ({currencySymbol})</option>
                  <option value="created_at">Created Date</option>
                  <option value="id">ID</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setSortDir((prev) => (prev === "asc" ? "desc" : "asc"))
                  }
                  className="h-full border-l border-gray-300 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                  title="Toggle sort direction"
                >
                  {sortDir === "asc" ? "Asc ↑" : "Desc ↓"}
                </button>
              </div>
            </div>
          </div>

          {(searchQuery ||
            departmentFilter !== "All" ||
            statusFilter !== "All" ||
            effectiveDateFilter) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setDepartmentFilter("All");
                  setStatusFilter("All");
                  setEffectiveDateFilter("");
                  setPage(1);
                }}
                className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
              >
                Clear All Filters
              </button>
            </div>
          )}

          {/* Table */}
          {isLoading ? (
            <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
              Loading consultation fee records...
            </p>
          ) : rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 px-4 py-8 text-center text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400">
              No consultation fee pricing records match your criteria.
            </div>
          ) : (
            <div className="w-full min-w-0 overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
              <table className="w-full min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
                <thead className="bg-gray-50 dark:bg-gray-800/50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("id")}
                        className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                      >
                        ID {sortBy === "id" && (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Doctor Code
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Doctor Name
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Department
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Consultation Type
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("consultation_fee")}
                        className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                      >
                        Consultation Fee ({currencySymbol}){" "}
                        {sortBy === "consultation_fee" &&
                          (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("active_from")}
                        className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                      >
                        Active From{" "}
                        {sortBy === "active_from" && (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("inactive_from")}
                        className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                      >
                        Inactive From{" "}
                        {sortBy === "inactive_from" &&
                          (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Status
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Created By
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      <button
                        type="button"
                        onClick={() => handleSortToggle("created_at")}
                        className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                      >
                        Created Date{" "}
                        {sortBy === "created_at" && (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                  {rows.map((rec) => (
                    <tr
                      key={rec.id}
                      className="transition hover:bg-gray-50/70 dark:hover:bg-gray-900/30"
                    >
                      <td className="px-4 py-3 font-mono text-xs text-gray-500">
                        #{rec.id}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-600 dark:text-brand-400">
                        {rec.doctor_code}
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-white/90 whitespace-nowrap">
                        {rec.doctor_name}
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-300">
                        {rec.department || "—"}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300 whitespace-nowrap">
                        {rec.consultation_type}
                      </td>
                      <td className="px-4 py-3 font-bold text-gray-900 dark:text-white whitespace-nowrap">
                        {formatCurrency(rec.consultation_fee)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                        {formatDateOnly(rec.active_from)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                        {rec.inactive_from ? (
                          formatDateOnly(rec.inactive_from)
                        ) : (
                          <span className="text-xs italic text-gray-400">
                            No end date
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                            rec.status,
                          )}`}
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-400">
                        {rec.created_by || "—"}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">
                        {formatDateTime(rec.created_at, timezone)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingRecord(rec)}
                            title="View Details"
                            className="inline-flex h-8 items-center justify-center rounded-lg border border-gray-300 px-2.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(rec)}
                            title="Edit Record"
                            aria-label="Edit Record"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-brand-300 text-brand-600 transition hover:bg-brand-50 dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-500/10"
                          >
                            <PencilIcon className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeactivateRow(rec)}
                            className={`inline-flex h-8 items-center justify-center rounded-lg border px-2.5 text-xs font-medium transition ${
                              rec.stored_status === "Inactive"
                                ? "border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                                : "border-red-300 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-500/10"
                            }`}
                          >
                            {rec.stored_status === "Inactive"
                              ? "Activate"
                              : "Deactivate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {total > 0 && (
            <div className="flex flex-col gap-3 border-t border-gray-100 pt-4 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span>
                  Showing {(page - 1) * pageSize + 1}–
                  {Math.min(page * pageSize, total)} of {total} record(s)
                </span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                >
                  <option value={10}>10 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  Previous
                </button>
                <span className="px-2 font-semibold text-gray-800 dark:text-gray-200">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* View Pricing Details Modal */}
      {viewingRecord && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
            <div className="mb-4 flex items-center justify-between border-b border-gray-100 pb-3 dark:border-gray-800">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Pricing Record #{viewingRecord.id}
                </h3>
                <p className="text-xs text-gray-500">
                  {viewingRecord.doctor_name} ({viewingRecord.doctor_code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingRecord(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Department</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {viewingRecord.department || "—"}
                </p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Consultation Type</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {viewingRecord.consultation_type}
                </p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Consultation Fee</span>
                <p className="mt-1 text-base font-bold text-brand-600 dark:text-brand-400">
                  {formatCurrency(viewingRecord.consultation_fee)}
                </p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Effective Status</span>
                <div className="mt-1">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                      viewingRecord.status,
                    )}`}
                  >
                    {viewingRecord.status}
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Active From (Inclusive)</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {formatDateOnly(viewingRecord.active_from)}
                </p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Inactive From (Exclusive)</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {viewingRecord.inactive_from
                    ? formatDateOnly(viewingRecord.inactive_from)
                    : "No end date"}
                </p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Created By</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {viewingRecord.created_by || "—"}
                </p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Created Date</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {formatDateTime(viewingRecord.created_at, timezone)}
                </p>
              </div>
              <div className="col-span-2 rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="text-gray-500">Billed Invoices Snapshotted</span>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {viewingRecord.billed_count} invoice(s)
                </p>
              </div>
              {viewingRecord.remarks && (
                <div className="col-span-2 rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                  <span className="text-gray-500">Remarks</span>
                  <p className="mt-1 text-gray-800 dark:text-gray-200">
                    {viewingRecord.remarks}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
              <button
                type="button"
                onClick={() => {
                  const rec = viewingRecord;
                  setViewingRecord(null);
                  handleEdit(rec);
                }}
                className="rounded-lg border border-brand-300 px-4 py-2 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:border-brand-800 dark:text-brand-300"
              >
                Edit Record
              </button>
              <button
                type="button"
                onClick={() => setViewingRecord(null)}
                className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Deactivate / Activate Confirmation Modal */}
      {confirmDeactivateRow && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {confirmDeactivateRow.stored_status === "Inactive"
                ? "Reactivate Pricing Record?"
                : "Deactivate Pricing Record?"}
            </h3>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              {confirmDeactivateRow.stored_status === "Inactive"
                ? `Are you sure you want to reactivate pricing record #${confirmDeactivateRow.id} (${formatCurrency(confirmDeactivateRow.consultation_fee)}) for ${confirmDeactivateRow.doctor_name}?`
                : `Are you sure you want to deactivate pricing record #${confirmDeactivateRow.id} (${formatCurrency(confirmDeactivateRow.consultation_fee)}) for ${confirmDeactivateRow.doctor_name}?`}
            </p>
            <p className="mt-2 rounded-lg bg-gray-50 p-2.5 text-xs text-gray-500 dark:bg-gray-800 dark:text-gray-400">
              Effective range: {formatDateOnly(confirmDeactivateRow.active_from)} to{" "}
              {confirmDeactivateRow.inactive_from
                ? formatDateOnly(confirmDeactivateRow.inactive_from)
                : "No end date"}
              . Existing billed invoices will preserve their fee snapshot.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                disabled={isTogglingStatus}
                onClick={() => setConfirmDeactivateRow(null)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isTogglingStatus}
                onClick={() => void handleConfirmStatusToggle()}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50 ${
                  confirmDeactivateRow.stored_status === "Inactive"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {isTogglingStatus
                  ? "Updating..."
                  : confirmDeactivateRow.stored_status === "Inactive"
                    ? "Yes, Activate"
                    : "Yes, Deactivate"}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageLayout>
  );
}

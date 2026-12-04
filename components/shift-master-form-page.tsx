"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import {
  fetchShiftByIdApi,
  fetchShiftsApi,
  saveShiftApi,
  type ShiftImpactSummaryDto,
} from "@/lib/api";
import {
  computeShiftDurationMinutes,
  formatMinutesAsClock,
  formatMinutesAsHoursLabel,
  getAccessibleContrastTextColor,
  isOvernightShift,
  parseTimeToMinutes,
} from "@/lib/services/resource-calculations";

const COLOR_PRESETS = [
  "#0ea5e9",
  "#2563eb",
  "#4f46e5",
  "#6366f1",
  "#10b981",
  "#14b8a6",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#8b5cf6",
  "#334155",
];

type ShiftFormState = {
  shiftUid: string;
  shiftCode: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  displayOrder: number;
  color: string;
  isActive: boolean;
};

const EMPTY_FORM: ShiftFormState = {
  shiftUid: "",
  shiftCode: "",
  shiftName: "",
  startTime: "06:00",
  endTime: "14:00",
  breakMinutes: 0,
  displayOrder: 1,
  color: "#0ea5e9",
  isActive: true,
};

export function ShiftMasterFormPage({ shiftId }: { shiftId?: number }) {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const hname = String(params?.Hname ?? "");
  const { timezone } = useHospitalTimezone();

  const isEditMode = typeof shiftId === "number" && Number.isFinite(shiftId) && shiftId > 0;
  const returnTo = searchParams.get("returnTo") ?? "";
  const listUrl = `/${hname}/masters/administrative-general-masters/shift-master${
    returnTo ? `?${returnTo}` : ""
  }`;

  const [form, setForm] = useState<ShiftFormState>(EMPTY_FORM);
  const [initialSnapshot, setInitialSnapshot] = useState<string>(JSON.stringify(EMPTY_FORM));
  const [originalTimings, setOriginalTimings] = useState<{
    startTime: string;
    endTime: string;
    breakMinutes: number;
  } | null>(null);
  const [impact, setImpact] = useState<ShiftImpactSummaryDto | null>(null);
  const [applyToFutureAssignments, setApplyToFutureAssignments] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [validationError, setValidationError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const loadData = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      if (isEditMode && shiftId) {
        const res = await fetchShiftByIdApi(hname, shiftId);
        const s = res.shift;
        const loaded: ShiftFormState = {
          shiftUid: s.shiftUid,
          shiftCode: s.shiftCode,
          shiftName: s.shiftName,
          startTime: s.startTime.slice(0, 5),
          endTime: s.endTime.slice(0, 5),
          breakMinutes: s.breakMinutes,
          displayOrder: s.displayOrder,
          color: s.color || "#0ea5e9",
          isActive: s.isActive,
        };
        setForm(loaded);
        setInitialSnapshot(JSON.stringify(loaded));
        setOriginalTimings({
          startTime: loaded.startTime,
          endTime: loaded.endTime,
          breakMinutes: loaded.breakMinutes,
        });
        setImpact(res.impact);
      } else {
        const listRes = await fetchShiftsApi(hname);
        const nextOrder =
          listRes.shifts.reduce((max, item) => Math.max(max, item.displayOrder), 0) + 1;
        const initial: ShiftFormState = {
          ...EMPTY_FORM,
          displayOrder: nextOrder,
        };
        setForm(initial);
        setInitialSnapshot(JSON.stringify(initial));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load shift details");
    } finally {
      setLoading(false);
    }
  }, [hname, isEditMode, shiftId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const isDirty = useMemo(
    () => !loading && JSON.stringify(form) !== initialSnapshot,
    [form, initialSnapshot, loading],
  );

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const timingsChanged = Boolean(
    isEditMode &&
      originalTimings &&
      (originalTimings.startTime !== form.startTime ||
        originalTimings.endTime !== form.endTime ||
        originalTimings.breakMinutes !== form.breakMinutes),
  );

  const startMin = parseTimeToMinutes(form.startTime);
  const endMin = parseTimeToMinutes(form.endTime);
  const sameStartEnd = startMin !== null && endMin !== null && startMin === endMin;
  const grossMinutes = sameStartEnd
    ? 0
    : computeShiftDurationMinutes(form.startTime, form.endTime, 0);
  const netMinutes = sameStartEnd
    ? 0
    : computeShiftDurationMinutes(form.startTime, form.endTime, form.breakMinutes);
  const overnight = !sameStartEnd && isOvernightShift(form.startTime, form.endTime);
  const breakExceedsGross =
    !sameStartEnd && grossMinutes > 0 && form.breakMinutes >= grossMinutes;

  const badgeTextColor = getAccessibleContrastTextColor(form.color || "#0ea5e9");

  const handleNavigateBack = () => {
    if (isDirty && !window.confirm("You have unsaved changes. Discard changes and return to Shift Master?")) {
      return;
    }
    router.push(listUrl);
  };

  const saveShift = async (mode: "save" | "saveNext") => {
    setValidationError("");
    setError("");
    setSuccessMsg("");

    if (!form.shiftCode.trim()) {
      setValidationError("Shift Code is required.");
      return;
    }
    if (!form.shiftName.trim()) {
      setValidationError("Shift Name is required.");
      return;
    }
    if (sameStartEnd) {
      setValidationError("Start Time and End Time cannot be identical.");
      return;
    }
    if (breakExceedsGross) {
      setValidationError("Break duration must be strictly less than gross shift duration.");
      return;
    }

    setSaving(true);
    try {
      await saveShiftApi(hname, {
        ...(isEditMode && shiftId ? { id: shiftId } : {}),
        shiftCode: form.shiftCode.trim().toUpperCase(),
        shiftName: form.shiftName.trim(),
        startTime: form.startTime,
        endTime: form.endTime,
        breakMinutes: Number(form.breakMinutes) || 0,
        displayOrder: Number(form.displayOrder) || 1,
        color: form.color || "#0ea5e9",
        isActive: form.isActive,
        applyToFutureAssignments: timingsChanged ? applyToFutureAssignments : false,
      });
      if (mode === "saveNext" && !isEditMode) {
        const nextForm: ShiftFormState = {
          ...EMPTY_FORM,
          displayOrder: (Number(form.displayOrder) || 1) + 1,
        };
        setForm(nextForm);
        setInitialSnapshot(JSON.stringify(nextForm));
        setSuccessMsg("Duty shift saved. Ready to add the next shift.");
      } else {
        setInitialSnapshot(JSON.stringify(form));
        router.push(listUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save shift");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveShift("save");
  };

  return (
    <PageLayout title="Masters - Administrative General Masters - Shift Master">
      <div className="space-y-5">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {isEditMode ? `Edit Duty Shift — ${form.shiftName || "..."}` : "Add Duty Shift"}
            </h2>
            <span className="text-xs text-slate-500">
              {isEditMode ? "Edit Mode" : "Create Mode"} · {timezone}
            </span>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Loading shift configuration...
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6 p-6">
              {(error || validationError) && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                  {validationError || error}
                </div>
              )}
              {successMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
                  {successMsg}
                </div>
              )}

              {/* Section A: Shift Identity */}
              <section className="space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    A. Shift Identity
                  </h3>
                  <p className="text-xs text-slate-500">
                    Unique shift code and display sequence used across Duty Roster and Reports.
                  </p>
                </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Shift ID
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={form.shiftUid || "Auto-generated on save (e.g., SHF-004)"}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Shift Code <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={form.shiftCode}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, shiftCode: e.target.value.toUpperCase() }))
                    }
                    placeholder="e.g., M, E, N, G"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs uppercase focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Shift Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={form.shiftName}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, shiftName: e.target.value }))
                    }
                    placeholder="e.g., Morning Shift"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Display Order
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={form.displayOrder}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        displayOrder: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {/* Section B: Duty Timings */}
            <section className="border-t border-slate-100 pt-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">B. Duty Timings &amp; Break</h2>
                <p className="text-xs text-slate-500">
                  If End Time is earlier than Start Time, the shift automatically spans overnight (+1 day).
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Start Time <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={form.startTime}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, startTime: e.target.value }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                  {startMin !== null && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {formatMinutesAsClock(startMin)}
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    End Time <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={form.endTime}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, endTime: e.target.value }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                  {endMin !== null && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {formatMinutesAsClock(endMin)} {overnight ? "(+1 day)" : ""}
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Break Duration (Minutes)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={480}
                    value={form.breakMinutes}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        breakMinutes: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Live Timing Summary */}
              <div
                className={`rounded-xl border px-4 py-3 text-xs ${
                  sameStartEnd || breakExceedsGross
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-indigo-100 bg-indigo-50/70 text-indigo-950"
                }`}
              >
                {sameStartEnd ? (
                  <span className="font-semibold">
                    Start Time and End Time cannot be the same.
                  </span>
                ) : breakExceedsGross ? (
                  <span className="font-semibold">
                    Break ({form.breakMinutes}m) must be shorter than Gross Duration (
                    {formatMinutesAsHoursLabel(grossMinutes)}).
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      Gross Duration:{" "}
                      <strong>{formatMinutesAsHoursLabel(grossMinutes)}</strong>
                    </span>
                    <span>
                      Break: <strong>{form.breakMinutes}m</strong>
                    </span>
                    <span>
                      Net Paid Duty:{" "}
                      <strong>{formatMinutesAsHoursLabel(netMinutes)}</strong>
                    </span>
                    <span>
                      Handling:{" "}
                      <strong>{overnight ? "Overnight (+1 day)" : "Same-day shift"}</strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Future Roster Impact Warning when editing timings */}
              {timingsChanged && impact && impact.futureDutiesCount > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 space-y-2.5">
                  <div className="font-semibold">
                    Roster Timing Impact: {impact.futureDutiesCount} upcoming duty assignment
                    {impact.futureDutiesCount === 1 ? "" : "s"} currently use this shift
                    {impact.futurePublishedDutiesCount > 0
                      ? ` (${impact.futurePublishedDutiesCount} already published)`
                      : ""}
                    .
                  </div>
                  <p className="text-[11px] text-amber-800">
                    Historical and published roster entries always preserve their original snapshot timings.
                  </p>
                  <label className="flex items-center gap-2 font-medium text-amber-950">
                    <input
                      type="checkbox"
                      checked={applyToFutureAssignments}
                      onChange={(e) => setApplyToFutureAssignments(e.target.checked)}
                      className="h-4 w-4 rounded border-amber-400 text-indigo-600"
                    />
                    Apply updated timings to future draft/scheduled assignments
                  </label>
                </div>
              )}
            </section>

            {/* Section C: Shift Appearance */}
            <section className="border-t border-slate-100 pt-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">C. Shift Appearance</h2>
                <p className="text-xs text-slate-500">
                  Choose a badge color with automatic contrast text for Duty Roster cells.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 items-center">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Shift Badge Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {COLOR_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, color: hex }))}
                        style={{ backgroundColor: hex }}
                        className={`h-7 w-7 rounded-full border-2 transition ${
                          form.color.toLowerCase() === hex.toLowerCase()
                            ? "border-slate-900 scale-110"
                            : "border-white shadow-sm"
                        }`}
                        title={hex}
                      />
                    ))}
                    <input
                      type="color"
                      value={form.color}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, color: e.target.value }))
                      }
                      className="h-8 w-12 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
                      title="Custom Color"
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Live Badge Preview
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className="inline-flex h-8 min-w-[34px] items-center justify-center rounded-lg px-2.5 text-xs font-bold shadow-sm"
                      style={{
                        backgroundColor: form.color || "#0ea5e9",
                        color: badgeTextColor,
                      }}
                    >
                      {form.shiftCode.trim() || "SHF"}
                    </span>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {form.shiftName.trim() || "Shift Name Preview"}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {startMin !== null && endMin !== null
                          ? `${formatMinutesAsClock(startMin)} – ${formatMinutesAsClock(endMin)}${
                              overnight ? " (+1 day)" : ""
                            }`
                          : "—"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Section D: Shift Status */}
            <section className="border-t border-slate-100 pt-5 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">D. Shift Status</h2>
                <p className="text-xs text-slate-500">
                  Inactive shifts remain in historical reports but cannot be selected for new allocations.
                </p>
              </div>
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Active Shift (available for Duty Roster scheduling)
              </label>

              {isEditMode && !form.isActive && impact && impact.futureDutiesCount > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  Warning: {impact.futureDutiesCount} upcoming duty assignment
                  {impact.futureDutiesCount === 1 ? "" : "s"} reference this shift. Existing
                  historical &amp; published duties will remain intact.
                </div>
              )}
            </section>

            {/* Bottom Action Bar matching standard Masters */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
              <button
                type="button"
                onClick={handleNavigateBack}
                disabled={saving}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Back to Shift Master
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleNavigateBack}
                  disabled={saving}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  Cancel
                </button>
                {!isEditMode && (
                  <button
                    type="button"
                    disabled={saving || sameStartEnd || breakExceedsGross}
                    onClick={() => void saveShift("saveNext")}
                    className="inline-flex items-center justify-center rounded-lg border border-indigo-600 px-4 py-2.5 text-sm font-medium text-indigo-600 transition hover:bg-indigo-50 disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save Next"}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || sameStartEnd || breakExceedsGross}
                  className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? "Saving..." : isEditMode ? "Update" : "Save"}
                </button>
              </div>
            </div>
          </form>
        )}
        </div>
      </div>
    </PageLayout>
  );
}

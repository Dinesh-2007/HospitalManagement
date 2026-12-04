"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useRBAC } from "@/components/context/RBACContext";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import {
  fetchShiftByIdApi,
  fetchShiftsApi,
  initializeDefaultShiftsApi,
  saveShiftApi,
  type ShiftDto,
  type ShiftImpactSummaryDto,
} from "@/lib/api";
import {
  analyzeShiftCoverage24h,
  computeShiftDurationMinutes,
  formatMinutesAsClock,
  formatMinutesAsHoursLabel,
  getAccessibleContrastTextColor,
  parseTimeToMinutes,
} from "@/lib/services/resource-calculations";

const LIVE_TOPICS = ["resources"] as const;

function formatShiftTime(timeStr: string): string {
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return timeStr;
  return formatMinutesAsClock(mins);
}

export function ShiftMasterPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const hname = String(params?.Hname ?? "");
  const { timezone } = useHospitalTimezone();
  const { isAdmin, canAccess } = useRBAC();

  const canCreate =
    isAdmin ||
    canAccess("/resource-management/actions/shift-create") ||
    canAccess("/masters/administrative-general-masters/shift-master");
  const canEdit =
    isAdmin ||
    canAccess("/resource-management/actions/shift-edit") ||
    canAccess("/masters/administrative-general-masters/shift-master");
  const canDeactivate =
    isAdmin ||
    canAccess("/resource-management/actions/shift-deactivate") ||
    canAccess("/masters/administrative-general-masters/shift-master");

  const [shifts, setShifts] = useState<ShiftDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [initializing, setInitializing] = useState(false);

  // Small deactivation/reactivation confirmation dialog state
  const [statusDialogShift, setStatusDialogShift] = useState<ShiftDto | null>(null);
  const [statusImpact, setStatusImpact] = useState<ShiftImpactSummaryDto | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);

  const search = searchParams.get("q") ?? "";
  const statusFilter = searchParams.get("status") ?? "all";

  const updateFilterParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams.toString());
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      const qs = next.toString();
      router.replace(
        `/${hname}/masters/administrative-general-masters/shift-master${qs ? `?${qs}` : ""}`,
        { scroll: false },
      );
    },
    [hname, router, searchParams],
  );

  const loadShifts = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetchShiftsApi(hname);
      setShifts(res.shifts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load duty shifts");
    } finally {
      setLoading(false);
    }
  }, [hname]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadShifts();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadShifts]);

  useLiveRefresh(hname, LIVE_TOPICS, () => void loadShifts(), {
    enabled: Boolean(hname),
  });

  const filteredShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shifts.filter((s) => {
      if (statusFilter === "active" && !s.isActive) return false;
      if (statusFilter === "inactive" && s.isActive) return false;
      if (!q) return true;
      return (
        s.shiftName.toLowerCase().includes(q) ||
        s.shiftCode.toLowerCase().includes(q) ||
        s.shiftUid.toLowerCase().includes(q)
      );
    });
  }, [shifts, search, statusFilter]);

  const coverage24h = useMemo(() => analyzeShiftCoverage24h(shifts), [shifts]);

  const currentQueryString = searchParams.toString();
  const listReturnSuffix = currentQueryString
    ? `?returnTo=${encodeURIComponent(currentQueryString)}`
    : "";

  const handleInitDefaults = async () => {
    setInitializing(true);
    setError("");
    try {
      const res = await initializeDefaultShiftsApi(hname);
      setShifts(res.shifts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to initialize default shifts");
    } finally {
      setInitializing(false);
    }
  };

  const openStatusDialog = async (shift: ShiftDto) => {
    setStatusDialogShift(shift);
    setStatusImpact(null);
    setLoadingImpact(true);
    try {
      const detail = await fetchShiftByIdApi(hname, shift.id);
      setStatusImpact(detail.impact);
    } catch {
      setStatusImpact(null);
    } finally {
      setLoadingImpact(false);
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!statusDialogShift) return;
    setTogglingStatus(true);
    setError("");
    try {
      await saveShiftApi(hname, {
        id: statusDialogShift.id,
        shiftCode: statusDialogShift.shiftCode,
        shiftName: statusDialogShift.shiftName,
        startTime: statusDialogShift.startTime,
        endTime: statusDialogShift.endTime,
        breakMinutes: statusDialogShift.breakMinutes,
        color: statusDialogShift.color,
        displayOrder: statusDialogShift.displayOrder,
        isActive: !statusDialogShift.isActive,
      });
      setStatusDialogShift(null);
      await loadShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update shift status");
    } finally {
      setTogglingStatus(false);
    }
  };

  return (
    <PageLayout title="Masters - Administrative General Masters - Shift Master">
      <div className="space-y-5">
        {/* Subheader + Actions */}
        <div className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                Hospital Duty Shift Master
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Configure duty shifts, break deductions, and overnight transitions ({timezone}). Historical rosters retain snapshot timings.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {shifts.length === 0 && canCreate && (
                <button
                  type="button"
                  onClick={handleInitDefaults}
                  disabled={initializing}
                  className="rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  {initializing ? "Initializing..." : "Initialize Default Shifts"}
                </button>
              )}
              {canCreate && (
                <Link
                  href={`/${hname}/masters/administrative-general-masters/shift-master/new${listReturnSuffix}`}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
                >
                  + Add Shift
                </Link>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={search}
                onChange={(e) => updateFilterParam("q", e.target.value)}
                placeholder="Search shift name, code, or ID..."
                className="h-9 w-64 rounded-xl border border-gray-300 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
              <select
                value={statusFilter}
                onChange={(e) => updateFilterParam("status", e.target.value)}
                className="h-9 rounded-xl border border-gray-300 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                <option value="all">All Status</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
              </select>
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400">
              Showing {filteredShifts.length} of {shifts.length} shifts
            </div>
          </div>

          {/* Shift Master Table */}
          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-800/80 dark:text-gray-300">
                <tr>
                  <th className="whitespace-nowrap px-3 py-3">Shift ID</th>
                  <th className="whitespace-nowrap px-3 py-3">Code &amp; Name</th>
                  <th className="whitespace-nowrap px-3 py-3">Start Time</th>
                  <th className="whitespace-nowrap px-3 py-3">End Time</th>
                  <th className="whitespace-nowrap px-3 py-3">Break</th>
                  <th className="whitespace-nowrap px-3 py-3">Gross Duration</th>
                  <th className="whitespace-nowrap px-3 py-3">Net Duration</th>
                  <th className="whitespace-nowrap px-3 py-3">Overnight</th>
                  <th className="whitespace-nowrap px-3 py-3">Order</th>
                  <th className="whitespace-nowrap px-3 py-3">Status</th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-gray-900/40">
                {loading ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-gray-500">
                      Loading shifts...
                    </td>
                  </tr>
                ) : filteredShifts.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-gray-500">
                      No duty shifts match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredShifts.map((shift) => {
                    const grossMins = computeShiftDurationMinutes(
                      shift.startTime,
                      shift.endTime,
                      0,
                    );
                    const badgeTextColor = getAccessibleContrastTextColor(
                      shift.color || "#0ea5e9",
                    );
                    return (
                      <tr
                        key={shift.id}
                        className="hover:bg-gray-50/70 dark:hover:bg-gray-800/40"
                      >
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-gray-500 dark:text-gray-400">
                          {shift.shiftUid}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-lg px-2 text-xs font-bold shadow-xs"
                              style={{
                                backgroundColor: shift.color || "#0ea5e9",
                                color: badgeTextColor,
                              }}
                            >
                              {shift.shiftCode}
                            </span>
                            <span className="font-semibold text-gray-900 dark:text-white">
                              {shift.shiftName}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-medium text-gray-800 dark:text-gray-200">
                          {formatShiftTime(shift.startTime)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-medium text-gray-800 dark:text-gray-200">
                          <span>{formatShiftTime(shift.endTime)}</span>
                          {shift.isOvernight && (
                            <span className="ml-1.5 inline-flex whitespace-nowrap rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                              (+1 day)
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-gray-600 dark:text-gray-300">
                          {shift.breakMinutes}m
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-gray-600 dark:text-gray-300">
                          {formatMinutesAsHoursLabel(grossMins)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-gray-900 dark:text-white">
                          {formatMinutesAsHoursLabel(shift.durationMinutes)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {shift.isOvernight ? (
                            <span className="inline-flex whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                              Overnight (+1d)
                            </span>
                          ) : (
                            <span className="text-gray-400">Same day</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-gray-600 dark:text-gray-300">
                          {shift.displayOrder}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              shift.isActive
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                            }`}
                          >
                            {shift.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canEdit && (
                              <Link
                                href={`/${hname}/masters/administrative-general-masters/shift-master/${shift.id}${listReturnSuffix}`}
                                className="rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                              >
                                Edit
                              </Link>
                            )}
                            {canDeactivate && (
                              <button
                                type="button"
                                onClick={() => void openStatusDialog(shift)}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                                  shift.isActive
                                    ? "border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300 dark:hover:bg-rose-950/30"
                                    : "border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                                }`}
                              >
                                {shift.isActive ? "Deactivate" : "Activate"}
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

          {/* 24-Hour Shift Coverage Preview */}
          <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-800 dark:bg-gray-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200">
                  24-Hour Active Shift-Time Coverage Preview
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Visualizes configured shift timings across the 24-hour day (12:00 AM – 12:00 AM). This reflects shift schedule definitions, not live staff allocation.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                <span className="text-emerald-700 dark:text-emerald-400">
                  Covered: {formatMinutesAsHoursLabel(coverage24h.coveredMinutes)} ({coverage24h.coveragePercent}%)
                </span>
                <span
                  className={
                    coverage24h.gapMinutes > 0
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-gray-500 dark:text-gray-400"
                  }
                >
                  Gaps: {formatMinutesAsHoursLabel(coverage24h.gapMinutes)}
                </span>
                <span
                  className={
                    coverage24h.overlapMinutes > 0
                      ? "text-indigo-700 dark:text-indigo-400"
                      : "text-gray-500 dark:text-gray-400"
                  }
                >
                  Overlaps: {formatMinutesAsHoursLabel(coverage24h.overlapMinutes)}
                </span>
              </div>
            </div>

            {/* 24-Hour Timeline Bar */}
            <div className="space-y-1">
              <div className="flex h-6 w-full overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
                {coverage24h.segments.map((seg, idx) => {
                  const widthPct = ((seg.endMinute - seg.startMinute) / 1440) * 100;
                  const isGap = seg.shiftCodes.length === 0;
                  const isOverlap = seg.shiftCodes.length > 1;
                  const bg = isGap ? "#f1f5f9" : seg.primaryColor || "#0ea5e9";
                  const txtColor = isGap ? "#64748b" : getAccessibleContrastTextColor(bg);
                  return (
                    <div
                      key={`${seg.startMinute}-${idx}`}
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: bg,
                        color: txtColor,
                      }}
                      title={`${formatMinutesAsClock(seg.startMinute)} – ${formatMinutesAsClock(seg.endMinute)}: ${
                        isGap ? "Uncovered Gap" : seg.shiftCodes.join(" + ")
                      }`}
                      className={`flex items-center justify-center truncate border-r border-white/40 px-1 text-[10px] font-bold last:border-r-0 ${
                        isOverlap ? "ring-1 ring-inset ring-white/70" : ""
                      }`}
                    >
                      {widthPct >= 6
                        ? isGap
                          ? "Gap"
                          : seg.shiftCodes.join("+")
                        : ""}
                    </div>
                  );
                })}
              </div>
              <div className="relative h-4 text-[10px] font-medium text-gray-400">
                <span className="absolute left-0">12:00 AM</span>
                <span className="absolute left-1/4 -translate-x-1/2">06:00 AM</span>
                <span className="absolute left-1/2 -translate-x-1/2">12:00 PM</span>
                <span className="absolute left-3/4 -translate-x-1/2">06:00 PM</span>
                <span className="absolute right-0">12:00 AM</span>
              </div>
            </div>

            {(coverage24h.gaps.length > 0 || coverage24h.overlaps.length > 0) && (
              <div className="flex flex-wrap gap-2 text-[11px]">
                {coverage24h.gaps.map((g, i) => (
                  <span
                    key={`gap-${i}`}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
                  >
                    Coverage Gap: {g.label}
                  </span>
                ))}
                {coverage24h.overlaps.map((o, i) => (
                  <span
                    key={`ov-${i}`}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-indigo-800 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-300"
                  >
                    Shift Overlap ({o.shiftCodes.join(" + ")}): {o.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Small Confirmation Dialog for Deactivate / Activate */}
      {statusDialogShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-800 dark:bg-gray-900">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {statusDialogShift.isActive ? "Deactivate Duty Shift" : "Reactivate Duty Shift"}
            </h3>
            <p className="text-xs text-gray-600 dark:text-gray-300">
              {statusDialogShift.isActive
                ? `Are you sure you want to deactivate "${statusDialogShift.shiftName}" (${statusDialogShift.shiftCode})? It will no longer appear for new roster allocations.`
                : `Reactivate "${statusDialogShift.shiftName}" (${statusDialogShift.shiftCode}) so it can be allocated in Duty Roster?`}
            </p>

            {loadingImpact ? (
              <div className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                Checking active roster assignments...
              </div>
            ) : (
              statusImpact &&
              statusDialogShift.isActive &&
              statusImpact.futureDutiesCount > 0 && (
                <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                  <div className="font-semibold">
                    Roster Dependency Warning: {statusImpact.futureDutiesCount} upcoming duty
                    assignment{statusImpact.futureDutiesCount === 1 ? "" : "s"} use this shift
                    {statusImpact.futurePublishedDutiesCount > 0
                      ? ` (${statusImpact.futurePublishedDutiesCount} published)`
                      : ""}
                    .
                  </div>
                  <div className="text-[11px] text-amber-800 dark:text-amber-400">
                    Historical and published roster records will remain preserved.
                  </div>
                </div>
              )
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStatusDialogShift(null)}
                disabled={togglingStatus}
                className="rounded-xl border border-gray-300 px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmStatusToggle()}
                disabled={togglingStatus}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  statusDialogShift.isActive
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                {togglingStatus
                  ? "Updating..."
                  : statusDialogShift.isActive
                    ? "Confirm Deactivate"
                    : "Confirm Activate"}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageLayout>
  );
}

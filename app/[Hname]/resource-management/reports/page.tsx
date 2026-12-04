"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import { useRBAC } from "@/components/context/RBACContext";
import { FormattedDateTime } from "@/components/ui/formatted-date-time";
import { formatDateOnly } from "@/lib/date-format";
import {
  addDaysToIsoDate,
  getMonthCalendarDays,
  getWeekCalendarDays,
} from "@/lib/services/resource-calculations";
import {
  exportResourceReportToExcel,
  exportResourceReportToPdf,
} from "@/lib/resource-export";
import {
  fetchResourceReportApi,
  type ResourceReportResponseDto,
  type ResourceReportType,
} from "@/lib/api";

const REPORT_TABS: Array<{ key: ResourceReportType; label: string }> = [
  { key: "daily-duty", label: "Daily Duty Report" },
  { key: "weekly-roster", label: "Weekly Roster" },
  { key: "monthly-roster", label: "Monthly Roster" },
  { key: "department-coverage", label: "Dept Coverage" },
  { key: "staff-availability", label: "Staff Availability" },
  { key: "leave", label: "Leave Report" },
  { key: "duty-hours", label: "Scheduled Duty Hours" },
];

export default function ResourceReportsPage() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const { todayDate, timezone } = useHospitalTimezone();
  const { isAdmin, canAccess } = useRBAC();

  const [reportType, setReportType] = useState<ResourceReportType>("daily-duty");
  const [fromDate, setFromDate] = useState(todayDate);
  const [toDate, setToDate] = useState(todayDate);
  const [departmentId, setDepartmentId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [shiftId, setShiftId] = useState("");
  const [includeDrafts, setIncludeDrafts] = useState(false);

  const [report, setReport] = useState<ResourceReportResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<"pdf" | "excel" | null>(null);
  const [error, setError] = useState("");

  const canExport = isAdmin || canAccess("/resource-management/actions/export-reports");

  const loadReport = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      const data = await fetchResourceReportApi(hname, {
        reportType,
        fromDate,
        toDate,
        departmentId: departmentId ? Number(departmentId) : null,
        categoryId: categoryId ? Number(categoryId) : null,
        staffId: staffId ? Number(staffId) : null,
        shiftId: shiftId ? Number(shiftId) : null,
        includeDrafts,
      });
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load resource report.");
    } finally {
      setLoading(false);
    }
  }, [hname, reportType, fromDate, toDate, departmentId, categoryId, staffId, shiftId, includeDrafts]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadReport();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadReport]);

  const applyDatePreset = (preset: "today" | "yesterday" | "week" | "month") => {
    if (preset === "today") {
      setFromDate(todayDate);
      setToDate(todayDate);
    } else if (preset === "yesterday") {
      const y = addDaysToIsoDate(todayDate, -1);
      setFromDate(y);
      setToDate(y);
    } else if (preset === "week") {
      const w = getWeekCalendarDays(todayDate);
      setFromDate(w[0] ?? todayDate);
      setToDate(w[w.length - 1] ?? todayDate);
    } else {
      const m = getMonthCalendarDays(todayDate.slice(0, 7));
      setFromDate(m[0] ?? todayDate);
      setToDate(m[m.length - 1] ?? todayDate);
    }
  };

  const appliedFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (departmentId && report) {
      parts.push(
        `Dept: ${report.filters.departments.find((d) => String(d.id) === departmentId)?.name ?? departmentId}`,
      );
    }
    if (categoryId && report) {
      parts.push(
        `Category: ${report.filters.categories.find((c) => String(c.id) === categoryId)?.name ?? categoryId}`,
      );
    }
    if (shiftId && report) {
      parts.push(
        `Shift: ${report.filters.shifts.find((s) => String(s.id) === shiftId)?.shiftName ?? shiftId}`,
      );
    }
    if (staffId && report) {
      parts.push(
        `Staff: ${report.filters.staffList.find((s) => String(s.id) === staffId)?.name ?? staffId}`,
      );
    }
    if (includeDrafts) parts.push("Includes Drafts");
    return parts.join(" | ") || "None (All records)";
  }, [departmentId, categoryId, shiftId, staffId, includeDrafts, report]);

  const handleExportPdf = async () => {
    if (!report) return;
    setExporting("pdf");
    try {
      await exportResourceReportToPdf(report, appliedFiltersSummary);
    } finally {
      setExporting(null);
    }
  };

  const handleExportExcel = async () => {
    if (!report) return;
    setExporting("excel");
    try {
      await exportResourceReportToExcel(report, appliedFiltersSummary);
    } finally {
      setExporting(null);
    }
  };

  return (
    <PageLayout title="Resource Reports">
      <div className="space-y-4">
        {/* Header & Export Actions */}
        <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60 lg:flex-row lg:items-center lg:justify-between print:hidden">
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">
              Resource Utilization & Roster Reports
            </h1>
            <p className="text-xs text-gray-500">
              Audit-safe operational reports using historical shift snapshots and effective staffing requirements ({timezone}).
            </p>
          </div>
          {canExport && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!report || exporting !== null}
                onClick={() => void handleExportPdf()}
                className="h-9 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-45 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300"
              >
                {exporting === "pdf" ? "Generating PDF..." : "Download PDF"}
              </button>
              <button
                type="button"
                disabled={!report || exporting !== null}
                onClick={() => void handleExportExcel()}
                className="h-9 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-45 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300"
              >
                {exporting === "excel" ? "Building .xlsx..." : "Export Excel (.xlsx)"}
              </button>
              <button
                type="button"
                disabled={!report}
                onClick={() => window.print()}
                className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
              >
                Print
              </button>
            </div>
          )}
        </div>

        {/* Report Type Selector */}
        <div className="flex flex-wrap gap-1.5 rounded-2xl bg-gray-100 p-1.5 dark:bg-gray-800 print:hidden">
          {REPORT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setReportType(t.key)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                reportType === t.key
                  ? "bg-white text-gray-900 shadow-xs dark:bg-gray-700 dark:text-white"
                  : "text-gray-600 hover:text-gray-900 dark:text-gray-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="space-y-2.5 rounded-2xl border border-gray-200 bg-white p-4 text-xs dark:border-gray-800 dark:bg-gray-900/60 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-gray-500 mr-1">Quick Period:</span>
            <button type="button" onClick={() => applyDatePreset("today")} className="rounded bg-gray-100 px-2 py-1 hover:bg-gray-200 dark:bg-gray-800">Today</button>
            <button type="button" onClick={() => applyDatePreset("yesterday")} className="rounded bg-gray-100 px-2 py-1 hover:bg-gray-200 dark:bg-gray-800">Yesterday</button>
            <button type="button" onClick={() => applyDatePreset("week")} className="rounded bg-gray-100 px-2 py-1 hover:bg-gray-200 dark:bg-gray-800">Selected Week</button>
            <button type="button" onClick={() => applyDatePreset("month")} className="rounded bg-gray-100 px-2 py-1 hover:bg-gray-200 dark:bg-gray-800">Selected Month</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            />
            <span className="text-gray-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            />
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Departments</option>
              {report?.filters.departments.map((d) => (
                <option key={d.id} value={String(d.id)}>{d.name}</option>
              ))}
            </select>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Categories</option>
              {report?.filters.categories.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
            <select
              value={shiftId}
              onChange={(e) => setShiftId(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Shifts</option>
              {report?.filters.shifts.map((s) => (
                <option key={s.id} value={String(s.id)}>{s.shiftCode} – {s.shiftName}</option>
              ))}
            </select>
            <select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Staff Members</option>
              {report?.filters.staffList.map((s) => (
                <option key={s.id} value={String(s.id)}>{s.name} ({s.code})</option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 font-medium text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={includeDrafts}
                onChange={(e) => setIncludeDrafts(e.target.checked)}
              />
              Include Drafts
            </label>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Draft Warning Banner */}
        {report?.includesDrafts && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-300">
            Notice: This report includes unpublished Draft duty assignments alongside Published schedules.
          </div>
        )}

        {/* Printable Report Container */}
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60">
          {report && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3 text-xs dark:border-gray-800">
              <div>
                <div className="text-sm font-bold text-gray-900 dark:text-white">
                  {report.hospital.name} · {REPORT_TABS.find((t) => t.key === reportType)?.label}
                </div>
                <div className="text-gray-500">
                  Period: {formatDateOnly(report.fromDate)} – {formatDateOnly(report.toDate)} · Filters: {appliedFiltersSummary}
                </div>
              </div>
              <div className="text-right text-[11px] text-gray-500">
                <div>Generated by: {report.generatedBy}</div>
                <div><FormattedDateTime value={report.generatedAt} /></div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs text-gray-500">Loading report...</div>
          ) : !report ? null : (
            <div className="overflow-x-auto">
              {reportType === "daily-duty" && (
                <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr>
                      <th className="px-3 py-2 text-left">Duty Date</th>
                      <th className="px-3 py-2 text-left">Department</th>
                      <th className="px-3 py-2 text-left">Shift & Timings</th>
                      <th className="px-3 py-2 text-left">Staff ID</th>
                      <th className="px-3 py-2 text-left">Staff Name</th>
                      <th className="px-3 py-2 text-left">Category</th>
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2 text-right">Scheduled Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {report.dailyDutyRows.length === 0 ? (
                      <tr><td colSpan={8} className="py-8 text-center text-gray-500">No duty assignments found.</td></tr>
                    ) : (
                      report.dailyDutyRows.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2">{r.dutyDate}</td>
                          <td className="px-3 py-2 font-medium">{r.departmentName}</td>
                          <td className="px-3 py-2">
                            {r.entryType === "WEEKLY_OFF"
                              ? "OFF (Weekly Off)"
                              : `${r.shiftCode} (${r.startTime}–${r.endTime}${r.isOvernight ? "+1d" : ""})`}
                          </td>
                          <td className="px-3 py-2 font-mono">{r.staffCode}</td>
                          <td className="px-3 py-2 font-semibold">{r.staffName}</td>
                          <td className="px-3 py-2">{r.categoryName}</td>
                          <td className="px-3 py-2">
                            {r.rosterStatus}{r.conflictFlag ? " (Conflict)" : ""}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {(r.durationMinutes / 60).toFixed(2)}h
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {reportType === "weekly-roster" && (
                <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr>
                      <th className="px-3 py-2 text-left">Staff</th>
                      <th className="px-3 py-2 text-left">Category / Dept</th>
                      {report.dates.map((d) => (
                        <th key={d} className="px-2 py-2 text-center">{d.slice(5)}</th>
                      ))}
                      <th className="px-3 py-2 text-right">Total Sched Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {report.weeklyRosterRows.map((r) => (
                      <tr key={r.staffId}>
                        <td className="px-3 py-2 font-semibold">{r.staffName} <span className="font-mono text-[10px] text-gray-400">({r.staffCode})</span></td>
                        <td className="px-3 py-2">{r.categoryName} · {r.departmentName}</td>
                        {report.dates.map((d) => (
                          <td key={d} className="px-2 py-2 text-center font-medium">
                            {r.cells[d]?.label ?? "—"}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right font-bold">{r.totalScheduledHoursLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {reportType === "monthly-roster" && (
                <table className="min-w-full divide-y divide-gray-200 text-[11px] dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr>
                      <th className="px-2 py-2 text-left">Staff</th>
                      {report.dates.map((d) => (
                        <th key={d} className="px-1 py-2 text-center">{d.slice(8, 10)}</th>
                      ))}
                      {report.shiftLegend.map((sh) => (
                        <th key={sh.code} className="px-1.5 py-2 text-center">{sh.code}</th>
                      ))}
                      <th className="px-2 py-2 text-center">Duties</th>
                      <th className="px-2 py-2 text-center">OFF</th>
                      <th className="px-2 py-2 text-center">L</th>
                      <th className="px-2 py-2 text-right">Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {report.monthlyRosterRows.map((r) => (
                      <tr key={r.staffId}>
                        <td className="px-2 py-1.5 font-semibold whitespace-nowrap">{r.staffName}</td>
                        {report.dates.map((d) => (
                          <td key={d} className="px-1 py-1.5 text-center">{r.days[d] ?? "—"}</td>
                        ))}
                        {report.shiftLegend.map((sh) => (
                          <td key={sh.code} className="px-1.5 py-1.5 text-center font-semibold">
                            {r.shiftCounts[sh.code] ?? 0}
                          </td>
                        ))}
                        <td className="px-2 py-1.5 text-center font-bold">{r.totalDuties}</td>
                        <td className="px-2 py-1.5 text-center">{r.weeklyOffCount}</td>
                        <td className="px-2 py-1.5 text-center text-red-600">{r.leaveCount}</td>
                        <td className="px-2 py-1.5 text-right font-bold">{r.totalScheduledHours}h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {reportType === "department-coverage" && (
                <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr>
                      <th className="px-3 py-2 text-left">Department</th>
                      <th className="px-3 py-2 text-left">Staff Category</th>
                      <th className="px-3 py-2 text-left">Shift</th>
                      <th className="px-3 py-2 text-center">Required Pos</th>
                      <th className="px-3 py-2 text-center">Allocated Pos</th>
                      <th className="px-3 py-2 text-center">Shortage</th>
                      <th className="px-3 py-2 text-center">Excess</th>
                      <th className="px-3 py-2 text-center">Coverage %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {report.coverageRows.length === 0 ? (
                      <tr><td colSpan={8} className="py-8 text-center text-gray-500">No staffing requirements effective during this period.</td></tr>
                    ) : (
                      report.coverageRows.map((c, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-semibold">{c.departmentName}</td>
                          <td className="px-3 py-2">{c.categoryName}</td>
                          <td className="px-3 py-2">{c.shiftCode} – {c.shiftName}</td>
                          <td className="px-3 py-2 text-center">{c.requiredPositions}</td>
                          <td className="px-3 py-2 text-center font-semibold">{c.allocatedPositions}</td>
                          <td className={`px-3 py-2 text-center font-bold ${c.shortage > 0 ? "text-red-600" : ""}`}>{c.shortage}</td>
                          <td className="px-3 py-2 text-center">{c.excess}</td>
                          <td className="px-3 py-2 text-center font-bold">{c.coveragePercent === null ? "N/A" : `${c.coveragePercent}%`}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {reportType === "staff-availability" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6 text-xs">
                    <div className="rounded-lg border p-2.5"><span className="block text-gray-400">Active</span><strong>{report.availabilitySummary.totalActiveStaff}</strong></div>
                    <div className="rounded-lg border p-2.5"><span className="block text-gray-400">Available</span><strong className="text-emerald-600">{report.availabilitySummary.availableStaff}</strong></div>
                    <div className="rounded-lg border p-2.5"><span className="block text-gray-400">Allocated</span><strong className="text-brand-600">{report.availabilitySummary.allocatedStaff}</strong></div>
                    <div className="rounded-lg border p-2.5"><span className="block text-gray-400">Unallocated</span><strong className="text-amber-600">{report.availabilitySummary.unallocatedStaff}</strong></div>
                    <div className="rounded-lg border p-2.5"><span className="block text-gray-400">On Leave</span><strong className="text-red-600">{report.availabilitySummary.staffOnLeave}</strong></div>
                    <div className="rounded-lg border p-2.5"><span className="block text-gray-400">Weekly Off</span><strong>{report.availabilitySummary.staffOnWeeklyOff}</strong></div>
                  </div>
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 dark:bg-gray-800">
                      <tr>
                        <th className="px-3 py-2 text-left">Staff</th>
                        <th className="px-3 py-2 text-left">Category</th>
                        <th className="px-3 py-2 text-left">Primary Dept</th>
                        <th className="px-3 py-2 text-left">Status</th>
                        <th className="px-3 py-2 text-left">Assigned Shift</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {report.availabilitySummary.staffRecords.map((s) => (
                        <tr key={s.staffId}>
                          <td className="px-3 py-2 font-semibold">{s.staffName} ({s.staffCode})</td>
                          <td className="px-3 py-2">{s.categoryName}</td>
                          <td className="px-3 py-2">{s.primaryDepartmentName}</td>
                          <td className="px-3 py-2 font-semibold">{s.statusTag}</td>
                          <td className="px-3 py-2">{s.assignedShiftLabel ? `${s.assignedShiftLabel} (${s.assignedDepartmentName})` : s.leaveLabel ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {reportType === "leave" && (
                <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr>
                      <th className="px-3 py-2 text-left">Staff</th>
                      <th className="px-3 py-2 text-left">Leave Type</th>
                      <th className="px-3 py-2 text-left">Period</th>
                      <th className="px-3 py-2 text-center">Days</th>
                      <th className="px-3 py-2 text-center">Affected Duties</th>
                      <th className="px-3 py-2 text-left">Replacement Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {report.leaveRows.map((l) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2 font-semibold">{l.staffName} ({l.staffCode})</td>
                        <td className="px-3 py-2">{l.leaveTypeName}</td>
                        <td className="px-3 py-2">{l.fromDate} → {l.toDate}</td>
                        <td className="px-3 py-2 text-center">{l.durationDays}</td>
                        <td className="px-3 py-2 text-center">{l.conflictingAssignments.length}</td>
                        <td className="px-3 py-2">{l.replacementStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {reportType === "duty-hours" && (
                <div className="space-y-2">
                  <div className="rounded-lg bg-blue-50 px-3 py-2 text-[11px] text-blue-800 dark:bg-blue-950/30 dark:text-blue-300">
                    Note: Hours shown represent <strong>Scheduled Duty Hours</strong> derived from published roster assignments (not actual biometric/payroll attendance).
                  </div>
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 dark:bg-gray-800">
                      <tr>
                        <th className="px-3 py-2 text-left">Staff</th>
                        <th className="px-3 py-2 text-left">Category & Dept</th>
                        <th className="px-3 py-2 text-center">Shift Count</th>
                        <th className="px-3 py-2 text-right">Scheduled Duty Hrs</th>
                        <th className="px-3 py-2 text-right">Scheduled Break Hrs</th>
                        <th className="px-3 py-2 text-center">Weekly Off</th>
                        <th className="px-3 py-2 text-center">Leave Days</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {report.dutyHoursRows.map((r) => (
                        <tr key={r.staffId}>
                          <td className="px-3 py-2 font-semibold">{r.staffName} ({r.staffCode})</td>
                          <td className="px-3 py-2">{r.categoryName} · {r.departmentName}</td>
                          <td className="px-3 py-2 text-center">{r.assignedShiftCount}</td>
                          <td className="px-3 py-2 text-right font-bold">{r.scheduledDutyHours}h</td>
                          <td className="px-3 py-2 text-right">{r.scheduledBreakHours}h</td>
                          <td className="px-3 py-2 text-center">{r.weeklyOffCount}</td>
                          <td className="px-3 py-2 text-center">{r.leaveCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </PageLayout>
  );
}

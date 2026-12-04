"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import { FormattedDateTime } from "@/components/ui/formatted-date-time";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import {
  fetchResourceDashboardApi,
  type DashboardStaffBreakdownItem,
  type ResourceDashboardDto,
} from "@/lib/api";

const LIVE_TOPICS = ["resources"] as const;

function formatIsoDateDisplay(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return dt.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function coverageBadge(status: string, pct: number | null) {
  if (status === "unconfigured" || pct === null) {
    return (
      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-400">
        Not Configured
      </span>
    );
  }
  if (status === "satisfied") {
    return (
      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        {pct}% Satisfied
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        {pct}% Partial
      </span>
    );
  }
  return (
    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300">
      {pct}% Shortage
    </span>
  );
}

export default function ResourceDashboardPage() {
  const params = useParams();
  const router = useRouter();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const encodedHname = encodeURIComponent(hname);
  const { todayDate, timezone } = useHospitalTimezone();

  const [date, setDate] = useState(todayDate);
  const [departmentId, setDepartmentId] = useState<string>("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [shiftId, setShiftId] = useState<string>("");
  const [data, setData] = useState<ResourceDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [drawerFilter, setDrawerFilter] = useState<{
    title: string;
    items: DashboardStaffBreakdownItem[];
  } | null>(null);
  const [expandedDeptId, setExpandedDeptId] = useState<number | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetchResourceDashboardApi(hname, {
        date,
        departmentId: departmentId ? Number(departmentId) : null,
        categoryId: categoryId ? Number(categoryId) : null,
        shiftId: shiftId ? Number(shiftId) : null,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load resource dashboard.");
    } finally {
      setLoading(false);
    }
  }, [hname, date, departmentId, categoryId, shiftId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadDashboard]);

  useLiveRefresh(hname, LIVE_TOPICS, loadDashboard, { enabled: Boolean(hname) });

  const openStaffFilter = useCallback(
    (title: string, predicate: (item: DashboardStaffBreakdownItem) => boolean) => {
      if (!data) return;
      setDrawerFilter({
        title,
        items: data.staffBreakdown.filter(predicate),
      });
    },
    [data],
  );

  const kpiCards = useMemo(() => {
    if (!data) return [];
    const s = data.summary;
    const reqConfigured = data.hasConfiguration.hasRequirements;
    return [
      {
        label: "Total Active Staff",
        value: String(s.totalActiveStaff),
        isTextValue: false,
        accent: "text-gray-900 dark:text-white",
        onClick: () => openStaffFilter("All Active Staff", () => true),
      },
      {
        label: "Available Staff",
        value: String(s.availableStaff),
        isTextValue: false,
        accent: "text-emerald-600 dark:text-emerald-400",
        onClick: () =>
          openStaffFilter(
            "Available Staff (Excl. Leave & Weekly Off)",
            (i) => i.statusTag === "Available" || i.statusTag === "Allocated",
          ),
      },
      {
        label: data.dateMode === "future" ? "Planned Allocated" : "Allocated Staff",
        value: String(s.allocatedStaff),
        isTextValue: false,
        accent: "text-brand-600 dark:text-brand-400",
        onClick: () => openStaffFilter("Allocated Staff (Published Roster)", (i) => i.statusTag === "Allocated"),
      },
      {
        label: "Unallocated Eligible",
        value: String(s.unallocatedStaff),
        isTextValue: false,
        accent: "text-amber-600 dark:text-amber-400",
        onClick: () => openStaffFilter("Unallocated Eligible Staff", (i) => i.statusTag === "Available"),
      },
      {
        label: "Staff on Leave",
        value: String(s.staffOnLeave),
        isTextValue: false,
        accent: "text-red-600 dark:text-red-400",
        onClick: () => openStaffFilter("Staff on Recorded Leave", (i) => i.statusTag === "On Leave"),
      },
      {
        label: "Weekly Off",
        value: String(s.staffOnWeeklyOff),
        isTextValue: false,
        accent: "text-slate-600 dark:text-slate-400",
        onClick: () => openStaffFilter("Staff on Weekly Off", (i) => i.statusTag === "Weekly Off"),
      },
      {
        label: "Staffing Shortage",
        value: reqConfigured ? String(s.staffingShortage) : "Not Configured",
        isTextValue: !reqConfigured,
        accent: !reqConfigured
          ? "text-gray-500 dark:text-gray-400"
          : s.staffingShortage > 0
            ? "text-red-600 dark:text-red-400"
            : "text-teal-600 dark:text-teal-400",
        onClick: () =>
          router.push(
            reqConfigured
              ? `/${encodedHname}/resource-management/duty-roster?date=${encodeURIComponent(date)}`
              : `/${encodedHname}/resource-management/duty-roster?tab=requirements`,
          ),
      },
    ];
  }, [data, encodedHname, date, router, openStaffFilter]);

  return (
    <PageLayout title="Resource Dashboard">
      <div className="space-y-5">
        {/* Header & Filters */}
        <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">
                Resource Availability Dashboard
              </h1>
              {data?.dateMode === "future" && (
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  Planned Schedule (Future)
                </span>
              )}
              {data?.dateMode === "historical" && (
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                  Historical Record
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              Timezone: {timezone} ·{" "}
              {data?.lastUpdated ? (
                <>
                  Last updated: <FormattedDateTime value={data.lastUpdated} />
                </>
              ) : (
                "Live database view"
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-800 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-white">
              <span>{formatIsoDateDisplay(date)}</span>
              <span className="text-gray-400">📅</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-label="Select dashboard date"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Departments</option>
              {data?.departments.map((d) => (
                <option key={d.id} value={String(d.id)}>{d.name}</option>
              ))}
            </select>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Categories</option>
              {data?.categories.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
            <select
              value={shiftId}
              onChange={(e) => setShiftId(e.target.value)}
              className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All Shifts</option>
              {data?.shifts.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.shiftCode} – {s.shiftName}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              Refresh
            </button>
            <Link
              href={`/${encodedHname}/resource-management/duty-roster?date=${encodeURIComponent(date)}`}
              className="inline-flex h-9 items-center rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white hover:bg-brand-600"
            >
              Open Duty Roster →
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Helpful Setup Guide Banner when unconfigured or roster not yet allocated */}
        {data &&
          (!data.hasConfiguration.hasStaff ||
            !data.hasConfiguration.hasShifts ||
            !data.hasConfiguration.hasRequirements ||
            data.summary.allocatedStaff === 0) && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">Resource Management Setup Checklist</div>
              <span className="text-[11px] text-blue-700 dark:text-blue-300">
                {[
                  data.hasConfiguration.hasShifts,
                  data.hasConfiguration.hasStaff,
                  data.hasConfiguration.hasRequirements,
                  data.summary.allocatedStaff > 0,
                ].filter(Boolean).length}{" "}
                of 4 completed
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {[
                {
                  done: data.hasConfiguration.hasShifts,
                  label: "1. Configure Duty Shifts",
                  href: `/${encodedHname}/masters/administrative-general-masters/shift-master`,
                },
                {
                  done: data.hasConfiguration.hasStaff,
                  label: "2. Register / Sync Staff Master",
                  href: `/${encodedHname}/masters/administrative-general-masters/staff-master`,
                },
                {
                  done: data.hasConfiguration.hasRequirements,
                  label: "3. Set Department Staffing Requirements",
                  href: `/${encodedHname}/resource-management/duty-roster?tab=requirements`,
                },
                {
                  done: data.summary.allocatedStaff > 0,
                  label: "4. Allocate Staff in Duty Roster",
                  href: `/${encodedHname}/resource-management/duty-roster?date=${encodeURIComponent(date)}`,
                },
              ].map((step) => (
                <Link
                  key={step.label}
                  href={step.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition ${
                    step.done
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300"
                      : "border-blue-300 bg-white text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-gray-900 dark:text-blue-300"
                  }`}
                >
                  <span>{step.done ? "✓" : "○"}</span>
                  <span>{step.label}</span>
                  {!step.done && <span>→</span>}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Interactive Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {kpiCards.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={c.onClick}
              className="rounded-xl border border-gray-200 bg-white p-4 text-left transition hover:border-brand-300 hover:shadow-xs dark:border-gray-800 dark:bg-gray-900/60"
            >
              <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                {c.label}
              </div>
              <div
                className={`mt-1.5 font-bold ${
                  c.isTextValue ? "text-base" : "text-2xl"
                } ${c.accent}`}
              >
                {c.value}
              </div>
            </button>
          ))}
        </div>

        {/* Shift-wise Coverage Cards */}
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">
              Shift-wise Staffing Coverage ({formatIsoDateDisplay(date)})
            </h2>
            <span className="text-xs text-gray-500">
              {data?.shifts.length ?? 0} configured shift(s)
            </span>
          </div>
          {loading && !data ? (
            <div className="py-6 text-center text-xs text-gray-500">Loading shifts coverage...</div>
          ) : !data || data.shiftCoverage.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 py-6 text-center text-xs text-gray-500 dark:border-gray-800">
              No active duty shifts configured. Configure shifts in{" "}
              <Link
                href={`/${encodedHname}/masters/administrative-general-masters/shift-master`}
                className="font-semibold text-brand-600 hover:underline"
              >
                Shift Master
              </Link>
              .
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {data.shiftCoverage.map((sh) => (
                <div
                  key={sh.shiftId}
                  className="rounded-xl border border-gray-200 p-3.5 dark:border-gray-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-[11px] font-bold text-white"
                        style={{ backgroundColor: sh.color }}
                      >
                        {sh.shiftCode}
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-gray-900 dark:text-white">
                          {sh.shiftName}
                        </div>
                        <div className="text-[11px] text-gray-500">{sh.timings}</div>
                      </div>
                    </div>
                    {coverageBadge(sh.coverageStatus, sh.coveragePercent)}
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 border-t border-gray-100 pt-3 text-center text-xs dark:border-gray-800">
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500">Required</span>
                      <span className="mt-0.5 block text-sm font-bold text-gray-900 dark:text-white">
                        {sh.requiredStaff > 0 ? sh.requiredStaff : "—"}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500">Allocated</span>
                      <span className="mt-0.5 block text-sm font-bold text-brand-600 dark:text-brand-400">
                        {sh.allocatedStaff}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500 leading-tight">
                        Unallocated Eligible Staff
                      </span>
                      <span className="mt-0.5 block text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        {sh.unallocatedEligibleStaff}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500">Shortage</span>
                      <span
                        className={`mt-0.5 block text-sm font-bold ${
                          sh.requiredStaff === 0
                            ? "text-gray-400 dark:text-gray-500"
                            : sh.shortage > 0
                              ? "text-red-600 dark:text-red-400"
                              : "text-gray-700 dark:text-gray-300"
                        }`}
                      >
                        {sh.requiredStaff > 0 ? sh.shortage : "—"}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Department-wise Resource Table + Operational Alerts */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3 xl:items-start">
          <div className="xl:col-span-2 rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
              <div>
                <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                  Department-wise Resource Availability
                </h2>
                <p className="text-[11px] text-gray-500">
                  Click any department row to expand category metrics or open its Duty Roster.
                </p>
              </div>
              <span className="text-xs text-gray-500">
                {data?.departmentRows.length ?? 0} department(s)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
                <thead className="bg-gray-50 dark:bg-gray-800/80">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium text-gray-600 dark:text-gray-300">Department</th>
                    <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">
                      Eligible Staff / Available Staff
                    </th>
                    <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Allocated</th>
                    <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Required</th>
                    <th className="px-3 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Shortage</th>
                    <th className="px-3 py-2.5 text-left font-medium text-gray-600 dark:text-gray-300">Coverage</th>
                    <th className="px-4 py-2.5 text-right font-medium text-gray-600 dark:text-gray-300">Roster</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {!data || data.departmentRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-gray-500">
                        No departments configured in Department Master.
                      </td>
                    </tr>
                  ) : (
                    data.departmentRows.map((dept) => {
                      const isExpanded = expandedDeptId === dept.departmentId;
                      return (
                        <FragmentRow
                          key={dept.departmentId}
                          dept={dept}
                          isExpanded={isExpanded}
                          onToggleExpand={() =>
                            setExpandedDeptId(isExpanded ? null : dept.departmentId)
                          }
                          onSelectCategoryStaff={(catId, catName, mode) => {
                            const labelMap = {
                              total: "Eligible Staff",
                              available: "Available Staff",
                              allocated: "Allocated Staff",
                            };
                            openStaffFilter(
                              `${dept.departmentName} — ${catName} (${labelMap[mode]})`,
                              (item) => {
                                if (item.categoryId !== catId) return false;
                                if (mode === "allocated") {
                                  return (
                                    item.statusTag === "Allocated" &&
                                    item.assignedDepartmentId === dept.departmentId
                                  );
                                }
                                if (!item.eligibleDepartmentIds.includes(dept.departmentId)) {
                                  return false;
                                }
                                if (mode === "available") {
                                  return (
                                    item.statusTag === "Available" ||
                                    item.statusTag === "Allocated"
                                  );
                                }
                                return true;
                              },
                            );
                          }}
                          rosterHref={`/${encodedHname}/resource-management/duty-roster?date=${encodeURIComponent(date)}&departmentId=${dept.departmentId}`}
                        />
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Operational Alerts */}
          <div className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                Operational Alerts
              </h2>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                {data?.alerts.length ?? 0}
              </span>
            </div>
            <div className="max-h-[420px] space-y-2 overflow-y-auto p-3.5">
              {data && !data.hasConfiguration.hasRequirements && (
                <Link
                  href={`/${encodedHname}/resource-management/duty-roster?tab=requirements`}
                  className="block rounded-xl border border-amber-200 bg-amber-50/80 p-3 transition hover:shadow-xs dark:border-amber-900/40 dark:bg-amber-950/25"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    Setup Warning
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-gray-900 dark:text-white">
                    Department Staffing Requirements Missing
                  </div>
                  <div className="mt-0.5 text-[11px] text-gray-600 dark:text-gray-300">
                    Configure staffing requirements to enable shortage detection and coverage alerts.
                  </div>
                </Link>
              )}
              {!data || data.alerts.length === 0 ? (
                <div className="py-3 text-center text-xs text-gray-500">
                  {data && !data.hasConfiguration.hasRequirements
                    ? "No active conflict or leave alerts for this date."
                    : "No staffing shortages, leave conflicts, or overlap alerts for this date."}
                </div>
              ) : (
                data.alerts.map((al) => {
                  const targetHref =
                    al.targetRoute === "leave-management"
                      ? `/${encodedHname}/resource-management/leave-management`
                      : `/${encodedHname}/resource-management/duty-roster?date=${encodeURIComponent(al.dutyDate ?? date)}${al.departmentId ? `&departmentId=${al.departmentId}` : ""}`;
                  return (
                    <Link
                      key={al.id}
                      href={targetHref}
                      className={`block rounded-xl border p-3 transition hover:shadow-xs ${
                        al.severity === "critical"
                          ? "border-red-200 bg-red-50/70 dark:border-red-900/40 dark:bg-red-950/20"
                          : "border-amber-200 bg-amber-50/70 dark:border-amber-900/40 dark:bg-amber-950/20"
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        {al.category}
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-gray-900 dark:text-white">
                        {al.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-gray-600 dark:text-gray-300">
                        {al.message}
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Staff Breakdown Drawer */}
        {drawerFilter && (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
            <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl dark:bg-gray-900">
              <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-800">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                    {drawerFilter.title}
                  </h3>
                  <p className="text-xs text-gray-500">
                    {drawerFilter.items.length} staff member(s) on {formatIsoDateDisplay(date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerFilter(null)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 dark:border-gray-700 dark:text-gray-200"
                >
                  Close
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {drawerFilter.items.length === 0 ? (
                  <div className="py-10 text-center text-xs text-gray-500">
                    No staff records in this group.
                  </div>
                ) : (
                  drawerFilter.items.map((st) => (
                    <div
                      key={st.staffId}
                      className="rounded-xl border border-gray-200 p-3 text-xs dark:border-gray-800"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-mono text-[11px] text-gray-400 mr-1.5">
                            {st.staffCode}
                          </span>
                          <span className="font-semibold text-gray-900 dark:text-white">
                            {st.staffName}
                          </span>
                        </div>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                          {st.statusTag}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-gray-500">
                        {st.categoryName} · Primary: {st.primaryDepartmentName}
                      </div>
                      {st.assignedShiftLabel && (
                        <div className="mt-1 text-[11px] font-medium text-brand-600 dark:text-brand-400">
                          Shift: {st.assignedShiftLabel} ({st.assignedDepartmentName})
                        </div>
                      )}
                      {st.leaveLabel && (
                        <div className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                          Leave: {st.leaveLabel}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}

function FragmentRow({
  dept,
  isExpanded,
  onToggleExpand,
  onSelectCategoryStaff,
  rosterHref,
}: {
  dept: ResourceDashboardDto["departmentRows"][number];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onSelectCategoryStaff: (
    categoryId: number,
    categoryName: string,
    mode: "total" | "available" | "allocated",
  ) => void;
  rosterHref: string;
}) {
  return (
    <>
      <tr
        onClick={onToggleExpand}
        className="cursor-pointer hover:bg-gray-50/70 dark:hover:bg-gray-800/40"
      >
        <td className="px-4 py-3 font-semibold text-gray-900 dark:text-white">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-400">{isExpanded ? "▾" : "▸"}</span>
            <span>{dept.departmentName}</span>
          </div>
        </td>
        <td className="px-3 py-3 text-center text-gray-700 dark:text-gray-300">
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {dept.totalAvailableStaff}
          </span>{" "}
          / {dept.totalEligibleStaff}
        </td>
        <td className="px-3 py-3 text-center font-semibold text-brand-600 dark:text-brand-400">
          {dept.totalAllocatedStaff}
        </td>
        <td className="px-3 py-3 text-center">
          {dept.requiredStaff > 0 ? dept.requiredStaff : "—"}
        </td>
        <td
          className={`px-3 py-3 text-center font-semibold ${
            dept.requiredStaff === 0
              ? "text-gray-400 dark:text-gray-500"
              : dept.shortage > 0
                ? "text-red-600 dark:text-red-400"
                : "text-gray-600 dark:text-gray-300"
          }`}
        >
          {dept.requiredStaff > 0 ? dept.shortage : "—"}
        </td>
        <td className="px-3 py-3">{coverageBadge(dept.coverageStatus, dept.coveragePercent)}</td>
        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
          <Link
            href={rosterHref}
            className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
          >
            Schedule
          </Link>
        </td>
      </tr>
      {isExpanded && (
        <tr className="bg-gray-50/60 dark:bg-gray-900/80">
          <td colSpan={7} className="px-6 py-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {dept.categories.map((cat) => (
                <div
                  key={cat.categoryId}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-gray-800 dark:bg-gray-900"
                >
                  <div className="font-semibold text-gray-800 dark:text-white">
                    {cat.categoryName}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectCategoryStaff(cat.categoryId, cat.categoryName, "total")}
                      className="rounded px-1.5 py-0.5 font-medium text-gray-700 hover:bg-gray-100 hover:underline dark:text-gray-300 dark:hover:bg-gray-800"
                      title="Click to view eligible staff"
                    >
                      Total: {cat.total}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectCategoryStaff(cat.categoryId, cat.categoryName, "available")}
                      className="rounded px-1.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-50 hover:underline dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                      title="Click to view available staff"
                    >
                      Avail: {cat.available}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectCategoryStaff(cat.categoryId, cat.categoryName, "allocated")}
                      className="rounded px-1.5 py-0.5 font-semibold text-brand-600 hover:bg-brand-50 hover:underline dark:text-brand-400 dark:hover:bg-brand-950/40"
                      title="Click to view allocated staff"
                    >
                      Alloc: {cat.allocated}
                    </button>
                    {cat.required > 0 && (
                      <span className={cat.shortage > 0 ? "text-red-600 font-semibold" : "text-gray-600"}>
                        Req: {cat.required}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import { useRBAC } from "@/components/context/RBACContext";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { FormattedDateTime } from "@/components/ui/formatted-date-time";
import {
  addDaysToIsoDate,
  formatMinutesAsHoursLabel,
  getDayOfWeekName,
  isRequirementEffectiveOnDate,
} from "@/lib/services/resource-calculations";
import {
  fetchDutyRosterApi,
  type DutyAssignmentDto,
  type DutyRosterResponseDto,
  type LeaveEntryDto,
  type StaffResourceDto,
} from "@/lib/api";
import {
  BulkAssignModal,
  CellAssignmentModal,
  CopyWeekAndPublishModals,
} from "./_components/roster-modals";
import { StaffingRequirementsPanel } from "./_components/staffing-requirements-panel";
import { MonthlyCalendarView } from "./_components/monthly-calendar-view";

const LIVE_TOPICS = ["resources"] as const;

type WorkspaceTab = "timetable" | "shift-wise" | "requirements";

function addMonth(ym: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default function DutyRosterPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const encodedHname = encodeURIComponent(hname);
  const { todayDate, timezone } = useHospitalTimezone();
  const { isAdmin, canAccess } = useRBAC();

  const initialTab = searchParams.get("tab") === "requirements" ? "requirements" : "timetable";
  const initialDate = searchParams.get("date") || todayDate;
  const initialDept = searchParams.get("departmentId") || "";

  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>(initialTab);
  const [view, setView] = useState<"week" | "month">("week");
  const [anchorDate, setAnchorDate] = useState<string>(initialDate);
  const [month, setMonth] = useState<string>(initialDate.slice(0, 7));
  const [departmentId, setDepartmentId] = useState<string>(initialDept);
  const [categoryId, setCategoryId] = useState<string>("");
  const [shiftId, setShiftId] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [shiftViewDate, setShiftViewDate] = useState<string>(initialDate);

  const [data, setData] = useState<DutyRosterResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Interactive modals & drawers
  const [cellModal, setCellModal] = useState<{
    staff: StaffResourceDto;
    dutyDate: string;
    assignment: DutyAssignmentDto | null;
    leaveEntry: LeaveEntryDto | null;
  } | null>(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [periodModal, setPeriodModal] = useState<"copy_week" | "publish" | null>(null);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [staffDrawer, setStaffDrawer] = useState<StaffResourceDto | null>(null);

  const canCreateOrModify =
    isAdmin ||
    canAccess("/resource-management/actions/create-duty") ||
    canAccess("/resource-management/actions/modify-duty");
  const canBulk = isAdmin || canAccess("/resource-management/actions/bulk-assign");
  const canPublish = isAdmin || canAccess("/resource-management/actions/publish-roster");
  const canConfigureReqs =
    isAdmin || canAccess("/resource-management/actions/staffing-requirements");

  const loadRoster = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetchDutyRosterApi(hname, {
        view,
        anchorDate,
        month,
        departmentId: departmentId ? Number(departmentId) : null,
        categoryId: categoryId ? Number(categoryId) : null,
        shiftId: shiftId ? Number(shiftId) : null,
        search,
      });
      setData(res);
      if (res.dates.length > 0 && !res.dates.includes(shiftViewDate)) {
        setShiftViewDate(res.dates.includes(todayDate) ? todayDate : res.dates[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load duty roster.");
    } finally {
      setLoading(false);
    }
  }, [hname, view, anchorDate, month, departmentId, categoryId, shiftId, search, shiftViewDate, todayDate]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadRoster();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadRoster]);

  useLiveRefresh(hname, LIVE_TOPICS, loadRoster, { enabled: Boolean(hname) });

  const handleNavigatePeriod = (dir: -1 | 0 | 1) => {
    if (view === "week") {
      if (dir === 0) setAnchorDate(todayDate);
      else setAnchorDate((d) => addDaysToIsoDate(d, dir * 7));
    } else {
      if (dir === 0) setMonth(todayDate.slice(0, 7));
      else setMonth((m) => addMonth(m, dir));
    }
  };

  // Build quick cell lookup maps
  const assignmentByStaffDate = useMemo(() => {
    const map = new Map<string, DutyAssignmentDto[]>();
    for (const a of data?.assignments ?? []) {
      const k = `${a.staffId}:${a.dutyDate}`;
      const list = map.get(k) ?? [];
      list.push(a);
      map.set(k, list);
    }
    return map;
  }, [data]);

  const leaveByStaffDate = useMemo(() => {
    const map = new Map<string, LeaveEntryDto>();
    for (const l of data?.leaves ?? []) {
      if (l.status !== "Active") continue;
      for (const dt of data?.dates ?? []) {
        if (dt >= l.fromDate && dt <= l.toDate) {
          map.set(`${l.staffId}:${dt}`, l);
        }
      }
    }
    return map;
  }, [data]);

  const activeDepts = useMemo(
    () => (data?.departments ?? []).filter((d) => d.isActive),
    [data],
  );
  const activeShifts = useMemo(
    () => (data?.shifts ?? []).filter((s) => s.isActive),
    [data],
  );
  const activeCats = useMemo(
    () => (data?.categories ?? []).filter((c) => c.isActive),
    [data],
  );

  return (
    <PageLayout title="Duty Roster">
      <div className="space-y-4">
        {/* Compact Roster Header & Toolbar */}
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60 space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">
                Duty Roster
              </h1>
              {data && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    data.period.status === "Published"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                  }`}
                >
                  {data.period.status} (v{data.period.version})
                </span>
              )}
              <span className="text-xs text-gray-500">
                {data ? `${data.startDate} to ${data.endDate}` : ""} · {timezone}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canBulk && (
                <button
                  type="button"
                  onClick={() => setShowBulkModal(true)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  Bulk Assign
                </button>
              )}
              {view === "week" && canCreateOrModify && (
                <button
                  type="button"
                  onClick={() => setPeriodModal("copy_week")}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  Copy Prev Week
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAuditModal(true)}
                className="h-8 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
              >
                Audit Log
              </button>
              {canPublish && (
                <button
                  type="button"
                  onClick={() => setPeriodModal("publish")}
                  className="h-8 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Validate & Publish
                </button>
              )}
            </div>
          </div>

          {/* Second Toolbar Row: Mode, Calendar Controls, Filters */}
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
            <div className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-800">
              {(
                [
                  { id: "timetable", label: "Timetable" },
                  { id: "shift-wise", label: "Shift-wise View" },
                  { id: "requirements", label: "Staffing Requirements" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWorkspaceTab(t.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    workspaceTab === t.id
                      ? "bg-white text-gray-900 shadow-xs dark:bg-gray-700 dark:text-white"
                      : "text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {workspaceTab !== "requirements" && (
              <>
                <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700">
                  <button
                    type="button"
                    onClick={() => setView("week")}
                    className={`px-2.5 py-1 text-xs font-semibold ${
                      view === "week"
                        ? "bg-brand-500 text-white rounded-l-md"
                        : "text-gray-600 dark:text-gray-300"
                    }`}
                  >
                    Weekly
                  </button>
                  <button
                    type="button"
                    onClick={() => setView("month")}
                    className={`px-2.5 py-1 text-xs font-semibold ${
                      view === "month"
                        ? "bg-brand-500 text-white rounded-r-md"
                        : "text-gray-600 dark:text-gray-300"
                    }`}
                  >
                    Monthly
                  </button>
                </div>

                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleNavigatePeriod(-1)}
                    className="h-8 rounded-lg border border-gray-200 px-2 text-xs hover:bg-gray-50 dark:border-gray-700"
                  >
                    ← Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigatePeriod(0)}
                    className="h-8 rounded-lg border border-gray-200 px-2.5 text-xs font-medium hover:bg-gray-50 dark:border-gray-700"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigatePeriod(1)}
                    className="h-8 rounded-lg border border-gray-200 px-2 text-xs hover:bg-gray-50 dark:border-gray-700"
                  >
                    Next →
                  </button>
                </div>

                {view === "week" ? (
                  <input
                    type="date"
                    value={anchorDate}
                    onChange={(e) => setAnchorDate(e.target.value)}
                    className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                ) : (
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                )}

                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="">All Departments</option>
                  {activeDepts.map((d) => (
                    <option key={d.id} value={String(d.id)}>{d.name}</option>
                  ))}
                </select>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="">All Categories</option>
                  {activeCats.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={shiftId}
                  onChange={(e) => setShiftId(e.target.value)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="">All Shifts</option>
                  {activeShifts.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.shiftCode} – {s.shiftName}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Staff Name / ID..."
                  className="h-8 w-44 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </>
            )}
          </div>

          {/* Shift Legend */}
          {data && data.shifts.length > 0 && workspaceTab !== "requirements" && (
            <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-2 text-[11px] text-gray-600 dark:border-gray-800 dark:text-gray-300">
              <span className="font-semibold text-gray-500">Legend:</span>
              {data.shifts.map((s) => (
                <span key={s.id} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-flex h-5 min-w-5 items-center justify-center rounded px-1 text-[10px] font-bold text-white"
                    style={{ backgroundColor: s.color }}
                  >
                    {s.shiftCode}
                  </span>
                  <span>
                    {s.shiftName} ({s.startTime}–{s.endTime}{s.isOvernight ? "+1d" : ""})
                  </span>
                </span>
              ))}
              <span className="inline-flex items-center gap-1">
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                  OFF
                </span>
                Weekly Off
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/40 dark:text-red-300">
                  L
                </span>
                Leave
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Setup Warning if no shifts or staff */}
        {data && (data.shifts.length === 0 || data.staff.length === 0) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
            <strong>Action Needed:</strong>{" "}
            {data.shifts.length === 0 && (
              <Link
                href={`/${encodedHname}/masters/administrative-general-masters/shift-master`}
                className="underline font-semibold mr-3"
              >
                Configure Shifts in Shift Master →
              </Link>
            )}
            {data.staff.length === 0 && (
              <Link
                href={`/${encodedHname}/masters/administrative-general-masters/staff-master`}
                className="underline font-semibold"
              >
                Add Staff in Staff Master →
              </Link>
            )}
          </div>
        )}

        {/* Workspace Content */}
        {workspaceTab === "requirements" && data ? (
          <StaffingRequirementsPanel
            hname={hname}
            today={todayDate}
            departments={data.departments}
            categories={data.categories}
            shifts={data.shifts}
            requirements={data.requirements}
            policy={data.policy}
            canConfigure={canConfigureReqs}
            onRefresh={loadRoster}
          />
        ) : workspaceTab === "shift-wise" && data ? (
          <ShiftWiseDepartmentView
            data={data}
            selectedDate={shiftViewDate}
            onDateChange={setShiftViewDate}
            canMutate={canCreateOrModify}
            onQuickAssign={(staff) =>
              setCellModal({
                staff,
                dutyDate: shiftViewDate,
                assignment: null,
                leaveEntry: leaveByStaffDate.get(`${staff.id}:${shiftViewDate}`) ?? null,
              })
            }
          />
        ) : view === "month" && data ? (
          <MonthlyCalendarView
            data={data}
            todayDate={todayDate}
            assignmentByStaffDate={assignmentByStaffDate}
            leaveByStaffDate={leaveByStaffDate}
            canMutate={canCreateOrModify}
            onSelectCell={(payload) => setCellModal(payload)}
            onSelectStaff={(st) => setStaffDrawer(st)}
          />
        ) : (
          /* Timetable View (Weekly) */
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
            <div className="overflow-x-auto max-h-[70vh]">
              <table className="min-w-full border-collapse text-xs">
                <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-gray-800">
                  <tr>
                    <th className="sticky left-0 z-30 min-w-[210px] border-b border-r border-gray-200 bg-gray-50 px-3 py-2.5 text-left font-semibold text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
                      Staff Member
                    </th>
                    {(data?.dates ?? []).map((dt) => {
                      const dow = getDayOfWeekName(dt);
                      const isWeekend = dow === "Saturday" || dow === "Sunday";
                      const isToday = dt === todayDate;
                      return (
                        <th
                          key={dt}
                          className={`min-w-[82px] border-b border-r border-gray-200 px-2 py-2 text-center font-semibold dark:border-gray-700 ${
                            isToday
                              ? "bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300"
                              : isWeekend
                                ? "bg-slate-100/80 text-slate-600 dark:bg-slate-800/80 dark:text-slate-300"
                                : "text-gray-700 dark:text-gray-200"
                          }`}
                        >
                          <div className="text-[10px] uppercase opacity-75">{dow.slice(0, 3)}</div>
                          <div>{dt.slice(8, 10)}/{dt.slice(5, 7)}</div>
                        </th>
                      );
                    })}
                    {view === "month" && (
                      <>
                        <th className="min-w-[60px] border-b border-r border-gray-200 px-2 py-2 text-center font-semibold dark:border-gray-700">
                          Duties
                        </th>
                        <th className="min-w-[56px] border-b border-r border-gray-200 px-2 py-2 text-center font-semibold dark:border-gray-700">
                          OFF
                        </th>
                        <th className="min-w-[56px] border-b border-r border-gray-200 px-2 py-2 text-center font-semibold dark:border-gray-700">
                          Leave
                        </th>
                      </>
                    )}
                    <th className="min-w-[80px] border-b border-gray-200 px-2 py-2 text-center font-semibold dark:border-gray-700">
                      Sched Hrs
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {loading && !data ? (
                    <tr>
                      <td colSpan={12} className="py-10 text-center text-gray-500">
                        Loading duty roster...
                      </td>
                    </tr>
                  ) : !data || data.staff.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-10 text-center text-gray-500">
                        No active staff match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    data.staff.map((st) => {
                      const stDates = data.dates;
                      let dutyCount = 0;
                      let offCount = 0;
                      let leaveCount = 0;
                      let totalMin = 0;

                      return (
                        <tr key={st.id} className="hover:bg-gray-50/40 dark:hover:bg-gray-800/30">
                          <td className="sticky left-0 z-10 border-r border-gray-200 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900">
                            <button
                              type="button"
                              onClick={() => setStaffDrawer(st)}
                              className="text-left hover:text-brand-600 dark:hover:text-brand-400"
                            >
                              <div className="font-semibold text-gray-900 dark:text-white">
                                {st.staffName}
                              </div>
                              <div className="text-[10px] text-gray-500">
                                {st.staffCode} · {st.categoryName} · {st.primaryDepartmentName}
                              </div>
                            </button>
                          </td>

                          {stDates.map((dt) => {
                            const assigns = assignmentByStaffDate.get(`${st.id}:${dt}`) ?? [];
                            const primaryAssign = assigns[0] ?? null;
                            const leave = leaveByStaffDate.get(`${st.id}:${dt}`) ?? null;
                            const isToday = dt === todayDate;

                            for (const a of assigns) {
                              if (a.entryType === "SHIFT") {
                                dutyCount += 1;
                                totalMin += a.durationMinutes;
                              } else {
                                offCount += 1;
                              }
                            }
                            if (!assigns.some((a) => a.entryType === "SHIFT") && leave) {
                              leaveCount += 1;
                            }

                            return (
                              <td
                                key={dt}
                                onClick={() =>
                                  setCellModal({
                                    staff: st,
                                    dutyDate: dt,
                                    assignment: primaryAssign,
                                    leaveEntry: leave,
                                  })
                                }
                                className={`cursor-pointer border-r border-gray-100 p-1 text-center transition hover:bg-brand-50/40 dark:border-gray-800 dark:hover:bg-brand-500/10 ${
                                  isToday ? "bg-brand-50/25 dark:bg-brand-500/5" : ""
                                }`}
                              >
                                {assigns.length > 0 ? (
                                  <div className="space-y-0.5">
                                    {assigns.map((a) =>
                                      a.entryType === "WEEKLY_OFF" ? (
                                        <span
                                          key={a.id}
                                          className="inline-block w-full rounded bg-slate-200 px-1 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                                        >
                                          OFF
                                        </span>
                                      ) : (
                                        <div
                                          key={a.id}
                                          title={`${a.shiftName} · ${a.departmentName} (${a.rosterStatus})${a.conflictReason ? ` · CONFLICT: ${a.conflictReason}` : ""}`}
                                          className={`rounded px-1 py-0.5 text-[10px] font-bold text-white ${
                                            a.conflictFlag ? "ring-2 ring-red-500" : ""
                                          } ${a.rosterStatus === "Draft" ? "opacity-80 border border-dashed border-white/70" : ""}`}
                                          style={{ backgroundColor: a.color || "#3B82F6" }}
                                        >
                                          {a.shiftCode}
                                          {a.conflictFlag ? " !" : a.rosterStatus === "Draft" ? "*" : ""}
                                        </div>
                                      ),
                                    )}
                                  </div>
                                ) : leave ? (
                                  <span
                                    title={`${leave.leaveTypeName}: ${leave.reason ?? ""}`}
                                    className="inline-block w-full rounded bg-red-100 px-1 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/40 dark:text-red-300"
                                  >
                                    L
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-gray-300 dark:text-gray-600">—</span>
                                )}
                              </td>
                            );
                          })}

                          {view === "month" && (
                            <>
                              <td className="border-r border-gray-100 px-2 py-2 text-center font-semibold dark:border-gray-800">
                                {dutyCount}
                              </td>
                              <td className="border-r border-gray-100 px-2 py-2 text-center text-gray-500 dark:border-gray-800">
                                {offCount}
                              </td>
                              <td className="border-r border-gray-100 px-2 py-2 text-center text-red-600 dark:border-gray-800">
                                {leaveCount}
                              </td>
                            </>
                          )}
                          <td className="px-2 py-2 text-center font-bold text-gray-800 dark:text-gray-200">
                            {formatMinutesAsHoursLabel(totalMin)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {data && (
              <div className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500 dark:border-gray-800">
                * Draft assignments are shown with dashed border until published. Red outline (!) indicates leave/conflict needing replacement.
              </div>
            )}
          </div>
        )}

        {/* Modals & Drawers */}
        {cellModal && data && (
          <CellAssignmentModal
            hname={hname}
            encodedHname={encodedHname}
            staff={cellModal.staff}
            dutyDate={cellModal.dutyDate}
            existingAssignment={cellModal.assignment}
            leaveEntry={cellModal.leaveEntry}
            departments={data.departments}
            shifts={data.shifts}
            canMutate={canCreateOrModify}
            onClose={() => setCellModal(null)}
            onSaved={loadRoster}
          />
        )}

        {showBulkModal && data && (
          <BulkAssignModal
            hname={hname}
            dates={data.dates}
            staff={data.staff}
            departments={data.departments}
            shifts={data.shifts}
            onClose={() => setShowBulkModal(false)}
            onApplied={loadRoster}
          />
        )}

        {periodModal && data && (
          <CopyWeekAndPublishModals
            mode={periodModal}
            hname={hname}
            periodType={data.view}
            startDate={data.startDate}
            endDate={data.endDate}
            departmentId={departmentId ? Number(departmentId) : null}
            categoryId={categoryId ? Number(categoryId) : null}
            onClose={() => setPeriodModal(null)}
            onDone={loadRoster}
          />
        )}

        {staffDrawer && data && (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
            <div className="flex h-full w-full max-w-md flex-col bg-white p-5 shadow-2xl dark:bg-gray-900">
              <div className="flex items-start justify-between border-b border-gray-100 pb-3 dark:border-gray-800">
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    {staffDrawer.staffName}
                  </h3>
                  <p className="text-xs text-gray-500">
                    {staffDrawer.staffCode} · {staffDrawer.categoryName} · {staffDrawer.employmentType}
                  </p>
                </div>
                <button type="button" onClick={() => setStaffDrawer(null)} className="text-xs text-gray-500">
                  Close
                </button>
              </div>
              <div className="mt-4 space-y-3 text-xs overflow-y-auto">
                <div>
                  <span className="font-semibold text-gray-600 dark:text-gray-400">Primary Dept: </span>
                  {staffDrawer.primaryDepartmentName}
                </div>
                <div>
                  <span className="font-semibold text-gray-600 dark:text-gray-400">Eligible Depts: </span>
                  {staffDrawer.eligibleDepartmentNames.join(", ") || "None"}
                </div>
                <div className="border-t border-gray-100 pt-3 dark:border-gray-800">
                  <div className="mb-2 font-bold">Period Assignments</div>
                  {data.assignments
                    .filter((a) => a.staffId === staffDrawer.id)
                    .map((a) => (
                      <div key={a.id} className="mb-1.5 rounded-lg border border-gray-200 p-2 dark:border-gray-800">
                        <div className="flex justify-between font-semibold">
                          <span>{a.dutyDate}</span>
                          <span>{a.entryType === "WEEKLY_OFF" ? "OFF" : `${a.shiftCode} (${a.startTime}–${a.endTime})`}</span>
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {a.departmentName} · {a.rosterStatus}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {showAuditModal && data && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
            <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
              <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2.5 dark:border-gray-800">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Roster Change Audit History
                </h3>
                <button type="button" onClick={() => setShowAuditModal(false)} className="text-xs text-gray-500">
                  Close
                </button>
              </div>
              <div className="space-y-2 text-xs">
                {data.auditLogs.length === 0 ? (
                  <p className="py-6 text-center text-gray-500">No roster audit entries yet.</p>
                ) : (
                  data.auditLogs.map((log) => (
                    <div key={log.id} className="rounded-lg border border-gray-100 p-2.5 dark:border-gray-800">
                      <div className="flex justify-between font-semibold">
                        <span>{log.entityType} · {log.action}</span>
                        <span className="text-[11px] text-gray-500">
                          <FormattedDateTime value={log.changedAt} />
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-gray-500">
                        By: {log.changedBy ?? "System"} {log.dutyDate ? `· Duty Date: ${log.dutyDate}` : ""} {log.reason ? `· Reason: ${log.reason}` : ""}
                      </div>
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

function ShiftWiseDepartmentView({
  data,
  selectedDate,
  onDateChange,
  canMutate,
  onQuickAssign,
}: {
  data: DutyRosterResponseDto;
  selectedDate: string;
  onDateChange: (d: string) => void;
  canMutate: boolean;
  onQuickAssign: (staff: StaffResourceDto) => void;
}) {
  const activeDepts = data.departments.filter((d) => d.isActive);
  const activeShifts = data.shifts.filter((s) => s.isActive);
  const activeCats = data.categories.filter((c) => c.isActive);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs dark:border-gray-800 dark:bg-gray-900/60">
        <div className="font-semibold text-gray-800 dark:text-white">
          Department & Shift-wise Allocation View
        </div>
        <select
          value={selectedDate}
          onChange={(e) => onDateChange(e.target.value)}
          className="h-8 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
        >
          {data.dates.map((d) => (
            <option key={d} value={d}>
              {d} ({getDayOfWeekName(d)})
            </option>
          ))}
        </select>
      </div>

      {activeDepts.map((dept) => (
        <div
          key={dept.id}
          className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60"
        >
          <h3 className="mb-3 text-sm font-bold text-gray-900 dark:text-white">
            {dept.name}
          </h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {activeShifts.map((sh) => {
              const allocated = data.assignments.filter(
                (a) =>
                  a.dutyDate === selectedDate &&
                  a.entryType === "SHIFT" &&
                  a.departmentId === dept.id &&
                  a.shiftId === sh.id,
              );
              const eligibleFree = data.staff.filter(
                (s) =>
                  s.eligibleDepartmentIds.includes(dept.id) &&
                  !data.assignments.some(
                    (a) => a.staffId === s.id && a.dutyDate === selectedDate,
                  ) &&
                  !data.leaves.some(
                    (l) => l.staffId === s.id && l.fromDate <= selectedDate && l.toDate >= selectedDate,
                  ),
              );

              return (
                <div key={sh.id} className="rounded-xl border border-gray-200 p-3 text-xs dark:border-gray-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {sh.shiftCode} – {sh.shiftName}
                    </span>
                    <span className="text-[11px] text-gray-500">
                      {sh.startTime}–{sh.endTime}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-[11px] text-gray-600 dark:text-gray-400">
                    {activeCats.map((cat) => {
                      const req = data.requirements
                        .filter(
                          (r) =>
                            r.departmentId === dept.id &&
                            r.categoryId === cat.id &&
                            r.shiftId === sh.id &&
                            isRequirementEffectiveOnDate(r, selectedDate),
                        )
                        .reduce((sum, r) => sum + r.requiredCount, 0);
                      const got = allocated.filter((a) => a.categoryId === cat.id).length;
                      if (req === 0 && got === 0) return null;
                      return (
                        <div key={cat.id} className="flex justify-between">
                          <span>{cat.name}:</span>
                          <span className={req > 0 && got < req ? "font-bold text-red-600" : "font-semibold"}>
                            {got}{req > 0 ? ` / ${req} req` : " assigned"}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {allocated.length === 0 ? (
                      <span className="text-[11px] text-gray-400">No staff allocated</span>
                    ) : (
                      allocated.map((a) => (
                        <span
                          key={a.id}
                          className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                        >
                          {a.staffName}
                        </span>
                      ))
                    )}
                  </div>

                  {canMutate && eligibleFree.length > 0 && (
                    <div className="mt-2.5 border-t border-gray-100 pt-2 dark:border-gray-800">
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const st = eligibleFree.find((s) => String(s.id) === e.target.value);
                          if (st) onQuickAssign(st);
                          e.target.value = "";
                        }}
                        className="h-7 w-full rounded border border-gray-200 bg-white px-2 text-[11px] dark:border-gray-700 dark:bg-gray-800"
                      >
                        <option value="">+ Assign available staff ({eligibleFree.length})</option>
                        {eligibleFree.map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {s.staffName} ({s.categoryName})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

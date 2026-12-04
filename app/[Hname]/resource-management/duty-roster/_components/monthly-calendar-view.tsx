"use client";

import { useMemo, useState } from "react";
import {
  formatMinutesAsHoursLabel,
  getAccessibleContrastTextColor,
} from "@/lib/services/resource-calculations";
import type {
  DutyAssignmentDto,
  DutyRosterResponseDto,
  LeaveEntryDto,
  StaffResourceDto,
} from "@/lib/api";

const WEEKDAY_HEADERS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const MAX_PILLS_PER_DAY = 4;

type DayEntry =
  | {
      kind: "assignment";
      staff: StaffResourceDto;
      assignment: DutyAssignmentDto;
      leave: LeaveEntryDto | null;
    }
  | {
      kind: "leave";
      staff: StaffResourceDto;
      leave: LeaveEntryDto;
    };

export function MonthlyCalendarView({
  data,
  todayDate,
  assignmentByStaffDate,
  leaveByStaffDate,
  canMutate,
  onSelectCell,
  onSelectStaff,
}: {
  data: DutyRosterResponseDto;
  todayDate: string;
  assignmentByStaffDate: Map<string, DutyAssignmentDto[]>;
  leaveByStaffDate: Map<string, LeaveEntryDto>;
  canMutate: boolean;
  onSelectCell: (payload: {
    staff: StaffResourceDto;
    dutyDate: string;
    assignment: DutyAssignmentDto | null;
    leaveEntry: LeaveEntryDto | null;
  }) => void;
  onSelectStaff: (staff: StaffResourceDto) => void;
}) {
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);

  const calendarCells = useMemo(() => {
    const dates = data.dates;
    if (dates.length === 0) return [];
    const first = dates[0];
    const [y, m, d] = first.split("-").map(Number);
    const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
    const leadingBlanks = utcDay === 0 ? 6 : utcDay - 1;
    const cells: Array<string | null> = [
      ...Array.from({ length: leadingBlanks }, () => null),
      ...dates,
    ];
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    return cells;
  }, [data.dates]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, DayEntry[]>();
    for (const dt of data.dates) {
      const list: DayEntry[] = [];
      for (const st of data.staff) {
        const assigns = assignmentByStaffDate.get(`${st.id}:${dt}`) ?? [];
        const leave = leaveByStaffDate.get(`${st.id}:${dt}`) ?? null;
        if (assigns.length > 0) {
          for (const a of assigns) {
            list.push({ kind: "assignment", staff: st, assignment: a, leave });
          }
        } else if (leave) {
          list.push({ kind: "leave", staff: st, leave });
        }
      }
      map.set(dt, list);
    }
    return map;
  }, [data.dates, data.staff, assignmentByStaffDate, leaveByStaffDate]);

  const staffTotals = useMemo(() => {
    return data.staff.map((st) => {
      let dutyCount = 0;
      let offCount = 0;
      let leaveCount = 0;
      let totalMin = 0;
      for (const dt of data.dates) {
        const assigns = assignmentByStaffDate.get(`${st.id}:${dt}`) ?? [];
        const leave = leaveByStaffDate.get(`${st.id}:${dt}`) ?? null;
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
      }
      return { staff: st, dutyCount, offCount, leaveCount, totalMin };
    });
  }, [data.dates, data.staff, assignmentByStaffDate, leaveByStaffDate]);

  const handleDayQuickClick = (dt: string) => {
    if (data.staff.length === 1 && canMutate) {
      const st = data.staff[0];
      const assigns = assignmentByStaffDate.get(`${st.id}:${dt}`) ?? [];
      const leave = leaveByStaffDate.get(`${st.id}:${dt}`) ?? null;
      onSelectCell({
        staff: st,
        dutyDate: dt,
        assignment: assigns[0] ?? null,
        leaveEntry: leave,
      });
      return;
    }
    setDayModalDate(dt);
  };

  return (
    <div className="space-y-4">
      {/* Full 7-Column Month Calendar */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
        {data.staff.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-500">
            No active staff match the selected filters.
          </div>
        ) : (
          <>
            {/* Weekday Header */}
            <div className="grid grid-cols-7 border-b border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800">
              {WEEKDAY_HEADERS.map((day, idx) => {
                const isWeekend = idx >= 5;
                return (
                  <div
                    key={day}
                    className={`border-r border-gray-200 px-3 py-2.5 text-center text-[11px] font-bold uppercase tracking-wider last:border-r-0 dark:border-gray-700 ${
                      isWeekend
                        ? "bg-slate-100/80 text-slate-600 dark:bg-slate-800/80 dark:text-slate-300"
                        : "text-gray-700 dark:text-gray-200"
                    }`}
                  >
                    {day}
                  </div>
                );
              })}
            </div>

            {/* Calendar Weeks Grid */}
            <div className="grid grid-cols-7 divide-x divide-y divide-gray-200 dark:divide-gray-800">
              {calendarCells.map((dt, idx) => {
                const isWeekend = idx % 7 >= 5;
                if (!dt) {
                  return (
                    <div
                      key={`blank-${idx}`}
                      className={`min-h-[118px] p-2 ${
                        isWeekend
                          ? "bg-slate-50/70 dark:bg-slate-900/40"
                          : "bg-gray-50/40 dark:bg-gray-900/20"
                      }`}
                    />
                  );
                }

                const isToday = dt === todayDate;
                const entries = entriesByDate.get(dt) ?? [];
                const visibleEntries = entries.slice(0, MAX_PILLS_PER_DAY);
                const hiddenCount = Math.max(0, entries.length - MAX_PILLS_PER_DAY);
                const dayNum = dt.slice(8, 10);

                return (
                  <div
                    key={dt}
                    onClick={() => handleDayQuickClick(dt)}
                    className={`group min-h-[118px] cursor-pointer p-2 transition hover:bg-brand-50/25 dark:hover:bg-brand-500/5 ${
                      isToday
                        ? "bg-brand-50/35 ring-1 ring-inset ring-brand-300 dark:bg-brand-500/10 dark:ring-brand-500/40"
                        : isWeekend
                          ? "bg-slate-50/60 dark:bg-slate-900/30"
                          : "bg-white dark:bg-transparent"
                    }`}
                  >
                    {/* Date Number & Quick Add */}
                    <div className="mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs font-bold ${
                            isToday
                              ? "bg-brand-600 text-white"
                              : "text-gray-800 dark:text-gray-200"
                          }`}
                        >
                          {dayNum}
                        </span>
                        {isToday && (
                          <span className="text-[10px] font-semibold text-brand-700 dark:text-brand-300">
                            Today
                          </span>
                        )}
                      </div>

                      {canMutate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDayQuickClick(dt);
                          }}
                          title="Assign or view day"
                          className="rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-gray-500 opacity-0 transition group-hover:opacity-100 hover:border-brand-400 hover:text-brand-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                        >
                          +
                        </button>
                      )}
                    </div>

                    {/* Day Assignments & Leaves */}
                    <div className="space-y-1">
                      {visibleEntries.map((entry, eIdx) => {
                        if (entry.kind === "leave") {
                          return (
                            <button
                              key={`lv-${entry.staff.id}-${eIdx}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectCell({
                                  staff: entry.staff,
                                  dutyDate: dt,
                                  assignment: null,
                                  leaveEntry: entry.leave,
                                });
                              }}
                              title={`${entry.staff.staffName} · ${entry.leave.leaveTypeName}`}
                              className="flex w-full items-center gap-1.5 truncate rounded bg-red-100 px-1.5 py-0.5 text-left text-[10px] font-semibold text-red-700 hover:bg-red-200/80 dark:bg-red-900/40 dark:text-red-300"
                            >
                              <span className="font-bold">L</span>
                              <span className="truncate">{entry.staff.staffName}</span>
                            </button>
                          );
                        }

                        const a = entry.assignment;
                        if (a.entryType === "WEEKLY_OFF") {
                          return (
                            <button
                              key={`off-${a.id}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectCell({
                                  staff: entry.staff,
                                  dutyDate: dt,
                                  assignment: a,
                                  leaveEntry: entry.leave,
                                });
                              }}
                              className="flex w-full items-center gap-1.5 truncate rounded bg-slate-200 px-1.5 py-0.5 text-left text-[10px] font-semibold text-slate-700 hover:bg-slate-300/80 dark:bg-slate-700 dark:text-slate-200"
                            >
                              <span className="font-bold">OFF</span>
                              <span className="truncate">{entry.staff.staffName}</span>
                            </button>
                          );
                        }

                        const bg = a.color || "#3B82F6";
                        const fg = getAccessibleContrastTextColor(bg);
                        return (
                          <button
                            key={`asg-${a.id}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectCell({
                                staff: entry.staff,
                                dutyDate: dt,
                                assignment: a,
                                leaveEntry: entry.leave,
                              });
                            }}
                            title={`${entry.staff.staffName} · ${a.shiftName} (${a.departmentName})${a.conflictReason ? ` · CONFLICT: ${a.conflictReason}` : ""}`}
                            style={{ backgroundColor: bg, color: fg }}
                            className={`flex w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-left text-[10px] font-semibold transition hover:opacity-90 ${
                              a.conflictFlag ? "ring-2 ring-red-500" : ""
                            } ${
                              a.rosterStatus === "Draft"
                                ? "border border-dashed border-white/80 opacity-85"
                                : ""
                            }`}
                          >
                            <span className="shrink-0 font-bold">
                              {a.shiftCode}
                              {a.conflictFlag ? "!" : a.rosterStatus === "Draft" ? "*" : ""}
                            </span>
                            <span className="truncate">{entry.staff.staffName}</span>
                          </button>
                        );
                      })}

                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDayModalDate(dt);
                          }}
                          className="w-full rounded bg-gray-100 px-1.5 py-0.5 text-center text-[10px] font-semibold text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
                        >
                          +{hiddenCount} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500 dark:border-gray-800">
          * Draft assignments are shown with dashed border until published. Red outline (!) indicates leave/conflict needing replacement. Click any day to assign or inspect staff.
        </div>
      </div>

      {/* Monthly Staff Summary Table */}
      {staffTotals.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
          <div className="border-b border-gray-100 px-4 py-2.5 text-xs font-bold text-gray-800 dark:border-gray-800 dark:text-gray-200">
            Monthly Staff Workload Summary ({data.staff.length} staff)
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-xs">
              <thead className="bg-gray-50 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                <tr>
                  <th className="border-b border-gray-200 px-4 py-2 text-left dark:border-gray-700">
                    Staff Member
                  </th>
                  <th className="border-b border-gray-200 px-3 py-2 text-center dark:border-gray-700">
                    Duties
                  </th>
                  <th className="border-b border-gray-200 px-3 py-2 text-center dark:border-gray-700">
                    OFF
                  </th>
                  <th className="border-b border-gray-200 px-3 py-2 text-center dark:border-gray-700">
                    Leave
                  </th>
                  <th className="border-b border-gray-200 px-3 py-2 text-center dark:border-gray-700">
                    Scheduled Hrs
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {staffTotals.map(({ staff: st, dutyCount, offCount, leaveCount, totalMin }) => (
                  <tr key={st.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => onSelectStaff(st)}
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
                    <td className="px-3 py-2 text-center font-semibold text-gray-800 dark:text-gray-200">
                      {dutyCount}
                    </td>
                    <td className="px-3 py-2 text-center text-gray-500">{offCount}</td>
                    <td className="px-3 py-2 text-center text-red-600">{leaveCount}</td>
                    <td className="px-3 py-2 text-center font-bold text-gray-900 dark:text-white">
                      {formatMinutesAsHoursLabel(totalMin)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Day Detail Modal (for multi-staff or +N more days) */}
      {dayModalDate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setDayModalDate(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-700 dark:bg-gray-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Roster for {dayModalDate}
                </h3>
                <p className="text-[11px] text-gray-500">
                  Click any staff member to assign, edit, or mark weekly off.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDayModalDate(null)}
                className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
              >
                Close
              </button>
            </div>

            <div className="max-h-[60vh] divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
              {data.staff.map((st) => {
                const assigns = assignmentByStaffDate.get(`${st.id}:${dayModalDate}`) ?? [];
                const leave = leaveByStaffDate.get(`${st.id}:${dayModalDate}`) ?? null;
                const primaryAssign = assigns[0] ?? null;

                return (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-gray-50/70 dark:hover:bg-gray-800/40"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-gray-900 dark:text-white">
                        {st.staffName}
                      </div>
                      <div className="truncate text-[10px] text-gray-500">
                        {st.staffCode} · {st.categoryName} · {st.primaryDepartmentName}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {assigns.length > 0 ? (
                        assigns.map((a) =>
                          a.entryType === "WEEKLY_OFF" ? (
                            <span
                              key={a.id}
                              className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                            >
                              OFF
                            </span>
                          ) : (
                            <span
                              key={a.id}
                              style={{
                                backgroundColor: a.color || "#3B82F6",
                                color: getAccessibleContrastTextColor(a.color || "#3B82F6"),
                              }}
                              className="rounded px-2 py-0.5 text-[10px] font-bold"
                            >
                              {a.shiftCode} · {a.shiftName}
                            </span>
                          ),
                        )
                      ) : leave ? (
                        <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                          Leave ({leave.leaveTypeName})
                        </span>
                      ) : (
                        <span className="text-[11px] text-gray-400">Unassigned</span>
                      )}

                      {canMutate && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetDate = dayModalDate;
                            setDayModalDate(null);
                            onSelectCell({
                              staff: st,
                              dutyDate: targetDate,
                              assignment: primaryAssign,
                              leaveEntry: leave,
                            });
                          }}
                          className="rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-200"
                        >
                          {primaryAssign ? "Edit" : "Assign"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import type { PoolClient } from "pg";
import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import {
  addDaysToIsoDate,
  computeLeaveUtcWindow,
  computeShiftDurationMinutes,
  computeShiftUtcWindow,
  getMonthCalendarDays,
  getWeekCalendarDays,
  intervalsOverlap,
  isRequirementEffectiveOnDate,
  minRestHoursAroundCandidate,
} from "@/lib/services/resource-calculations";
import {
  bulkAssignSchema,
  copyPreviousWeekSchema,
  dutyAssignmentUpsertSchema,
  publishRosterSchema,
} from "@/lib/validation/resource-schemas";
import {
  fetchNormalizedDepartments,
  fetchPolicySettings,
  recordResourceAudit,
  syncDoctorsToStaffResources,
  type DepartmentOptionDto,
  type DutyAssignmentDto,
  type LeaveEntryDto,
  type PolicySettingsDto,
  type ShiftDto,
  type StaffCategoryDto,
  type StaffingRequirementDto,
  type StaffResourceDto,
} from "@/lib/services/resource/shared";
import {
  listShifts,
  listStaffingRequirements,
  listStaffMasterData,
} from "@/lib/services/resource/masters.service";

export type RosterPeriodDto = {
  id: number | null;
  periodType: "week" | "month";
  startDate: string;
  endDate: string;
  status: "Draft" | "Validated" | "Published";
  version: number;
  shortageAckReason: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
};

export type RosterConflictItem = {
  staffId: number;
  staffName: string;
  dutyDate: string;
  reason: string;
  kind:
    | "leave"
    | "overlap"
    | "ineligible_dept"
    | "inactive_staff"
    | "inactive_shift"
    | "weekly_off"
    | "rest_period"
    | "max_hours"
    | "existing_assignment"
    | "duplicate";
};

export type DutyRosterResponseDto = {
  view: "week" | "month";
  startDate: string;
  endDate: string;
  today: string;
  timezone: string;
  dates: string[];
  period: RosterPeriodDto;
  policy: PolicySettingsDto;
  departments: DepartmentOptionDto[];
  categories: StaffCategoryDto[];
  shifts: ShiftDto[];
  staff: StaffResourceDto[];
  assignments: DutyAssignmentDto[];
  leaves: LeaveEntryDto[];
  requirements: StaffingRequirementDto[];
  auditLogs: Array<{
    id: number;
    entityType: string;
    action: string;
    dutyDate: string | null;
    reason: string | null;
    changedBy: string | null;
    changedAt: string;
    previousData: unknown;
    newData: unknown;
  }>;
};

function mapAssignmentRow(
  r: Record<string, unknown>,
  deptById: Map<number, string>,
): DutyAssignmentDto {
  const deptId = r.department_id !== null && r.department_id !== undefined ? Number(r.department_id) : null;
  return {
    id: Number(r.id),
    staffId: Number(r.staff_id),
    staffCode: String(r.staff_code ?? ""),
    staffName: String(r.staff_name ?? ""),
    categoryId: Number(r.category_id ?? 0),
    categoryCode: String(r.category_code ?? ""),
    categoryName: String(r.category_name ?? ""),
    departmentId: deptId,
    departmentName: deptId ? deptById.get(deptId) ?? "Unassigned" : "Unassigned",
    shiftId: r.shift_id !== null && r.shift_id !== undefined ? Number(r.shift_id) : null,
    shiftCode: r.snapshot_shift_code ? String(r.snapshot_shift_code) : null,
    shiftName: r.snapshot_shift_name ? String(r.snapshot_shift_name) : null,
    startTime: r.snapshot_start_time ? String(r.snapshot_start_time).slice(0, 5) : null,
    endTime: r.snapshot_end_time ? String(r.snapshot_end_time).slice(0, 5) : null,
    isOvernight: Boolean(r.snapshot_is_overnight),
    durationMinutes: Number(r.snapshot_duration_minutes ?? 0),
    breakMinutes: Number(r.snapshot_break_minutes ?? 0),
    color: r.snapshot_color ? String(r.snapshot_color) : null,
    dutyDate: String(r.duty_date ?? "").slice(0, 10),
    entryType: r.entry_type === "WEEKLY_OFF" ? "WEEKLY_OFF" : "SHIFT",
    rosterStatus: (r.roster_status as "Draft" | "Published" | "Cancelled") ?? "Draft",
    conflictFlag: Boolean(r.conflict_flag),
    conflictReason: r.conflict_reason ? String(r.conflict_reason) : null,
    replacedFromStaffId: r.replaced_from_staff_id ? Number(r.replaced_from_staff_id) : null,
    wardName: r.ward_name ? String(r.ward_name) : null,
    remarks: r.remarks ? String(r.remarks) : null,
    startAtUtc: r.start_at_utc ? new Date(String(r.start_at_utc)).toISOString() : null,
    endAtUtc: r.end_at_utc ? new Date(String(r.end_at_utc)).toISOString() : null,
    version: Number(r.version ?? 1),
  };
}

export async function getDutyRosterData(
  hname: string,
  params: {
    view?: "week" | "month";
    anchorDate?: string | null;
    month?: string | null;
    departmentId?: number | null;
    categoryId?: number | null;
    shiftId?: number | null;
    search?: string | null;
  } = {},
): Promise<DutyRosterResponseDto> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);
  await syncDoctorsToStaffResources(pool);

  const today = getTodayInTimezone(tz.timezone);
  const view: "week" | "month" = params.view === "month" ? "month" : "week";
  const dates =
    view === "month"
      ? getMonthCalendarDays(
          params.month && /^\d{4}-\d{2}$/.test(params.month)
            ? params.month
            : today.slice(0, 7),
        )
      : getWeekCalendarDays(
          params.anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(params.anchorDate)
            ? params.anchorDate
            : today,
        );

  const startDate = dates[0] ?? today;
  const endDate = dates[dates.length - 1] ?? today;

  const [
    masterBoot,
    shifts,
    requirements,
    policy,
    periodRes,
    assignRes,
    leaveRes,
    auditRes,
  ] = await Promise.all([
    listStaffMasterData(hname, { syncDoctors: false }),
    listShifts(hname),
    listStaffingRequirements(hname),
    fetchPolicySettings(pool),
    pool.query<Record<string, unknown>>(
      `SELECT * FROM resource_roster_periods
       WHERE period_type = $1 AND start_date = $2::date AND end_date = $3::date
       LIMIT 1`,
      [view, startDate, endDate],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT
         a.*,
         s.staff_code,
         s.staff_name,
         s.category_id,
         c.code AS category_code,
         c.name AS category_name
       FROM resource_duty_assignments a
       JOIN staff_master s ON s.id = a.staff_id
       JOIN staff_category_master c ON c.id = s.category_id
       WHERE a.duty_date >= $1::date AND a.duty_date <= $2::date
         AND a.roster_status <> 'Cancelled'
       ORDER BY a.duty_date ASC, a.id ASC`,
      [startDate, endDate],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT
         l.*,
         s.staff_code,
         s.staff_name,
         s.primary_department_id,
         c.name AS category_name
       FROM resource_leave_entries l
       JOIN staff_master s ON s.id = l.staff_id
       JOIN staff_category_master c ON c.id = s.category_id
       WHERE l.status = 'Active'
         AND l.to_date >= $1::date
         AND l.from_date <= $2::date
       ORDER BY l.from_date ASC`,
      [startDate, endDate],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT id, entity_type, action, duty_date::text AS duty_date, reason,
              changed_by, changed_at, previous_data, new_data
       FROM resource_audit_logs
       WHERE entity_type IN ('duty_assignment', 'roster_period', 'leave_replacement')
       ORDER BY changed_at DESC
       LIMIT 30`,
    ),
  ]);

  const deptById = new Map<number, string>(
    masterBoot.departments.map((d) => [d.id, d.name]),
  );

  let staff = masterBoot.staff.filter((s) => s.isActive);
  if (params.departmentId) {
    staff = staff.filter((s) =>
      s.eligibleDepartmentIds.includes(params.departmentId!),
    );
  }
  if (params.categoryId) {
    staff = staff.filter((s) => s.categoryId === params.categoryId);
  }
  if (params.search && params.search.trim()) {
    const q = params.search.trim().toLowerCase();
    staff = staff.filter(
      (s) =>
        s.staffName.toLowerCase().includes(q) ||
        s.staffCode.toLowerCase().includes(q) ||
        s.categoryName.toLowerCase().includes(q) ||
        s.primaryDepartmentName.toLowerCase().includes(q),
    );
  }

  let assignments = assignRes.rows.map((r) => mapAssignmentRow(r, deptById));
  if (params.departmentId) {
    assignments = assignments.filter(
      (a) => a.departmentId === params.departmentId || a.entryType === "WEEKLY_OFF",
    );
  }
  if (params.shiftId) {
    assignments = assignments.filter((a) => a.shiftId === params.shiftId);
  }

  const leaves: LeaveEntryDto[] = leaveRes.rows.map((r) => {
    const deptId = r.primary_department_id ? Number(r.primary_department_id) : null;
    return {
      id: Number(r.id),
      staffId: Number(r.staff_id),
      staffCode: String(r.staff_code ?? ""),
      staffName: String(r.staff_name ?? ""),
      categoryName: String(r.category_name ?? ""),
      departmentId: deptId,
      departmentName: deptId ? deptById.get(deptId) ?? "Unassigned" : "Unassigned",
      leaveTypeId: Number(r.leave_type_id),
      leaveTypeName: String(r.leave_type_name ?? ""),
      fromDate: String(r.from_date ?? "").slice(0, 10),
      toDate: String(r.to_date ?? "").slice(0, 10),
      isPartial: Boolean(r.is_partial),
      startTime: r.start_time ? String(r.start_time).slice(0, 5) : null,
      endTime: r.end_time ? String(r.end_time).slice(0, 5) : null,
      durationDays: Number(r.duration_days ?? 1),
      reason: r.reason ? String(r.reason) : null,
      status: r.status === "Cancelled" ? "Cancelled" : "Active",
      recordedBy: r.recorded_by ? String(r.recorded_by) : null,
      createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : "",
      conflictingAssignments: [],
      replacementStatus: "None",
    };
  });

  const pRow = periodRes.rows[0];
  const hasPublishedRows = assignments.some((a) => a.rosterStatus === "Published");
  const period: RosterPeriodDto = {
    id: pRow ? Number(pRow.id) : null,
    periodType: view,
    startDate,
    endDate,
    status: pRow
      ? (pRow.status as "Draft" | "Validated" | "Published")
      : hasPublishedRows
        ? "Published"
        : "Draft",
    version: pRow ? Number(pRow.version ?? 1) : 1,
    shortageAckReason: pRow?.shortage_ack_reason ? String(pRow.shortage_ack_reason) : null,
    publishedBy: pRow?.published_by ? String(pRow.published_by) : null,
    publishedAt: pRow?.published_at ? new Date(String(pRow.published_at)).toISOString() : null,
  };

  return {
    view,
    startDate,
    endDate,
    today,
    timezone: tz.timezone,
    dates,
    period,
    policy,
    departments: masterBoot.departments,
    categories: masterBoot.categories,
    shifts,
    staff,
    assignments,
    leaves,
    requirements,
    auditLogs: auditRes.rows.map((r) => ({
      id: Number(r.id),
      entityType: String(r.entity_type ?? ""),
      action: String(r.action ?? ""),
      dutyDate: r.duty_date ? String(r.duty_date).slice(0, 10) : null,
      reason: r.reason ? String(r.reason) : null,
      changedBy: r.changed_by ? String(r.changed_by) : null,
      changedAt: r.changed_at ? new Date(String(r.changed_at)).toISOString() : "",
      previousData: r.previous_data ?? null,
      newData: r.new_data ?? null,
    })),
  };
}

/**
 * Validates a single shift or weekly-off assignment inside an open transaction,
 * enforcing active status, eligibility, leave exclusion, overnight UTC overlap,
 * rest period, and weekly/daily hour limits.
 */
async function validateCandidateAssignmentTx(
  client: PoolClient,
  params: {
    staffId: number;
    dutyDate: string;
    entryType: "SHIFT" | "WEEKLY_OFF";
    departmentId: number | null;
    shiftId: number | null;
    excludeAssignmentId?: number | null;
    timezone: string;
    policy: PolicySettingsDto;
    deptsMap: Map<number, DepartmentOptionDto>;
  },
): Promise<{
  staffName: string;
  snapshot: {
    shiftCode: string | null;
    shiftName: string | null;
    startTime: string | null;
    endTime: string | null;
    isOvernight: boolean;
    durationMinutes: number;
    breakMinutes: number;
    color: string | null;
    startAtIso: string | null;
    endAtIso: string | null;
  };
  conflict: RosterConflictItem | null;
}> {
  const staffRes = await client.query<Record<string, unknown>>(
    `SELECT id, staff_name, is_active, primary_department_id, eligible_department_ids, max_weekly_hours
     FROM staff_master WHERE id = $1 LIMIT 1`,
    [params.staffId],
  );
  if (staffRes.rowCount === 0) {
    throw new NotFoundError("Staff member not found.");
  }
  const staffRow = staffRes.rows[0];
  const staffName = String(staffRow.staff_name ?? "");
  if (!staffRow.is_active) {
    return {
      staffName,
      snapshot: {
        shiftCode: null,
        shiftName: null,
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: null,
        startAtIso: null,
        endAtIso: null,
      },
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: `${staffName} is inactive and cannot be scheduled.`,
        kind: "inactive_staff",
      },
    };
  }

  // Check active leave overlapping this date / shift
  const leaveRes = await client.query<Record<string, unknown>>(
    `SELECT * FROM resource_leave_entries
     WHERE staff_id = $1 AND status = 'Active'
       AND from_date <= $2::date AND to_date >= $2::date`,
    [params.staffId, params.dutyDate],
  );

  if (params.entryType === "WEEKLY_OFF") {
    if ((leaveRes.rowCount ?? 0) > 0) {
      const lv = leaveRes.rows[0];
      return {
        staffName,
        snapshot: {
          shiftCode: "OFF",
          shiftName: "Weekly Off",
          startTime: null,
          endTime: null,
          isOvernight: false,
          durationMinutes: 0,
          breakMinutes: 0,
          color: "#64748B",
          startAtIso: null,
          endAtIso: null,
        },
        conflict: {
          staffId: params.staffId,
          staffName,
          dutyDate: params.dutyDate,
          reason: `${staffName} has recorded ${String(lv.leave_type_name)} on ${params.dutyDate}.`,
          kind: "leave",
        },
      };
    }

    const existingShifts = await client.query<{ id: number }>(
      `SELECT id FROM resource_duty_assignments
       WHERE staff_id = $1 AND duty_date = $2::date
         AND roster_status <> 'Cancelled'
         AND ($3::bigint IS NULL OR id <> $3::bigint)`,
      [params.staffId, params.dutyDate, params.excludeAssignmentId ?? null],
    );
    if ((existingShifts.rowCount ?? 0) > 0) {
      return {
        staffName,
        snapshot: {
          shiftCode: "OFF",
          shiftName: "Weekly Off",
          startTime: null,
          endTime: null,
          isOvernight: false,
          durationMinutes: 0,
          breakMinutes: 0,
          color: "#64748B",
          startAtIso: null,
          endAtIso: null,
        },
        conflict: {
          staffId: params.staffId,
          staffName,
          dutyDate: params.dutyDate,
          reason: `${staffName} already has a duty/off entry on ${params.dutyDate}.`,
          kind: "weekly_off",
        },
      };
    }

    return {
      staffName,
      snapshot: {
        shiftCode: "OFF",
        shiftName: "Weekly Off",
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: "#64748B",
        startAtIso: null,
        endAtIso: null,
      },
      conflict: null,
    };
  }

  // SHIFT entry validation
  if (!params.departmentId) {
    return {
      staffName,
      snapshot: {
        shiftCode: null,
        shiftName: null,
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: null,
        startAtIso: null,
        endAtIso: null,
      },
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: "Department is required for a duty shift.",
        kind: "ineligible_dept",
      },
    };
  }

  const dept = params.deptsMap.get(params.departmentId);
  if (!dept || !dept.isActive) {
    return {
      staffName,
      snapshot: {
        shiftCode: null,
        shiftName: null,
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: null,
        startAtIso: null,
        endAtIso: null,
      },
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: "Selected department is invalid or inactive.",
        kind: "ineligible_dept",
      },
    };
  }

  const primaryDeptId = staffRow.primary_department_id ? Number(staffRow.primary_department_id) : null;
  const eligibleArr = Array.isArray(staffRow.eligible_department_ids)
    ? staffRow.eligible_department_ids.map(Number)
    : [];
  const isEligible =
    params.departmentId === primaryDeptId || eligibleArr.includes(params.departmentId);
  if (!isEligible) {
    return {
      staffName,
      snapshot: {
        shiftCode: null,
        shiftName: null,
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: null,
        startAtIso: null,
        endAtIso: null,
      },
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: `${staffName} is not eligible for ${dept.name}.`,
        kind: "ineligible_dept",
      },
    };
  }

  if (!params.shiftId) {
    return {
      staffName,
      snapshot: {
        shiftCode: null,
        shiftName: null,
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: null,
        startAtIso: null,
        endAtIso: null,
      },
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: "A valid active shift is required.",
        kind: "inactive_shift",
      },
    };
  }

  const shiftRes = await client.query<Record<string, unknown>>(
    `SELECT * FROM resource_shift_master WHERE id = $1 LIMIT 1`,
    [params.shiftId],
  );
  if (shiftRes.rowCount === 0 || !shiftRes.rows[0].is_active) {
    return {
      staffName,
      snapshot: {
        shiftCode: null,
        shiftName: null,
        startTime: null,
        endTime: null,
        isOvernight: false,
        durationMinutes: 0,
        breakMinutes: 0,
        color: null,
        startAtIso: null,
        endAtIso: null,
      },
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: "Selected shift does not exist or is inactive.",
        kind: "inactive_shift",
      },
    };
  }

  const sh = shiftRes.rows[0];
  const startTime = String(sh.start_time ?? "").slice(0, 5);
  const endTime = String(sh.end_time ?? "").slice(0, 5);
  const breakMinutes = Number(sh.break_minutes ?? 0);
  const durationMinutes = computeShiftDurationMinutes(startTime, endTime, breakMinutes);
  const utcWin = computeShiftUtcWindow(
    params.dutyDate,
    startTime,
    endTime,
    params.timezone,
  );

  const snapshot = {
    shiftCode: String(sh.shift_code),
    shiftName: String(sh.shift_name),
    startTime,
    endTime,
    isOvernight: utcWin.isOvernight,
    durationMinutes,
    breakMinutes,
    color: String(sh.color ?? "#3B82F6"),
    startAtIso: utcWin.startAtIso,
    endAtIso: utcWin.endAtIso,
  };

  // Leave check (full day or partial overlap)
  for (const lv of leaveRes.rows) {
    const lvWin = computeLeaveUtcWindow(
      String(lv.from_date).slice(0, 10),
      String(lv.to_date).slice(0, 10),
      Boolean(lv.is_partial),
      lv.start_time ? String(lv.start_time) : null,
      lv.end_time ? String(lv.end_time) : null,
      params.timezone,
    );
    if (intervalsOverlap(utcWin.startMs, utcWin.endMs, lvWin.startMs, lvWin.endMs)) {
      return {
        staffName,
        snapshot,
        conflict: {
          staffId: params.staffId,
          staffName,
          dutyDate: params.dutyDate,
          reason: `${staffName} is on ${String(lv.leave_type_name)} during this shift window.`,
          kind: "leave",
        },
      };
    }
  }

  // Adjacent shifts & same-day entries (lock candidate staff's surrounding dates for concurrency safety)
  const prevDate = addDaysToIsoDate(params.dutyDate, -1);
  const nextDate = addDaysToIsoDate(params.dutyDate, 1);
  const weekDays = getWeekCalendarDays(params.dutyDate);
  const weekStart = weekDays[0] ?? prevDate;
  const weekEnd = weekDays[weekDays.length - 1] ?? nextDate;
  const rangeStart = weekStart < prevDate ? weekStart : prevDate;
  const rangeEnd = weekEnd > nextDate ? weekEnd : nextDate;

  const existingRes = await client.query<Record<string, unknown>>(
    `SELECT * FROM resource_duty_assignments
     WHERE staff_id = $1
       AND duty_date >= $2::date AND duty_date <= $3::date
       AND roster_status <> 'Cancelled'
       AND ($4::bigint IS NULL OR id <> $4::bigint)
     FOR UPDATE`,
    [params.staffId, rangeStart, rangeEnd, params.excludeAssignmentId ?? null],
  );

  const surroundingShiftWindows: Array<{ startMs: number; endMs: number }> = [];
  let sameDayShiftMinutes = 0;
  let sameDayShiftCount = 0;
  let weekShiftMinutes = 0;

  for (const ex of existingRes.rows) {
    const exDate = String(ex.duty_date ?? "").slice(0, 10);
    if (exDate === params.dutyDate && ex.entry_type === "WEEKLY_OFF") {
      return {
        staffName,
        snapshot,
        conflict: {
          staffId: params.staffId,
          staffName,
          dutyDate: params.dutyDate,
          reason: `${staffName} is marked Weekly Off on ${params.dutyDate}.`,
          kind: "weekly_off",
        },
      };
    }

    if (ex.entry_type === "SHIFT") {
      if (exDate === params.dutyDate) {
        if (Number(ex.shift_id) === params.shiftId) {
          return {
            staffName,
            snapshot,
            conflict: {
              staffId: params.staffId,
              staffName,
              dutyDate: params.dutyDate,
              reason: `${staffName} is already assigned to this shift on ${params.dutyDate}.`,
              kind: "duplicate",
            },
          };
        }
        sameDayShiftCount += 1;
        sameDayShiftMinutes += Number(ex.snapshot_duration_minutes ?? 0);
      }
      if (exDate >= weekStart && exDate <= weekEnd) {
        weekShiftMinutes += Number(ex.snapshot_duration_minutes ?? 0);
      }

      if (ex.start_at_utc && ex.end_at_utc) {
        const exStartMs = new Date(String(ex.start_at_utc)).getTime();
        const exEndMs = new Date(String(ex.end_at_utc)).getTime();
        if (intervalsOverlap(exStartMs, exEndMs, utcWin.startMs, utcWin.endMs)) {
          return {
            staffName,
            snapshot,
            conflict: {
              staffId: params.staffId,
              staffName,
              dutyDate: params.dutyDate,
              reason: `Overlaps with ${String(ex.snapshot_shift_name ?? "existing shift")} on ${exDate} (${String(ex.snapshot_start_time ?? "")}–${String(ex.snapshot_end_time ?? "")}).`,
              kind: "overlap",
            },
          };
        }
        surroundingShiftWindows.push({ startMs: exStartMs, endMs: exEndMs });
      }
    }
  }

  if (sameDayShiftCount > 0 && !params.policy.allowMultipleShiftsPerDay) {
    return {
      staffName,
      snapshot,
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: `${staffName} already has a shift assigned on ${params.dutyDate} (hospital policy allows one shift per day).`,
        kind: "overlap",
      },
    };
  }

  if (params.policy.minRestHours > 0) {
    const gap = minRestHoursAroundCandidate(surroundingShiftWindows, {
      startMs: utcWin.startMs,
      endMs: utcWin.endMs,
    });
    if (gap !== null && gap < params.policy.minRestHours) {
      return {
        staffName,
        snapshot,
        conflict: {
          staffId: params.staffId,
          staffName,
          dutyDate: params.dutyDate,
          reason: `Rest gap (${gap.toFixed(1)}h) is below minimum required ${params.policy.minRestHours}h rest period.`,
          kind: "rest_period",
        },
      };
    }
  }

  if (
    params.policy.maxDailyDutyHours &&
    (sameDayShiftMinutes + durationMinutes) / 60 > params.policy.maxDailyDutyHours
  ) {
    return {
      staffName,
      snapshot,
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: `Daily duty hours exceed policy limit of ${params.policy.maxDailyDutyHours}h.`,
        kind: "max_hours",
      },
    };
  }

  const staffWeeklyCap =
    staffRow.max_weekly_hours !== null && staffRow.max_weekly_hours !== undefined
      ? Number(staffRow.max_weekly_hours)
      : params.policy.maxWeeklyDutyHours;
  if (
    staffWeeklyCap &&
    (weekShiftMinutes + durationMinutes) / 60 > staffWeeklyCap
  ) {
    return {
      staffName,
      snapshot,
      conflict: {
        staffId: params.staffId,
        staffName,
        dutyDate: params.dutyDate,
        reason: `Weekly duty hours exceed configured limit of ${staffWeeklyCap}h.`,
        kind: "max_hours",
      },
    };
  }

  return { staffName, snapshot, conflict: null };
}

export async function upsertDutyAssignment(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<{ id: number; version: number }> {
  const parsed = dutyAssignmentUpsertSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid duty assignment.");
  }
  const input = parsed.data;
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const saved = await withTransaction(pool, async (client) => {
    const [policy, depts] = await Promise.all([
      fetchPolicySettings(client),
      fetchNormalizedDepartments(client),
    ]);
    const deptsMap = new Map<number, DepartmentOptionDto>(depts.map((d) => [d.id, d]));

    let existingRow: Record<string, unknown> | null = null;
    if (input.assignmentId) {
      const exRes = await client.query<Record<string, unknown>>(
        `SELECT * FROM resource_duty_assignments WHERE id = $1 FOR UPDATE`,
        [input.assignmentId],
      );
      if (exRes.rowCount === 0) throw new NotFoundError("Duty assignment not found.");
      existingRow = exRes.rows[0];
      if (
        input.expectedVersion !== undefined &&
        Number(existingRow.version ?? 1) !== input.expectedVersion
      ) {
        throw new ConflictError(
          "This duty assignment was modified by another administrator. Please refresh and try again.",
        );
      }
    }

    const check = await validateCandidateAssignmentTx(client, {
      staffId: input.staffId,
      dutyDate: input.dutyDate,
      entryType: input.entryType,
      departmentId: input.departmentId ?? null,
      shiftId: input.shiftId ?? null,
      excludeAssignmentId: input.assignmentId ?? null,
      timezone: tz.timezone,
      policy,
      deptsMap,
    });

    if (check.conflict) {
      throw new ConflictError(check.conflict.reason);
    }

    if (existingRow) {
      const nextVersion = Number(existingRow.version ?? 1) + 1;
      const targetStatus =
        existingRow.roster_status === "Published" ? "Published" : "Draft";
      const updated = await client.query<{ id: number; version: number }>(
        `UPDATE resource_duty_assignments
         SET department_id = $1,
             shift_id = $2,
             entry_type = $3,
             roster_status = $4,
             conflict_flag = FALSE,
             conflict_reason = NULL,
             ward_name = $5,
             remarks = $6,
             snapshot_shift_code = $7,
             snapshot_shift_name = $8,
             snapshot_start_time = $9,
             snapshot_end_time = $10,
             snapshot_is_overnight = $11,
             snapshot_duration_minutes = $12,
             snapshot_break_minutes = $13,
             snapshot_color = $14,
             start_at_utc = $15::timestamptz,
             end_at_utc = $16::timestamptz,
             version = $17,
             updated_by = $18,
             updated_at = NOW()
         WHERE id = $19
         RETURNING id, version`,
        [
          input.entryType === "SHIFT" ? input.departmentId ?? null : null,
          input.entryType === "SHIFT" ? input.shiftId ?? null : null,
          input.entryType,
          targetStatus,
          input.wardName?.trim() || null,
          input.remarks?.trim() || null,
          check.snapshot.shiftCode,
          check.snapshot.shiftName,
          check.snapshot.startTime,
          check.snapshot.endTime,
          check.snapshot.isOvernight,
          check.snapshot.durationMinutes,
          check.snapshot.breakMinutes,
          check.snapshot.color,
          check.snapshot.startAtIso,
          check.snapshot.endAtIso,
          nextVersion,
          actorUsername ?? null,
          input.assignmentId,
        ],
      );

      await recordResourceAudit(client, {
        entityType: "duty_assignment",
        entityId: String(input.assignmentId),
        action: existingRow.roster_status === "Published" ? "modify_published" : "update",
        dutyDate: input.dutyDate,
        staffId: input.staffId,
        departmentId: input.departmentId ?? null,
        previousData: existingRow,
        newData: { ...input, snapshot: check.snapshot },
        reason: input.reason ?? input.remarks ?? null,
        changedBy: actorUsername,
      });

      return updated.rows[0];
    }

    const inserted = await client.query<{ id: number; version: number }>(
      `INSERT INTO resource_duty_assignments (
         staff_id, department_id, shift_id, duty_date, entry_type, roster_status,
         ward_name, remarks, snapshot_shift_code, snapshot_shift_name,
         snapshot_start_time, snapshot_end_time, snapshot_is_overnight,
         snapshot_duration_minutes, snapshot_break_minutes, snapshot_color,
         start_at_utc, end_at_utc, created_by, updated_by
       )
       VALUES ($1, $2, $3, $4::date, $5, 'Draft', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::timestamptz, $17::timestamptz, $18, $18)
       RETURNING id, version`,
      [
        input.staffId,
        input.entryType === "SHIFT" ? input.departmentId ?? null : null,
        input.entryType === "SHIFT" ? input.shiftId ?? null : null,
        input.dutyDate,
        input.entryType,
        input.wardName?.trim() || null,
        input.remarks?.trim() || null,
        check.snapshot.shiftCode,
        check.snapshot.shiftName,
        check.snapshot.startTime,
        check.snapshot.endTime,
        check.snapshot.isOvernight,
        check.snapshot.durationMinutes,
        check.snapshot.breakMinutes,
        check.snapshot.color,
        check.snapshot.startAtIso,
        check.snapshot.endAtIso,
        actorUsername ?? null,
      ],
    );

    await recordResourceAudit(client, {
      entityType: "duty_assignment",
      entityId: String(inserted.rows[0].id),
      action: "create",
      dutyDate: input.dutyDate,
      staffId: input.staffId,
      departmentId: input.departmentId ?? null,
      newData: { ...input, snapshot: check.snapshot },
      reason: input.remarks ?? null,
      changedBy: actorUsername,
    });

    return inserted.rows[0];
  });

  publishTenantEvent(hname, ["resources", "appointments"]);
  return { id: Number(saved.id), version: Number(saved.version) };
}

export async function cancelDutyAssignment(
  hname: string,
  assignmentId: number,
  reason: string | null,
  actorUsername?: string,
): Promise<void> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    const prev = await client.query<Record<string, unknown>>(
      `SELECT * FROM resource_duty_assignments WHERE id = $1 FOR UPDATE`,
      [assignmentId],
    );
    if (prev.rowCount === 0) throw new NotFoundError("Duty assignment not found.");
    const row = prev.rows[0];

    await client.query(
      `UPDATE resource_duty_assignments
       SET roster_status = 'Cancelled',
           version = version + 1,
           updated_by = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [actorUsername ?? null, assignmentId],
    );

    await recordResourceAudit(client, {
      entityType: "duty_assignment",
      entityId: String(assignmentId),
      action: row.roster_status === "Published" ? "remove_published" : "remove",
      dutyDate: String(row.duty_date ?? "").slice(0, 10),
      staffId: Number(row.staff_id),
      departmentId: row.department_id ? Number(row.department_id) : null,
      previousData: row,
      reason: reason ?? "Removed from roster",
      changedBy: actorUsername,
    });
  });

  publishTenantEvent(hname, ["resources", "appointments"]);
}

export async function bulkAssignDuties(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
) {
  const parsed = bulkAssignSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid bulk assign request.");
  }
  const input = parsed.data;
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  return withTransaction(pool, async (client) => {
    const [policy, depts] = await Promise.all([
      fetchPolicySettings(client),
      fetchNormalizedDepartments(client),
    ]);
    const deptsMap = new Map<number, DepartmentOptionDto>(depts.map((d) => [d.id, d]));

    const validOps: Array<{
      staffId: number;
      staffName: string;
      dutyDate: string;
      existingId: number | null;
      existingStatus: string | null;
      departmentId: number | null;
      snapshot: Awaited<ReturnType<typeof validateCandidateAssignmentTx>>["snapshot"];
    }> = [];
    const conflicts: RosterConflictItem[] = [];
    const existingModifications: Array<{
      staffId: number;
      staffName: string;
      dutyDate: string;
      currentShift: string;
      rosterStatus: string;
    }> = [];

    for (const staffId of input.staffIds) {
      for (const dutyDate of input.dates) {
        const existingRes = await client.query<Record<string, unknown>>(
          `SELECT a.*, s.staff_name, s.primary_department_id
           FROM resource_duty_assignments a
           JOIN staff_master s ON s.id = a.staff_id
           WHERE a.staff_id = $1 AND a.duty_date = $2::date AND a.roster_status <> 'Cancelled'
           ORDER BY a.id DESC LIMIT 1`,
          [staffId, dutyDate],
        );
        const existing = existingRes.rows[0] ?? null;

        if (input.action === "remove") {
          if (existing) {
            existingModifications.push({
              staffId,
              staffName: String(existing.staff_name ?? ""),
              dutyDate,
              currentShift: String(existing.snapshot_shift_name ?? existing.entry_type),
              rosterStatus: String(existing.roster_status),
            });
            if (!input.previewOnly) {
              await client.query(
                `UPDATE resource_duty_assignments
                 SET roster_status = 'Cancelled', version = version + 1, updated_by = $1, updated_at = NOW()
                 WHERE id = $2`,
                [actorUsername ?? null, existing.id],
              );
              await recordResourceAudit(client, {
                entityType: "duty_assignment",
                entityId: String(existing.id),
                action: "bulk_remove",
                dutyDate,
                staffId,
                previousData: existing,
                changedBy: actorUsername,
              });
            }
          }
          continue;
        }

        if (input.action === "change_department") {
          if (!existing || existing.entry_type !== "SHIFT") {
            continue;
          }
          const check = await validateCandidateAssignmentTx(client, {
            staffId,
            dutyDate,
            entryType: "SHIFT",
            departmentId: input.departmentId ?? null,
            shiftId: existing.shift_id ? Number(existing.shift_id) : null,
            excludeAssignmentId: Number(existing.id),
            timezone: tz.timezone,
            policy,
            deptsMap,
          });
          if (check.conflict) {
            conflicts.push(check.conflict);
          } else {
            existingModifications.push({
              staffId,
              staffName: check.staffName,
              dutyDate,
              currentShift: String(existing.snapshot_shift_name ?? ""),
              rosterStatus: String(existing.roster_status),
            });
            validOps.push({
              staffId,
              staffName: check.staffName,
              dutyDate,
              existingId: Number(existing.id),
              existingStatus: String(existing.roster_status),
              departmentId: input.departmentId ?? null,
              snapshot: check.snapshot,
            });
          }
          continue;
        }

        // assign_shift or mark_off
        const staffLookup = await client.query<{
          staff_name: string;
          primary_department_id: number | null;
        }>(`SELECT staff_name, primary_department_id FROM staff_master WHERE id = $1 LIMIT 1`, [staffId]);
        const targetDeptId =
          input.departmentId ?? staffLookup.rows[0]?.primary_department_id ?? null;

        if (existing) {
          existingModifications.push({
            staffId,
            staffName: String(staffLookup.rows[0]?.staff_name ?? ""),
            dutyDate,
            currentShift: String(existing.snapshot_shift_name ?? existing.entry_type),
            rosterStatus: String(existing.roster_status),
          });
        }

        if (existing && input.conflictResolution === "skip_conflicts") {
          conflicts.push({
            staffId,
            staffName: String(staffLookup.rows[0]?.staff_name ?? ""),
            dutyDate,
            reason: `Existing assignment (${String(existing.snapshot_shift_code ?? existing.entry_type)}) kept.`,
            kind: "existing_assignment",
          });
          continue;
        }

        const check = await validateCandidateAssignmentTx(client, {
          staffId,
          dutyDate,
          entryType: input.action === "mark_off" ? "WEEKLY_OFF" : "SHIFT",
          departmentId: input.action === "mark_off" ? null : targetDeptId,
          shiftId: input.action === "mark_off" ? null : input.shiftId ?? null,
          excludeAssignmentId: existing ? Number(existing.id) : null,
          timezone: tz.timezone,
          policy,
          deptsMap,
        });

        if (check.conflict) {
          conflicts.push(check.conflict);
        } else {
          validOps.push({
            staffId,
            staffName: check.staffName,
            dutyDate,
            existingId: existing ? Number(existing.id) : null,
            existingStatus: existing ? String(existing.roster_status) : null,
            departmentId: input.action === "mark_off" ? null : targetDeptId,
            snapshot: check.snapshot,
          });
        }
      }
    }

    if (input.previewOnly) {
      return {
        previewOnly: true,
        validCount: validOps.length,
        conflictCount: conflicts.length,
        conflicts,
        existingModifications,
      };
    }

    let appliedCount = 0;
    for (const op of validOps) {
      const entryType = input.action === "mark_off" ? "WEEKLY_OFF" : "SHIFT";
      if (op.existingId) {
        await client.query(
          `UPDATE resource_duty_assignments
           SET department_id = $1,
               shift_id = COALESCE($2, shift_id),
               entry_type = CASE WHEN $3 = 'change_department' THEN entry_type ELSE $4 END,
               remarks = COALESCE($5, remarks),
               snapshot_shift_code = COALESCE($6, snapshot_shift_code),
               snapshot_shift_name = COALESCE($7, snapshot_shift_name),
               snapshot_start_time = COALESCE($8, snapshot_start_time),
               snapshot_end_time = COALESCE($9, snapshot_end_time),
               snapshot_is_overnight = COALESCE($10, snapshot_is_overnight),
               snapshot_duration_minutes = COALESCE($11, snapshot_duration_minutes),
               snapshot_break_minutes = COALESCE($12, snapshot_break_minutes),
               snapshot_color = COALESCE($13, snapshot_color),
               start_at_utc = COALESCE($14::timestamptz, start_at_utc),
               end_at_utc = COALESCE($15::timestamptz, end_at_utc),
               version = version + 1,
               updated_by = $16,
               updated_at = NOW()
           WHERE id = $17`,
          [
            op.departmentId,
            input.action === "assign_shift" ? input.shiftId ?? null : null,
            input.action,
            entryType,
            input.remarks?.trim() || null,
            op.snapshot.shiftCode,
            op.snapshot.shiftName,
            op.snapshot.startTime,
            op.snapshot.endTime,
            op.snapshot.isOvernight,
            op.snapshot.durationMinutes,
            op.snapshot.breakMinutes,
            op.snapshot.color,
            op.snapshot.startAtIso,
            op.snapshot.endAtIso,
            actorUsername ?? null,
            op.existingId,
          ],
        );
      } else {
        await client.query(
          `INSERT INTO resource_duty_assignments (
             staff_id, department_id, shift_id, duty_date, entry_type, roster_status,
             remarks, snapshot_shift_code, snapshot_shift_name, snapshot_start_time,
             snapshot_end_time, snapshot_is_overnight, snapshot_duration_minutes,
             snapshot_break_minutes, snapshot_color, start_at_utc, end_at_utc,
             created_by, updated_by
           )
           VALUES ($1, $2, $3, $4::date, $5, 'Draft', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::timestamptz, $16::timestamptz, $17, $17)`,
          [
            op.staffId,
            op.departmentId,
            entryType === "SHIFT" ? input.shiftId ?? null : null,
            op.dutyDate,
            entryType,
            input.remarks?.trim() || null,
            op.snapshot.shiftCode,
            op.snapshot.shiftName,
            op.snapshot.startTime,
            op.snapshot.endTime,
            op.snapshot.isOvernight,
            op.snapshot.durationMinutes,
            op.snapshot.breakMinutes,
            op.snapshot.color,
            op.snapshot.startAtIso,
            op.snapshot.endAtIso,
            actorUsername ?? null,
          ],
        );
      }
      appliedCount += 1;
    }

    await recordResourceAudit(client, {
      entityType: "duty_assignment",
      entityId: "bulk",
      action: `bulk_${input.action}`,
      newData: {
        appliedCount,
        skippedConflicts: conflicts.length,
        dates: input.dates,
        staffIds: input.staffIds,
      },
      changedBy: actorUsername,
    });

    publishTenantEvent(hname, ["resources", "appointments"]);
    return {
      previewOnly: false,
      appliedCount,
      conflictCount: conflicts.length,
      conflicts,
      existingModifications,
    };
  });
}

export async function copyPreviousWeekRoster(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
) {
  const parsed = copyPreviousWeekSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid copy week request.");
  }
  const input = parsed.data;
  const sourceEnd = addDaysToIsoDate(input.sourceWeekStart, 6);
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  return withTransaction(pool, async (client) => {
    const [policy, depts, srcRes] = await Promise.all([
      fetchPolicySettings(client),
      fetchNormalizedDepartments(client),
      client.query<Record<string, unknown>>(
        `SELECT a.*, s.category_id, s.staff_name
         FROM resource_duty_assignments a
         JOIN staff_master s ON s.id = a.staff_id
         WHERE a.duty_date >= $1::date AND a.duty_date <= $2::date
           AND a.roster_status <> 'Cancelled'
           AND ($3::bigint IS NULL OR a.department_id = $3::bigint)
           AND ($4::bigint IS NULL OR s.category_id = $4::bigint)
         ORDER BY a.duty_date ASC, a.id ASC`,
        [
          input.sourceWeekStart,
          sourceEnd,
          input.departmentId ?? null,
          input.categoryId ?? null,
        ],
      ),
    ]);
    const deptsMap = new Map<number, DepartmentOptionDto>(depts.map((d) => [d.id, d]));

    const srcDays = getWeekCalendarDays(input.sourceWeekStart);
    const tgtDays = getWeekCalendarDays(input.targetWeekStart);
    const dayOffset = new Map<string, string>();
    for (let i = 0; i < 7; i += 1) {
      if (srcDays[i] && tgtDays[i]) dayOffset.set(srcDays[i], tgtDays[i]);
    }

    const validOps: Array<{
      staffId: number;
      staffName: string;
      dutyDate: string;
      entryType: "SHIFT" | "WEEKLY_OFF";
      departmentId: number | null;
      shiftId: number | null;
      wardName: string | null;
      remarks: string | null;
      snapshot: Awaited<ReturnType<typeof validateCandidateAssignmentTx>>["snapshot"];
    }> = [];
    const conflicts: RosterConflictItem[] = [];

    for (const src of srcRes.rows) {
      const srcDate = String(src.duty_date ?? "").slice(0, 10);
      const targetDate = dayOffset.get(srcDate);
      if (!targetDate) continue;

      const staffId = Number(src.staff_id);
      const entryType: "SHIFT" | "WEEKLY_OFF" =
        src.entry_type === "WEEKLY_OFF" ? "WEEKLY_OFF" : "SHIFT";

      const existingTarget = await client.query<{ id: number }>(
        `SELECT id FROM resource_duty_assignments
         WHERE staff_id = $1 AND duty_date = $2::date AND roster_status <> 'Cancelled'
         LIMIT 1`,
        [staffId, targetDate],
      );
      if ((existingTarget.rowCount ?? 0) > 0) {
        conflicts.push({
          staffId,
          staffName: String(src.staff_name ?? ""),
          dutyDate: targetDate,
          reason: `Target date ${targetDate} already has an assignment.`,
          kind: "existing_assignment",
        });
        continue;
      }

      const check = await validateCandidateAssignmentTx(client, {
        staffId,
        dutyDate: targetDate,
        entryType,
        departmentId: src.department_id ? Number(src.department_id) : null,
        shiftId: src.shift_id ? Number(src.shift_id) : null,
        timezone: tz.timezone,
        policy,
        deptsMap,
      });

      if (check.conflict) {
        conflicts.push(check.conflict);
        continue;
      }

      validOps.push({
        staffId,
        staffName: check.staffName,
        dutyDate: targetDate,
        entryType,
        departmentId: src.department_id ? Number(src.department_id) : null,
        shiftId: src.shift_id ? Number(src.shift_id) : null,
        wardName: src.ward_name ? String(src.ward_name) : null,
        remarks: src.remarks ? String(src.remarks) : null,
        snapshot: check.snapshot,
      });
    }

    if (input.previewOnly) {
      return {
        previewOnly: true,
        sourceCount: srcRes.rowCount ?? 0,
        validCount: validOps.length,
        conflictCount: conflicts.length,
        conflicts,
      };
    }

    if (conflicts.length > 0 && !input.skipConflicts) {
      throw new ConflictError(conflicts[0].reason);
    }

    let copiedCount = 0;
    for (const op of validOps) {
      await client.query(
        `INSERT INTO resource_duty_assignments (
           staff_id, department_id, shift_id, duty_date, entry_type, roster_status,
           ward_name, remarks, snapshot_shift_code, snapshot_shift_name,
           snapshot_start_time, snapshot_end_time, snapshot_is_overnight,
           snapshot_duration_minutes, snapshot_break_minutes, snapshot_color,
           start_at_utc, end_at_utc, created_by, updated_by
         )
         VALUES ($1, $2, $3, $4::date, $5, 'Draft', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::timestamptz, $17::timestamptz, $18, $18)`,
        [
          op.staffId,
          op.entryType === "SHIFT" ? op.departmentId : null,
          op.entryType === "SHIFT" ? op.shiftId : null,
          op.dutyDate,
          op.entryType,
          op.wardName,
          op.remarks,
          op.snapshot.shiftCode,
          op.snapshot.shiftName,
          op.snapshot.startTime,
          op.snapshot.endTime,
          op.snapshot.isOvernight,
          op.snapshot.durationMinutes,
          op.snapshot.breakMinutes,
          op.snapshot.color,
          op.snapshot.startAtIso,
          op.snapshot.endAtIso,
          actorUsername ?? null,
        ],
      );
      copiedCount += 1;
    }

    await recordResourceAudit(client, {
      entityType: "roster_period",
      entityId: `${input.targetWeekStart}`,
      action: "copy_previous_week",
      newData: {
        sourceWeekStart: input.sourceWeekStart,
        targetWeekStart: input.targetWeekStart,
        copiedCount,
        skippedConflicts: conflicts.length,
      },
      changedBy: actorUsername,
    });

    publishTenantEvent(hname, ["resources", "appointments"]);
    return {
      previewOnly: false,
      sourceCount: srcRes.rowCount ?? 0,
      copiedCount,
      conflictCount: conflicts.length,
      conflicts,
    };
  });
}

export async function validateAndPublishRoster(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
) {
  const parsed = publishRosterSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid publish request.");
  }
  const input = parsed.data;
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  return withTransaction(pool, async (client) => {
    const [policy, depts, assignRes, leaveRes, reqRes] = await Promise.all([
      fetchPolicySettings(client),
      fetchNormalizedDepartments(client),
      client.query<Record<string, unknown>>(
        `SELECT a.*, s.staff_name, s.category_id, s.is_active AS staff_active,
                s.primary_department_id, s.eligible_department_ids
         FROM resource_duty_assignments a
         JOIN staff_master s ON s.id = a.staff_id
         WHERE a.duty_date >= $1::date AND a.duty_date <= $2::date
           AND a.roster_status <> 'Cancelled'
         FOR UPDATE`,
        [input.startDate, input.endDate],
      ),
      client.query<Record<string, unknown>>(
        `SELECT * FROM resource_leave_entries
         WHERE status = 'Active' AND to_date >= $1::date AND from_date <= $2::date`,
        [input.startDate, input.endDate],
      ),
      client.query<Record<string, unknown>>(
        `SELECT r.*, sh.shift_code, sh.shift_name, c.name AS category_name
         FROM department_staffing_requirements r
         JOIN resource_shift_master sh ON sh.id = r.shift_id
         JOIN staff_category_master c ON c.id = r.category_id
         WHERE r.is_active = TRUE
           AND r.effective_from <= $2::date
           AND (r.effective_to IS NULL OR r.effective_to >= $1::date)`,
        [input.startDate, input.endDate],
      ),
    ]);

    const deptById = new Map<number, DepartmentOptionDto>(depts.map((d) => [d.id, d]));
    const blockingConflicts: RosterConflictItem[] = [];
    const shortageWarnings: Array<{
      dutyDate: string;
      departmentName: string;
      categoryName: string;
      shiftName: string;
      required: number;
      allocated: number;
      shortage: number;
    }> = [];

    // 1. Validate every assignment in the period
    const rowsByStaff = new Map<number, Record<string, unknown>[]>();
    for (const r of assignRes.rows) {
      const sid = Number(r.staff_id);
      const list = rowsByStaff.get(sid) ?? [];
      list.push(r);
      rowsByStaff.set(sid, list);
    }

    for (const r of assignRes.rows) {
      const staffId = Number(r.staff_id);
      const staffName = String(r.staff_name ?? "");
      const dutyDate = String(r.duty_date ?? "").slice(0, 10);

      if (!r.staff_active) {
        blockingConflicts.push({
          staffId,
          staffName,
          dutyDate,
          reason: `${staffName} is inactive.`,
          kind: "inactive_staff",
        });
      }

      if (r.conflict_flag) {
        blockingConflicts.push({
          staffId,
          staffName,
          dutyDate,
          reason: String(r.conflict_reason || `${staffName} has an unresolved conflict on ${dutyDate}.`),
          kind: "leave",
        });
      }

      if (r.entry_type === "SHIFT" && r.start_at_utc && r.end_at_utc) {
        const sMs = new Date(String(r.start_at_utc)).getTime();
        const eMs = new Date(String(r.end_at_utc)).getTime();

        for (const lv of leaveRes.rows) {
          if (Number(lv.staff_id) !== staffId) continue;
          const lvWin = computeLeaveUtcWindow(
            String(lv.from_date).slice(0, 10),
            String(lv.to_date).slice(0, 10),
            Boolean(lv.is_partial),
            lv.start_time ? String(lv.start_time) : null,
            lv.end_time ? String(lv.end_time) : null,
            tz.timezone,
          );
          if (intervalsOverlap(sMs, eMs, lvWin.startMs, lvWin.endMs)) {
            blockingConflicts.push({
              staffId,
              staffName,
              dutyDate,
              reason: `${staffName} has active ${String(lv.leave_type_name)} overlapping ${dutyDate}.`,
              kind: "leave",
            });
          }
        }

        const peers = rowsByStaff.get(staffId) ?? [];
        for (const peer of peers) {
          if (Number(peer.id) <= Number(r.id)) continue;
          if (peer.entry_type === "WEEKLY_OFF" && String(peer.duty_date).slice(0, 10) === dutyDate) {
            blockingConflicts.push({
              staffId,
              staffName,
              dutyDate,
              reason: `${staffName} has both a shift and Weekly Off on ${dutyDate}.`,
              kind: "weekly_off",
            });
          } else if (peer.entry_type === "SHIFT" && peer.start_at_utc && peer.end_at_utc) {
            const pSMs = new Date(String(peer.start_at_utc)).getTime();
            const pEMs = new Date(String(peer.end_at_utc)).getTime();
            if (intervalsOverlap(sMs, eMs, pSMs, pEMs)) {
              blockingConflicts.push({
                staffId,
                staffName,
                dutyDate,
                reason: `${staffName} has overlapping shifts on ${dutyDate}.`,
                kind: "overlap",
              });
            }
          }
        }
      }
    }

    // 2. Evaluate staffing shortages per date/department/category/shift
    let cursor = input.startDate;
    let guard = 0;
    while (cursor <= input.endDate && guard < 40) {
      guard += 1;
      for (const req of reqRes.rows) {
        const effOk = isRequirementEffectiveOnDate(
          {
            effectiveFrom: String(req.effective_from).slice(0, 10),
            effectiveTo: req.effective_to ? String(req.effective_to).slice(0, 10) : null,
            dayOfWeek: String(req.day_of_week ?? "ALL"),
            isActive: Boolean(req.is_active),
          },
          cursor,
        );
        if (!effOk) continue;

        const deptId = Number(req.department_id);
        const catId = Number(req.category_id);
        const shiftId = Number(req.shift_id);
        const requiredCount = Number(req.required_count ?? 0);
        if (requiredCount <= 0) continue;

        const validAllocated = assignRes.rows.filter(
          (a) =>
            String(a.duty_date).slice(0, 10) === cursor &&
            a.entry_type === "SHIFT" &&
            !a.conflict_flag &&
            Number(a.department_id) === deptId &&
            Number(a.category_id) === catId &&
            Number(a.shift_id) === shiftId,
        ).length;

        if (validAllocated < requiredCount) {
          shortageWarnings.push({
            dutyDate: cursor,
            departmentName: deptById.get(deptId)?.name ?? `Dept #${deptId}`,
            categoryName: String(req.category_name ?? ""),
            shiftName: String(req.shift_name ?? ""),
            required: requiredCount,
            allocated: validAllocated,
            shortage: requiredCount - validAllocated,
          });
        }
      }
      cursor = addDaysToIsoDate(cursor, 1);
    }

    if (input.previewOnly) {
      return {
        previewOnly: true,
        canPublish:
          blockingConflicts.length === 0 &&
          (shortageWarnings.length === 0 || policy.allowPublishWithShortage),
        requiresAck: shortageWarnings.length > 0,
        blockingConflicts,
        shortageWarnings,
        draftCount: assignRes.rows.filter((a) => a.roster_status === "Draft").length,
        totalAssignments: assignRes.rowCount ?? 0,
      };
    }

    if (blockingConflicts.length > 0) {
      throw new ConflictError(
        `Cannot publish roster due to ${blockingConflicts.length} blocking conflict(s): ${blockingConflicts[0].reason}`,
      );
    }

    if (shortageWarnings.length > 0) {
      if (!policy.allowPublishWithShortage) {
        throw new ConflictError(
          `Hospital policy blocks publishing while ${shortageWarnings.length} staffing shortage(s) exist.`,
        );
      }
      if (!input.shortageAckReason?.trim()) {
        throw new ValidationError(
          "Please provide an acknowledgment reason to publish with active staffing shortages.",
        );
      }
    }

    await client.query(
      `UPDATE resource_duty_assignments
       SET roster_status = 'Published', version = version + 1, updated_by = $1, updated_at = NOW()
       WHERE duty_date >= $2::date AND duty_date <= $3::date AND roster_status = 'Draft'`,
      [actorUsername ?? null, input.startDate, input.endDate],
    );

    await client.query(
      `INSERT INTO resource_roster_periods (
         period_type, start_date, end_date, status, version, shortage_ack_reason,
         published_by, published_at, updated_by, updated_at
       )
       VALUES ($1, $2::date, $3::date, 'Published', 1, $4, $5, NOW(), $5, NOW())
       ON CONFLICT (period_type, start_date, end_date) DO UPDATE SET
         status = 'Published',
         version = resource_roster_periods.version + 1,
         shortage_ack_reason = COALESCE(EXCLUDED.shortage_ack_reason, resource_roster_periods.shortage_ack_reason),
         published_by = EXCLUDED.published_by,
         published_at = NOW(),
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [
        input.periodType,
        input.startDate,
        input.endDate,
        input.shortageAckReason?.trim() || null,
        actorUsername ?? null,
      ],
    );

    await recordResourceAudit(client, {
      entityType: "roster_period",
      entityId: `${input.periodType}:${input.startDate}:${input.endDate}`,
      action: "publish",
      newData: {
        totalAssignments: assignRes.rowCount ?? 0,
        shortageCount: shortageWarnings.length,
      },
      reason: input.shortageAckReason?.trim() || "Published roster",
      changedBy: actorUsername,
    });

    publishTenantEvent(hname, ["resources", "appointments"]);
    return {
      previewOnly: false,
      canPublish: true,
      publishedCount: assignRes.rowCount ?? 0,
      shortageWarnings,
      blockingConflicts: [],
    };
  });
}

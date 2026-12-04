import pool, { getTenantDB } from "@/lib/db";
import { tableExists } from "@/lib/db/helpers";
import { ensureMainSchema, ensureTenantSchema } from "@/lib/db/schema";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import {
  addDaysToIsoDate,
  evaluateCoverageBucket,
  formatMinutesAsHoursLabel,
  getMonthCalendarDays,
  getWeekCalendarDays,
  intervalsOverlap,
  isRequirementEffectiveOnDate,
  type CoverageHealth,
} from "@/lib/services/resource-calculations";
import {
  syncDoctorsToStaffResources,
  type DutyAssignmentDto,
  type ShiftDto,
  type StaffCategoryDto,
} from "@/lib/services/resource/shared";
import {
  listShifts,
  listStaffingRequirements,
  listStaffMasterData,
} from "@/lib/services/resource/masters.service";
import { listLeaveEntries } from "@/lib/services/resource/leave.service";

export type ResourceAlertDto = {
  id: string;
  severity: "critical" | "warning" | "info";
  category: string;
  title: string;
  message: string;
  departmentId?: number | null;
  shiftId?: number | null;
  staffId?: number | null;
  dutyDate?: string;
  targetRoute: "duty-roster" | "leave-management";
};

export type DepartmentCategoryBreakdown = {
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  total: number;
  available: number;
  allocated: number;
  required: number;
  shortage: number;
};

export type DepartmentResourceRowDto = {
  departmentId: number;
  departmentCode: string;
  departmentName: string;
  categories: DepartmentCategoryBreakdown[];
  totalEligibleStaff: number;
  totalAvailableStaff: number;
  totalAllocatedStaff: number;
  requiredStaff: number;
  shortage: number;
  excess: number;
  coveragePercent: number | null;
  coverageStatus: CoverageHealth;
};

export type ShiftCoverageRowDto = {
  shiftId: number;
  shiftCode: string;
  shiftName: string;
  timings: string;
  isOvernight: boolean;
  color: string;
  requiredStaff: number;
  availableStaff: number;
  allocatedStaff: number;
  unallocatedEligibleStaff: number;
  shortage: number;
  excess: number;
  coveragePercent: number | null;
  coverageStatus: CoverageHealth;
};

export type DashboardStaffBreakdownItem = {
  staffId: number;
  staffCode: string;
  staffName: string;
  categoryId: number;
  categoryName: string;
  primaryDepartmentName: string;
  eligibleDepartmentIds: number[];
  statusTag: "Available" | "Allocated" | "On Leave" | "Weekly Off" | "Conflict";
  assignedShiftLabel: string | null;
  assignedDepartmentId: number | null;
  assignedDepartmentName: string | null;
  leaveLabel: string | null;
};

export type ResourceDashboardDto = {
  date: string;
  today: string;
  dateMode: "today" | "historical" | "future";
  timezone: string;
  lastUpdated: string;
  hasConfiguration: {
    hasDepartments: boolean;
    hasStaff: boolean;
    hasShifts: boolean;
    hasRequirements: boolean;
  };
  summary: {
    totalActiveStaff: number;
    availableStaff: number;
    allocatedStaff: number;
    unallocatedStaff: number;
    staffOnLeave: number;
    staffOnWeeklyOff: number;
    staffingShortage: number;
  };
  categories: StaffCategoryDto[];
  departments: Array<{ id: number; name: string }>;
  shifts: ShiftDto[];
  departmentRows: DepartmentResourceRowDto[];
  shiftCoverage: ShiftCoverageRowDto[];
  alerts: ResourceAlertDto[];
  staffBreakdown: DashboardStaffBreakdownItem[];
};

export async function getResourceDashboardData(
  hname: string,
  filters: {
    date?: string | null;
    departmentId?: number | null;
    categoryId?: number | null;
    shiftId?: number | null;
  } = {},
): Promise<ResourceDashboardDto> {
  const tenantPool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(tenantPool, hname);
  await syncDoctorsToStaffResources(tenantPool);

  const today = getTodayInTimezone(tz.timezone);
  const targetDate =
    filters.date && /^\d{4}-\d{2}-\d{2}$/.test(filters.date.trim())
      ? filters.date.trim()
      : today;
  const dateMode: "today" | "historical" | "future" =
    targetDate === today ? "today" : targetDate < today ? "historical" : "future";

  const [boot, shifts, requirements, assignRes, leaveEntries] = await Promise.all([
    listStaffMasterData(hname, { syncDoctors: false }),
    listShifts(hname),
    listStaffingRequirements(hname),
    tenantPool.query<Record<string, unknown>>(
      `SELECT a.*, s.category_id, s.staff_name, s.staff_code
       FROM resource_duty_assignments a
       JOIN staff_master s ON s.id = a.staff_id
       WHERE a.duty_date = $1::date AND a.roster_status <> 'Cancelled'`,
      [targetDate],
    ),
    listLeaveEntries(hname, { fromDate: targetDate, toDate: targetDate }),
  ]);

  const activeCategories = boot.categories.filter((c) => c.isActive);
  const activeDepts = boot.departments.filter((d) => d.isActive);
  const activeShifts = shifts.filter((s) => s.isActive);

  // Filter active staff according to top filters without double-counting multi-dept staff
  const activeStaff = boot.staff.filter((s) => {
    if (!s.isActive) return false;
    if (filters.departmentId && !s.eligibleDepartmentIds.includes(filters.departmentId)) {
      return false;
    }
    if (filters.categoryId && s.categoryId !== filters.categoryId) {
      return false;
    }
    return true;
  });
  const activeStaffIds = new Set(activeStaff.map((s) => s.id));

  const leavesToday = leaveEntries.filter(
    (l) => l.status === "Active" && activeStaffIds.has(l.staffId),
  );
  const fullDayLeaveStaffIds = new Set(
    leavesToday.filter((l) => !l.isPartial).map((l) => l.staffId),
  );
  const anyLeaveByStaff = new Map<number, string>();
  for (const l of leavesToday) {
    anyLeaveByStaff.set(l.staffId, l.leaveTypeName);
  }

  // Operational assignments = Published ONLY (drafts are never treated as operational coverage)
  const allAssignmentsToday = assignRes.rows.filter((a) =>
    activeStaffIds.has(Number(a.staff_id)),
  );
  const publishedAssignments = allAssignmentsToday.filter(
    (a) => a.roster_status === "Published",
  );
  const publishedValidShifts = publishedAssignments.filter(
    (a) =>
      a.entry_type === "SHIFT" &&
      !a.conflict_flag &&
      (!filters.shiftId || Number(a.shift_id) === filters.shiftId) &&
      (!filters.departmentId || Number(a.department_id) === filters.departmentId),
  );
  const weeklyOffStaffIds = new Set(
    publishedAssignments
      .filter((a) => a.entry_type === "WEEKLY_OFF")
      .map((a) => Number(a.staff_id)),
  );
  const allocatedStaffIds = new Set(
    publishedValidShifts.map((a) => Number(a.staff_id)),
  );

  // Unique available staff: active, not on full-day leave, not on weekly off
  const availableStaffList = activeStaff.filter(
    (s) => !fullDayLeaveStaffIds.has(s.id) && !weeklyOffStaffIds.has(s.id),
  );
  const availableStaffIds = new Set(availableStaffList.map((s) => s.id));
  const unallocatedStaffList = availableStaffList.filter(
    (s) => !allocatedStaffIds.has(s.id),
  );

  // Effective requirements on targetDate
  const effectiveReqs = requirements.filter(
    (r) =>
      isRequirementEffectiveOnDate(r, targetDate) &&
      (!filters.departmentId || r.departmentId === filters.departmentId) &&
      (!filters.categoryId || r.categoryId === filters.categoryId) &&
      (!filters.shiftId || r.shiftId === filters.shiftId),
  );

  // Compute independent per-(dept, category, shift) buckets so excess never hides shortage
  let totalShortage = 0;
  const deptShortageMap = new Map<number, number>();
  const deptRequiredMap = new Map<number, number>();
  const deptCatReqMap = new Map<string, number>();
  const deptCatShortageMap = new Map<string, number>();
  const shiftReqMap = new Map<number, number>();
  const shiftShortageMap = new Map<number, number>();
  const shiftAllocatedCountMap = new Map<number, number>();

  for (const a of publishedValidShifts) {
    if (a.shift_id) {
      const shId = Number(a.shift_id);
      shiftAllocatedCountMap.set(shId, (shiftAllocatedCountMap.get(shId) ?? 0) + 1);
    }
  }

  for (const req of effectiveReqs) {
    if (req.requiredCount <= 0) continue;
    const allocatedCount = publishedValidShifts.filter(
      (a) =>
        Number(a.department_id) === req.departmentId &&
        Number(a.category_id) === req.categoryId &&
        Number(a.shift_id) === req.shiftId,
    ).length;

    const bucket = evaluateCoverageBucket(req.requiredCount, allocatedCount);
    totalShortage += bucket.shortage;

    deptRequiredMap.set(
      req.departmentId,
      (deptRequiredMap.get(req.departmentId) ?? 0) + req.requiredCount,
    );
    deptShortageMap.set(
      req.departmentId,
      (deptShortageMap.get(req.departmentId) ?? 0) + bucket.shortage,
    );
    const dcKey = `${req.departmentId}:${req.categoryId}`;
    deptCatReqMap.set(dcKey, (deptCatReqMap.get(dcKey) ?? 0) + req.requiredCount);
    deptCatShortageMap.set(dcKey, (deptCatShortageMap.get(dcKey) ?? 0) + bucket.shortage);

    shiftReqMap.set(req.shiftId, (shiftReqMap.get(req.shiftId) ?? 0) + req.requiredCount);
    shiftShortageMap.set(
      req.shiftId,
      (shiftShortageMap.get(req.shiftId) ?? 0) + bucket.shortage,
    );
  }

  // Department-wise Resource Table rows
  const filteredDepts = filters.departmentId
    ? activeDepts.filter((d) => d.id === filters.departmentId)
    : activeDepts;
  const filteredCats = filters.categoryId
    ? activeCategories.filter((c) => c.id === filters.categoryId)
    : activeCategories;

  const departmentRows: DepartmentResourceRowDto[] = filteredDepts.map((dept) => {
    const deptEligibleStaff = activeStaff.filter((s) =>
      s.eligibleDepartmentIds.includes(dept.id),
    );
    const deptPublishedShifts = publishedValidShifts.filter(
      (a) => Number(a.department_id) === dept.id,
    );

    const catBreakdown: DepartmentCategoryBreakdown[] = filteredCats.map((cat) => {
      const catEligible = deptEligibleStaff.filter((s) => s.categoryId === cat.id);
      const catAvail = catEligible.filter((s) => availableStaffIds.has(s.id));
      const catAllocIds = new Set(
        deptPublishedShifts
          .filter((a) => Number(a.category_id) === cat.id)
          .map((a) => Number(a.staff_id)),
      );
      const dcKey = `${dept.id}:${cat.id}`;
      return {
        categoryId: cat.id,
        categoryCode: cat.code,
        categoryName: cat.name,
        total: catEligible.length,
        available: catAvail.length,
        allocated: catAllocIds.size,
        required: deptCatReqMap.get(dcKey) ?? 0,
        shortage: deptCatShortageMap.get(dcKey) ?? 0,
      };
    });

    const deptAvailUnique = deptEligibleStaff.filter((s) =>
      availableStaffIds.has(s.id),
    ).length;
    const deptAllocPositions = deptPublishedShifts.length;
    const requiredStaff = deptRequiredMap.get(dept.id) ?? 0;
    const shortage = deptShortageMap.get(dept.id) ?? 0;

    // Effective satisfied positions for coverage = required - independent shortages
    const satisfiedPositions = Math.max(0, requiredStaff - shortage);
    const cov = evaluateCoverageBucket(requiredStaff, satisfiedPositions);

    return {
      departmentId: dept.id,
      departmentCode: dept.code,
      departmentName: dept.name,
      categories: catBreakdown,
      totalEligibleStaff: deptEligibleStaff.length,
      totalAvailableStaff: deptAvailUnique,
      totalAllocatedStaff: deptAllocPositions,
      requiredStaff,
      shortage,
      excess: Math.max(0, deptAllocPositions - requiredStaff),
      coveragePercent: cov.coveragePercent,
      coverageStatus: cov.status,
    };
  });

  // Shift-wise Coverage rows
  const filteredShifts = filters.shiftId
    ? activeShifts.filter((s) => s.id === filters.shiftId)
    : activeShifts;

  const shiftCoverage: ShiftCoverageRowDto[] = filteredShifts.map((sh) => {
    const req = shiftReqMap.get(sh.id) ?? 0;
    const shortage = shiftShortageMap.get(sh.id) ?? 0;
    const allocPositions = shiftAllocatedCountMap.get(sh.id) ?? 0;

    // Available eligible staff who are NOT already assigned to another overlapping shift during this shift's UTC window
    const allocOnThisShiftStaffIds = new Set(
      publishedValidShifts
        .filter((a) => Number(a.shift_id) === sh.id)
        .map((a) => Number(a.staff_id)),
    );
    const freeEligibleCount = unallocatedStaffList.filter(
      (s) => !allocOnThisShiftStaffIds.has(s.id),
    ).length;

    const satisfied = Math.max(0, req - shortage);
    const cov = evaluateCoverageBucket(req, satisfied);

    return {
      shiftId: sh.id,
      shiftCode: sh.shiftCode,
      shiftName: sh.shiftName,
      timings: `${sh.startTime} – ${sh.endTime}${sh.isOvernight ? " (+1d)" : ""}`,
      isOvernight: sh.isOvernight,
      color: sh.color,
      requiredStaff: req,
      availableStaff: availableStaffList.length,
      allocatedStaff: allocPositions,
      unallocatedEligibleStaff: freeEligibleCount,
      shortage,
      excess: Math.max(0, allocPositions - req),
      coveragePercent: cov.coveragePercent,
      coverageStatus: cov.status,
    };
  });

  // Operational Alerts
  const alerts: ResourceAlertDto[] = [];
  for (const dr of departmentRows) {
    if (dr.shortage > 0) {
      alerts.push({
        id: `dept-short-${dr.departmentId}`,
        severity: dr.totalAllocatedStaff === 0 ? "critical" : "warning",
        category: "Department Staffing Shortage",
        title: `${dr.departmentName}: Short by ${dr.shortage} staff`,
        message: `Allocated ${dr.totalAllocatedStaff} vs Required ${dr.requiredStaff} (${dr.coveragePercent ?? 0}% coverage).`,
        departmentId: dr.departmentId,
        dutyDate: targetDate,
        targetRoute: "duty-roster",
      });
    }
    for (const cat of dr.categories) {
      if (cat.required > 0 && cat.allocated === 0) {
        alerts.push({
          id: `missing-cat-${dr.departmentId}-${cat.categoryId}`,
          severity: "critical",
          category: "Missing Staff Category",
          title: `${dr.departmentName}: 0 ${cat.categoryName} allocated`,
          message: `${cat.required} ${cat.categoryName} required today, none scheduled.`,
          departmentId: dr.departmentId,
          dutyDate: targetDate,
          targetRoute: "duty-roster",
        });
      }
    }
  }

  for (const sc of shiftCoverage) {
    if (sc.requiredStaff > 0 && sc.allocatedStaff === 0) {
      alerts.push({
        id: `unalloc-shift-${sc.shiftId}`,
        severity: "critical",
        category: sc.isOvernight ? "Night Shift Unallocated" : "Unallocated Shift",
        title: `${sc.shiftName} Shift (${sc.shiftCode}): Unallocated`,
        message: `${sc.requiredStaff} staff required for ${sc.timings}, currently 0 allocated.`,
        shiftId: sc.shiftId,
        dutyDate: targetDate,
        targetRoute: "duty-roster",
      });
    } else if (sc.isOvernight && sc.shortage > 0) {
      alerts.push({
        id: `night-short-${sc.shiftId}`,
        severity: "warning",
        category: "Night Shift Shortage",
        title: `Overnight ${sc.shiftName} short by ${sc.shortage}`,
        message: `${sc.allocatedStaff}/${sc.requiredStaff} filled for ${sc.timings}.`,
        shiftId: sc.shiftId,
        dutyDate: targetDate,
        targetRoute: "duty-roster",
      });
    }
  }

  // Leave affecting published duties & conflicting duties
  for (const a of allAssignmentsToday) {
    if (a.conflict_flag) {
      alerts.push({
        id: `conflict-${a.id}`,
        severity: "critical",
        category: "Replacement Required",
        title: `${String(a.staff_name)}: Leave Conflict on ${targetDate}`,
        message: String(a.conflict_reason ?? "Assigned duty conflicts with recorded leave."),
        staffId: Number(a.staff_id),
        departmentId: a.department_id ? Number(a.department_id) : null,
        dutyDate: targetDate,
        targetRoute: "leave-management",
      });
    }
  }

  // Overlapping duty check across published/draft shifts
  for (let i = 0; i < allAssignmentsToday.length; i += 1) {
    const a = allAssignmentsToday[i];
    if (a.entry_type !== "SHIFT" || !a.start_at_utc || !a.end_at_utc) continue;
    for (let j = i + 1; j < allAssignmentsToday.length; j += 1) {
      const b = allAssignmentsToday[j];
      if (Number(a.staff_id) !== Number(b.staff_id) || b.entry_type !== "SHIFT" || !b.start_at_utc || !b.end_at_utc) {
        continue;
      }
      if (
        intervalsOverlap(
          new Date(String(a.start_at_utc)).getTime(),
          new Date(String(a.end_at_utc)).getTime(),
          new Date(String(b.start_at_utc)).getTime(),
          new Date(String(b.end_at_utc)).getTime(),
        )
      ) {
        alerts.push({
          id: `overlap-${a.id}-${b.id}`,
          severity: "critical",
          category: "Overlapping Duty",
          title: `${String(a.staff_name)} has overlapping duties`,
          message: `${String(a.snapshot_shift_name)} overlaps with ${String(b.snapshot_shift_name)}.`,
          staffId: Number(a.staff_id),
          dutyDate: targetDate,
          targetRoute: "duty-roster",
        });
      }
    }
  }

  const deptById = new Map(boot.departments.map((d) => [d.id, d.name]));
  const staffBreakdown: DashboardStaffBreakdownItem[] = activeStaff.map((s) => {
    const pubAssign = publishedValidShifts.find((a) => Number(a.staff_id) === s.id);
    const hasConflict = allAssignmentsToday.some(
      (a) => Number(a.staff_id) === s.id && Boolean(a.conflict_flag),
    );
    const onFullLeave = fullDayLeaveStaffIds.has(s.id);
    const onOff = weeklyOffStaffIds.has(s.id);

    let statusTag: DashboardStaffBreakdownItem["statusTag"] = "Available";
    if (hasConflict) statusTag = "Conflict";
    else if (onFullLeave) statusTag = "On Leave";
    else if (onOff) statusTag = "Weekly Off";
    else if (pubAssign) statusTag = "Allocated";

    return {
      staffId: s.id,
      staffCode: s.staffCode,
      staffName: s.staffName,
      categoryId: s.categoryId,
      categoryName: s.categoryName,
      primaryDepartmentName: s.primaryDepartmentName,
      eligibleDepartmentIds: s.eligibleDepartmentIds,
      statusTag,
      assignedShiftLabel: pubAssign
        ? `${String(pubAssign.snapshot_shift_code)} (${String(pubAssign.snapshot_start_time).slice(0, 5)}–${String(pubAssign.snapshot_end_time).slice(0, 5)})`
        : null,
      assignedDepartmentId: pubAssign?.department_id ? Number(pubAssign.department_id) : null,
      assignedDepartmentName: pubAssign?.department_id
        ? deptById.get(Number(pubAssign.department_id)) ?? null
        : null,
      leaveLabel: anyLeaveByStaff.get(s.id) ?? null,
    };
  });

  return {
    date: targetDate,
    today,
    dateMode,
    timezone: tz.timezone,
    lastUpdated: new Date().toISOString(),
    hasConfiguration: {
      hasDepartments: activeDepts.length > 0,
      hasStaff: boot.staff.some((s) => s.isActive),
      hasShifts: activeShifts.length > 0,
      hasRequirements: requirements.some((r) => r.isActive),
    },
    summary: {
      totalActiveStaff: activeStaff.length,
      availableStaff: availableStaffList.length,
      allocatedStaff: allocatedStaffIds.size,
      unallocatedStaff: unallocatedStaffList.length,
      staffOnLeave: leavesToday.length,
      staffOnWeeklyOff: weeklyOffStaffIds.size,
      staffingShortage: totalShortage,
    },
    categories: activeCategories,
    departments: activeDepts.map((d) => ({ id: d.id, name: d.name })),
    shifts: activeShifts,
    departmentRows,
    shiftCoverage,
    alerts: alerts.slice(0, 25),
    staffBreakdown,
  };
}

// ─── Resource Reports (Section 14 & 15) ───────────────────────────────────────

export type ResourceReportType =
  | "daily-duty"
  | "weekly-roster"
  | "monthly-roster"
  | "department-coverage"
  | "staff-availability"
  | "leave"
  | "duty-hours";

export type ResourceReportResponseDto = {
  reportType: ResourceReportType;
  fromDate: string;
  toDate: string;
  today: string;
  timezone: string;
  includesDrafts: boolean;
  generatedAt: string;
  generatedBy: string;
  hospital: {
    name: string;
    address: string;
    phone: string;
    email: string;
    logoUrl: string | null;
  };
  filters: {
    departments: Array<{ id: number; name: string }>;
    categories: StaffCategoryDto[];
    shifts: ShiftDto[];
    staffList: Array<{ id: number; name: string; code: string }>;
  };
  dates: string[];
  shiftLegend: Array<{
    code: string;
    name: string;
    timings: string;
    color: string;
    isOvernight: boolean;
  }>;
  dailyDutyRows: DutyAssignmentDto[];
  weeklyRosterRows: Array<{
    staffId: number;
    staffCode: string;
    staffName: string;
    categoryName: string;
    departmentName: string;
    cells: Record<string, { label: string; color: string | null; status: string }>;
    totalScheduledHoursLabel: string;
    totalMinutes: number;
  }>;
  monthlyRosterRows: Array<{
    staffId: number;
    staffCode: string;
    staffName: string;
    categoryName: string;
    departmentName: string;
    days: Record<string, string>;
    shiftCounts: Record<string, number>;
    totalDuties: number;
    weeklyOffCount: number;
    leaveCount: number;
    totalScheduledHours: number;
    totalScheduledHoursLabel: string;
  }>;
  coverageRows: Array<{
    departmentName: string;
    categoryName: string;
    shiftName: string;
    shiftCode: string;
    requiredPositions: number;
    allocatedPositions: number;
    shortage: number;
    excess: number;
    coveragePercent: number | null;
    status: CoverageHealth;
  }>;
  availabilitySummary: {
    totalActiveStaff: number;
    availableStaff: number;
    allocatedStaff: number;
    unallocatedStaff: number;
    staffOnLeave: number;
    staffOnWeeklyOff: number;
    staffRecords: DashboardStaffBreakdownItem[];
  };
  leaveRows: Awaited<ReturnType<typeof listLeaveEntries>>;
  dutyHoursRows: Array<{
    staffId: number;
    staffCode: string;
    staffName: string;
    categoryName: string;
    departmentName: string;
    assignedShiftCount: number;
    scheduledDutyHours: number;
    scheduledBreakHours: number;
    weeklyOffCount: number;
    leaveCount: number;
    includesDrafts: boolean;
  }>;
};

export async function getResourceReportData(
  hname: string,
  params: {
    reportType?: ResourceReportType;
    fromDate?: string | null;
    toDate?: string | null;
    departmentId?: number | null;
    categoryId?: number | null;
    staffId?: number | null;
    shiftId?: number | null;
    includeDrafts?: boolean;
    generatedBy?: string;
  } = {},
): Promise<ResourceReportResponseDto> {
  const tenantPool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureMainSchema(pool);
  await ensureTenantSchema(tenantPool, hname);
  await syncDoctorsToStaffResources(tenantPool);

  const today = getTodayInTimezone(tz.timezone);
  const reportType: ResourceReportType = params.reportType ?? "daily-duty";
  const includeDrafts = Boolean(params.includeDrafts);

  let fromDate =
    params.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(params.fromDate.trim())
      ? params.fromDate.trim()
      : today;
  let toDate =
    params.toDate && /^\d{4}-\d{2}-\d{2}$/.test(params.toDate.trim())
      ? params.toDate.trim()
      : fromDate;

  let dates: string[] = [];
  if (reportType === "weekly-roster") {
    dates = getWeekCalendarDays(fromDate);
    fromDate = dates[0] ?? fromDate;
    toDate = dates[dates.length - 1] ?? toDate;
  } else if (reportType === "monthly-roster") {
    dates = getMonthCalendarDays(fromDate.slice(0, 7));
    fromDate = dates[0] ?? fromDate;
    toDate = dates[dates.length - 1] ?? toDate;
  } else {
    if (toDate < fromDate) toDate = fromDate;
    let cur = fromDate;
    let guard = 0;
    while (cur <= toDate && guard < 62) {
      dates.push(cur);
      cur = addDaysToIsoDate(cur, 1);
      guard += 1;
    }
  }

  const [
    hospMainRes,
    hasHospitalMaster,
    boot,
    shifts,
    requirements,
    assignRes,
    leaveRows,
  ] = await Promise.all([
    pool.query<{ hospital_name: string; admin_mail: string; phone_number: string }>(
      `SELECT hospital_name, admin_mail, phone_number FROM hospitals WHERE LOWER(site_name) = LOWER($1) LIMIT 1`,
      [hname],
    ),
    tableExists(tenantPool, "hospital_master"),
    listStaffMasterData(hname, { syncDoctors: false }),
    listShifts(hname),
    listStaffingRequirements(hname),
    tenantPool.query<Record<string, unknown>>(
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
         AND ($3::boolean = TRUE OR a.roster_status = 'Published')
         AND ($4::bigint IS NULL OR a.department_id = $4::bigint)
         AND ($5::bigint IS NULL OR s.category_id = $5::bigint)
         AND ($6::bigint IS NULL OR a.staff_id = $6::bigint)
         AND ($7::bigint IS NULL OR a.shift_id = $7::bigint)
       ORDER BY a.duty_date ASC, a.department_id ASC NULLS LAST, s.staff_name ASC`,
      [
        fromDate,
        toDate,
        includeDrafts,
        params.departmentId ?? null,
        params.categoryId ?? null,
        params.staffId ?? null,
        params.shiftId ?? null,
      ],
    ),
    listLeaveEntries(hname, {
      fromDate,
      toDate,
      departmentId: params.departmentId ?? null,
      categoryId: params.categoryId ?? null,
      staffId: params.staffId ?? null,
    }),
  ]);

  const hospMasterRes = hasHospitalMaster
    ? await tenantPool.query<Record<string, unknown>>(
        `SELECT * FROM hospital_master ORDER BY id DESC LIMIT 1`,
      )
    : { rows: [] as Record<string, unknown>[] };

  const hm = hospMasterRes.rows[0] ?? {};
  const hMain = hospMainRes.rows[0];
  const hospital = {
    name: String(hm.hospital_name ?? hMain?.hospital_name ?? hname),
    address: [hm.address, hm.city, hm.state, hm.zip_code]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
      .join(", "),
    phone: String(hm.phone ?? hm.mobile ?? hMain?.phone_number ?? "").trim(),
    email: String(hm.email ?? hMain?.admin_mail ?? "").trim(),
    logoUrl: hm.logo ? String(hm.logo) : null,
  };

  const deptById = new Map(boot.departments.map((d) => [d.id, d.name]));

  const dailyDutyRows: DutyAssignmentDto[] = assignRes.rows.map((r) => {
    const deptId = r.department_id ? Number(r.department_id) : null;
    return {
      id: Number(r.id),
      staffId: Number(r.staff_id),
      staffCode: String(r.staff_code ?? ""),
      staffName: String(r.staff_name ?? ""),
      categoryId: Number(r.category_id ?? 0),
      categoryCode: String(r.category_code ?? ""),
      categoryName: String(r.category_name ?? ""),
      departmentId: deptId,
      departmentName: deptId ? deptById.get(deptId) ?? "Unassigned" : "Weekly Off",
      shiftId: r.shift_id ? Number(r.shift_id) : null,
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
      rosterStatus: (r.roster_status as "Draft" | "Published" | "Cancelled") ?? "Published",
      conflictFlag: Boolean(r.conflict_flag),
      conflictReason: r.conflict_reason ? String(r.conflict_reason) : null,
      replacedFromStaffId: r.replaced_from_staff_id ? Number(r.replaced_from_staff_id) : null,
      wardName: r.ward_name ? String(r.ward_name) : null,
      remarks: r.remarks ? String(r.remarks) : null,
      startAtUtc: r.start_at_utc ? new Date(String(r.start_at_utc)).toISOString() : null,
      endAtUtc: r.end_at_utc ? new Date(String(r.end_at_utc)).toISOString() : null,
      version: Number(r.version ?? 1),
    };
  });

  // Filtered staff list for roster/duty-hours reports
  const filteredStaff = boot.staff.filter((s) => {
    if (!s.isActive && !dailyDutyRows.some((a) => a.staffId === s.id)) return false;
    if (params.departmentId && !s.eligibleDepartmentIds.includes(params.departmentId)) {
      return false;
    }
    if (params.categoryId && s.categoryId !== params.categoryId) return false;
    if (params.staffId && s.id !== params.staffId) return false;
    return true;
  });

  const activeLeavesByStaff = new Map<number, typeof leaveRows>();
  for (const lv of leaveRows) {
    if (lv.status !== "Active") continue;
    const list = activeLeavesByStaff.get(lv.staffId) ?? [];
    list.push(lv);
    activeLeavesByStaff.set(lv.staffId, list);
  }

  // Build Weekly & Monthly matrix + Duty Hours rows
  const weeklyRosterRows: ResourceReportResponseDto["weeklyRosterRows"] = [];
  const monthlyRosterRows: ResourceReportResponseDto["monthlyRosterRows"] = [];
  const dutyHoursRows: ResourceReportResponseDto["dutyHoursRows"] = [];

  for (const st of filteredStaff) {
    const stAssigns = dailyDutyRows.filter((a) => a.staffId === st.id);
    const stLeaves = activeLeavesByStaff.get(st.id) ?? [];

    const weeklyCells: Record<string, { label: string; color: string | null; status: string }> = {};
    const monthDays: Record<string, string> = {};
    const shiftCounts: Record<string, number> = {};
    for (const sh of shifts) {
      shiftCounts[sh.shiftCode] = 0;
    }

    let totalDuties = 0;
    let totalMinutes = 0;
    let totalBreakMinutes = 0;
    let weeklyOffCount = 0;
    let leaveCount = 0;

    for (const dt of dates) {
      const dayAssigns = stAssigns.filter((a) => a.dutyDate === dt);
      const dayLeave = stLeaves.find((l) => l.fromDate <= dt && l.toDate >= dt);

      if (dayAssigns.some((a) => a.entryType === "SHIFT")) {
        const shiftItems = dayAssigns.filter((a) => a.entryType === "SHIFT");
        const codes = shiftItems.map((a) => a.shiftCode || "?").join("+");
        weeklyCells[dt] = {
          label: shiftItems
            .map((a) => `${a.shiftCode ?? ""}${a.conflictFlag ? " (!)" : ""}`)
            .join(", "),
          color: shiftItems[0]?.color ?? "#3B82F6",
          status: shiftItems[0]?.rosterStatus ?? "Published",
        };
        monthDays[dt] = codes;
        for (const a of shiftItems) {
          totalDuties += 1;
          totalMinutes += a.durationMinutes;
          totalBreakMinutes += a.breakMinutes;
          if (a.shiftCode) {
            shiftCounts[a.shiftCode] = (shiftCounts[a.shiftCode] ?? 0) + 1;
          }
        }
      } else if (dayLeave) {
        weeklyCells[dt] = { label: "L", color: "#EF4444", status: "Leave" };
        monthDays[dt] = "L";
        leaveCount += 1;
      } else if (dayAssigns.some((a) => a.entryType === "WEEKLY_OFF")) {
        weeklyCells[dt] = { label: "OFF", color: "#64748B", status: "Weekly Off" };
        monthDays[dt] = "OFF";
        weeklyOffCount += 1;
      } else {
        weeklyCells[dt] = { label: "—", color: null, status: "Unassigned" };
        monthDays[dt] = "—";
      }
    }

    weeklyRosterRows.push({
      staffId: st.id,
      staffCode: st.staffCode,
      staffName: st.staffName,
      categoryName: st.categoryName,
      departmentName: st.primaryDepartmentName,
      cells: weeklyCells,
      totalScheduledHoursLabel: formatMinutesAsHoursLabel(totalMinutes),
      totalMinutes,
    });

    monthlyRosterRows.push({
      staffId: st.id,
      staffCode: st.staffCode,
      staffName: st.staffName,
      categoryName: st.categoryName,
      departmentName: st.primaryDepartmentName,
      days: monthDays,
      shiftCounts,
      totalDuties,
      weeklyOffCount,
      leaveCount,
      totalScheduledHours: Math.round((totalMinutes / 60) * 100) / 100,
      totalScheduledHoursLabel: formatMinutesAsHoursLabel(totalMinutes),
    });

    dutyHoursRows.push({
      staffId: st.id,
      staffCode: st.staffCode,
      staffName: st.staffName,
      categoryName: st.categoryName,
      departmentName: st.primaryDepartmentName,
      assignedShiftCount: totalDuties,
      scheduledDutyHours: Math.round((totalMinutes / 60) * 100) / 100,
      scheduledBreakHours: Math.round((totalBreakMinutes / 60) * 100) / 100,
      weeklyOffCount,
      leaveCount,
      includesDrafts: stAssigns.some((a) => a.rosterStatus === "Draft"),
    });
  }

  // Build Department Staffing Coverage Report using historical effective-dated requirements
  const coverageMap = new Map<
    string,
    {
      departmentName: string;
      categoryName: string;
      shiftName: string;
      shiftCode: string;
      requiredPositions: number;
      allocatedPositions: number;
      shortage: number;
      excess: number;
    }
  >();

  for (const dt of dates) {
    for (const req of requirements) {
      if (params.departmentId && req.departmentId !== params.departmentId) continue;
      if (params.categoryId && req.categoryId !== params.categoryId) continue;
      if (params.shiftId && req.shiftId !== params.shiftId) continue;
      if (!isRequirementEffectiveOnDate(req, dt)) continue;

      const alloc = dailyDutyRows.filter(
        (a) =>
          a.dutyDate === dt &&
          a.entryType === "SHIFT" &&
          !a.conflictFlag &&
          a.departmentId === req.departmentId &&
          a.categoryId === req.categoryId &&
          a.shiftId === req.shiftId,
      ).length;

      const bucket = evaluateCoverageBucket(req.requiredCount, alloc);
      const key = `${req.departmentId}:${req.categoryId}:${req.shiftId}`;
      const existing = coverageMap.get(key) ?? {
        departmentName: req.departmentName,
        categoryName: req.categoryName,
        shiftName: req.shiftName,
        shiftCode: req.shiftCode,
        requiredPositions: 0,
        allocatedPositions: 0,
        shortage: 0,
        excess: 0,
      };
      existing.requiredPositions += bucket.required;
      existing.allocatedPositions += bucket.allocated;
      existing.shortage += bucket.shortage;
      existing.excess += bucket.excess;
      coverageMap.set(key, existing);
    }
  }

  const coverageRows: ResourceReportResponseDto["coverageRows"] = Array.from(
    coverageMap.values(),
  ).map((row) => {
    const satisfied = Math.max(0, row.requiredPositions - row.shortage);
    const cov = evaluateCoverageBucket(row.requiredPositions, satisfied);
    return {
      ...row,
      coveragePercent: cov.coveragePercent,
      status: cov.status,
    };
  });

  // Availability report snapshot (for fromDate or current period)
  const availDash = await getResourceDashboardData(hname, {
    date: fromDate,
    departmentId: params.departmentId ?? null,
    categoryId: params.categoryId ?? null,
    shiftId: params.shiftId ?? null,
  });

  return {
    reportType,
    fromDate,
    toDate,
    today,
    timezone: tz.timezone,
    includesDrafts:
      includeDrafts && dailyDutyRows.some((a) => a.rosterStatus === "Draft"),
    generatedAt: new Date().toISOString(),
    generatedBy: params.generatedBy || "Staff",
    hospital,
    filters: {
      departments: boot.departments.filter((d) => d.isActive).map((d) => ({ id: d.id, name: d.name })),
      categories: boot.categories.filter((c) => c.isActive),
      shifts,
      staffList: boot.staff.map((s) => ({ id: s.id, name: s.staffName, code: s.staffCode })),
    },
    dates,
    shiftLegend: shifts.map((s) => ({
      code: s.shiftCode,
      name: s.shiftName,
      timings: `${s.startTime}–${s.endTime}${s.isOvernight ? " (+1d)" : ""}`,
      color: s.color,
      isOvernight: s.isOvernight,
    })),
    dailyDutyRows,
    weeklyRosterRows,
    monthlyRosterRows,
    coverageRows,
    availabilitySummary: {
      totalActiveStaff: availDash.summary.totalActiveStaff,
      availableStaff: availDash.summary.availableStaff,
      allocatedStaff: availDash.summary.allocatedStaff,
      unallocatedStaff: availDash.summary.unallocatedStaff,
      staffOnLeave: availDash.summary.staffOnLeave,
      staffOnWeeklyOff: availDash.summary.staffOnWeeklyOff,
      staffRecords: availDash.staffBreakdown,
    },
    leaveRows,
    dutyHoursRows,
  };
}

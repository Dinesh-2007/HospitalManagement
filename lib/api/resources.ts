import { apiRequest, tenantApiUrl } from "@/lib/api/client";
import type {
  DepartmentOptionDto,
  DutyRosterResponseDto,
  LeaveEntryDto,
  LeaveTypeDto,
  PolicySettingsDto,
  ResourceDashboardDto,
  ResourceReportResponseDto,
  ResourceReportType,
  RosterConflictItem,
  ShiftDto,
  ShiftImpactSummaryDto,
  StaffCategoryDto,
  StaffDeactivationImpactDto,
  StaffingRequirementDto,
  StaffMasterBootstrapDto,
  StaffResourceDto,
} from "@/lib/services/resource-management.service";

export type {
  CoverageBucketResult,
  CoverageHealth,
} from "@/lib/services/resource-calculations";

export type {
  DashboardStaffBreakdownItem,
  DepartmentCategoryBreakdown,
  DepartmentOptionDto,
  DepartmentResourceRowDto,
  DutyAssignmentDto,
  DutyRosterResponseDto,
  LeaveEntryDto,
  LeaveTypeDto,
  PolicySettingsDto,
  ResourceAlertDto,
  ResourceDashboardDto,
  ResourceReportResponseDto,
  ResourceReportType,
  RosterConflictItem,
  RosterPeriodDto,
  ShiftCoverageRowDto,
  ShiftDto,
  ShiftImpactSummaryDto,
  StaffCategoryDto,
  StaffDeactivationImpactDto,
  StaffingRequirementDto,
  StaffMasterBootstrapDto,
  StaffResourceDto,
} from "@/lib/services/resource-management.service";

export type RosterBulkResult = {
  previewOnly: boolean;
  validCount?: number;
  appliedCount?: number;
  conflictCount: number;
  conflicts: RosterConflictItem[];
  existingModifications: Array<{
    staffId: number;
    staffName: string;
    dutyDate: string;
    currentShift: string;
    rosterStatus: string;
  }>;
};

export type RosterCopyWeekResult = {
  previewOnly: boolean;
  sourceCount: number;
  validCount?: number;
  copiedCount?: number;
  conflictCount: number;
  conflicts: RosterConflictItem[];
};

export type RosterPublishResult = {
  previewOnly: boolean;
  canPublish: boolean;
  requiresAck?: boolean;
  publishedCount?: number;
  draftCount?: number;
  totalAssignments?: number;
  blockingConflicts: RosterConflictItem[];
  shortageWarnings: Array<{
    dutyDate: string;
    departmentName: string;
    categoryName: string;
    shiftName: string;
    required: number;
    allocated: number;
    shortage: number;
  }>;
};

export async function fetchStaffMasterApi(
  hname: string,
  sync = false,
): Promise<StaffMasterBootstrapDto> {
  return apiRequest<StaffMasterBootstrapDto>(
    tenantApiUrl(hname, `/resources/staff${sync ? "?sync=true" : ""}`),
    { cache: "no-store" },
  );
}

export async function fetchStaffByIdApi(
  hname: string,
  id: number,
): Promise<{
  staff: StaffResourceDto;
  categories: StaffCategoryDto[];
  departments: DepartmentOptionDto[];
  users: Array<{ id: number; username: string; role: string }>;
  policy: PolicySettingsDto;
  impact: StaffDeactivationImpactDto;
}> {
  return apiRequest(
    tenantApiUrl(hname, `/resources/staff?id=${id}`),
    { cache: "no-store" },
  );
}

export async function saveStaffResourceApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<{ staff: { id: number; staffCode: string } }> {
  return apiRequest<{ staff: { id: number; staffCode: string } }>(
    tenantApiUrl(hname, "/resources/staff"),
    { method: "POST", body: JSON.stringify({ kind: "staff", data }) },
  );
}

export async function saveStaffCategoryApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<{ category: StaffCategoryDto }> {
  return apiRequest<{ category: StaffCategoryDto }>(
    tenantApiUrl(hname, "/resources/staff"),
    { method: "POST", body: JSON.stringify({ kind: "category", data }) },
  );
}

export async function fetchShiftsApi(hname: string): Promise<{ shifts: ShiftDto[] }> {
  return apiRequest<{ shifts: ShiftDto[] }>(
    tenantApiUrl(hname, "/resources/shifts"),
    { cache: "no-store" },
  );
}

export async function fetchShiftByIdApi(
  hname: string,
  id: number,
): Promise<{ shift: ShiftDto; impact: ShiftImpactSummaryDto }> {
  return apiRequest<{ shift: ShiftDto; impact: ShiftImpactSummaryDto }>(
    tenantApiUrl(hname, `/resources/shifts?id=${id}`),
    { cache: "no-store" },
  );
}

export async function saveShiftApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<{ shift: ShiftDto }> {
  return apiRequest<{ shift: ShiftDto }>(
    tenantApiUrl(hname, "/resources/shifts"),
    { method: "POST", body: JSON.stringify({ data }) },
  );
}

export async function initializeDefaultShiftsApi(
  hname: string,
): Promise<{ shifts: ShiftDto[] }> {
  return apiRequest<{ shifts: ShiftDto[] }>(
    tenantApiUrl(hname, "/resources/shifts"),
    { method: "POST", body: JSON.stringify({ action: "init_defaults" }) },
  );
}

export async function fetchStaffingRequirementsApi(
  hname: string,
  departmentId?: number | null,
): Promise<{ requirements: StaffingRequirementDto[] }> {
  const qs = departmentId ? `?departmentId=${departmentId}` : "";
  return apiRequest<{ requirements: StaffingRequirementDto[] }>(
    tenantApiUrl(hname, `/resources/requirements${qs}`),
    { cache: "no-store" },
  );
}

export async function saveStaffingRequirementApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<{ id: number }> {
  return apiRequest<{ id: number }>(
    tenantApiUrl(hname, "/resources/requirements"),
    { method: "POST", body: JSON.stringify({ data }) },
  );
}

export async function copyStaffingRequirementsApi(
  hname: string,
  data: {
    sourceDepartmentId: number;
    targetDepartmentIds: number[];
    effectiveFrom: string;
    overwriteExisting?: boolean;
  },
): Promise<{ copiedCount: number }> {
  return apiRequest<{ copiedCount: number }>(
    tenantApiUrl(hname, "/resources/requirements"),
    { method: "POST", body: JSON.stringify({ action: "copy", data }) },
  );
}

export async function deleteStaffingRequirementApi(
  hname: string,
  id: number,
): Promise<{ success: boolean }> {
  return apiRequest<{ success: boolean }>(
    tenantApiUrl(hname, `/resources/requirements?id=${id}`),
    { method: "DELETE" },
  );
}

export async function fetchResourceDashboardApi(
  hname: string,
  params: {
    date?: string;
    departmentId?: number | null;
    categoryId?: number | null;
    shiftId?: number | null;
  } = {},
): Promise<ResourceDashboardDto> {
  const qs = new URLSearchParams();
  if (params.date) qs.set("date", params.date);
  if (params.departmentId) qs.set("departmentId", String(params.departmentId));
  if (params.categoryId) qs.set("categoryId", String(params.categoryId));
  if (params.shiftId) qs.set("shiftId", String(params.shiftId));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<ResourceDashboardDto>(
    tenantApiUrl(hname, `/resources/dashboard${suffix}`),
    { cache: "no-store" },
  );
}

export async function fetchDutyRosterApi(
  hname: string,
  params: {
    view?: "week" | "month";
    anchorDate?: string;
    month?: string;
    departmentId?: number | null;
    categoryId?: number | null;
    shiftId?: number | null;
    search?: string;
  } = {},
): Promise<DutyRosterResponseDto> {
  const qs = new URLSearchParams();
  if (params.view) qs.set("view", params.view);
  if (params.anchorDate) qs.set("anchorDate", params.anchorDate);
  if (params.month) qs.set("month", params.month);
  if (params.departmentId) qs.set("departmentId", String(params.departmentId));
  if (params.categoryId) qs.set("categoryId", String(params.categoryId));
  if (params.shiftId) qs.set("shiftId", String(params.shiftId));
  if (params.search) qs.set("search", params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<DutyRosterResponseDto>(
    tenantApiUrl(hname, `/resources/roster${suffix}`),
    { cache: "no-store" },
  );
}

export async function saveDutyAssignmentApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<{ id: number; version: number }> {
  return apiRequest<{ id: number; version: number }>(
    tenantApiUrl(hname, "/resources/roster"),
    { method: "POST", body: JSON.stringify({ action: "upsert", data }) },
  );
}

export async function removeDutyAssignmentApi(
  hname: string,
  assignmentId: number,
  reason?: string,
): Promise<{ success: boolean }> {
  const qs = new URLSearchParams({ assignmentId: String(assignmentId) });
  if (reason) qs.set("reason", reason);
  return apiRequest<{ success: boolean }>(
    tenantApiUrl(hname, `/resources/roster?${qs.toString()}`),
    { method: "DELETE" },
  );
}

export async function bulkAssignDutiesApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>(
    tenantApiUrl(hname, "/resources/roster"),
    { method: "POST", body: JSON.stringify({ action: "bulk", data }) },
  );
}

export async function copyPreviousWeekRosterApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>(
    tenantApiUrl(hname, "/resources/roster"),
    { method: "POST", body: JSON.stringify({ action: "copy_week", data }) },
  );
}

export async function validateAndPublishRosterApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>(
    tenantApiUrl(hname, "/resources/roster"),
    { method: "POST", body: JSON.stringify({ action: "publish", data }) },
  );
}

export async function savePolicySettingsApi(
  hname: string,
  data: PolicySettingsDto,
): Promise<{ policy: PolicySettingsDto }> {
  return apiRequest<{ policy: PolicySettingsDto }>(
    tenantApiUrl(hname, "/resources/roster"),
    { method: "POST", body: JSON.stringify({ action: "policy", data }) },
  );
}

export async function fetchLeaveDataApi(
  hname: string,
  params: {
    fromDate?: string;
    toDate?: string;
    departmentId?: number | null;
    categoryId?: number | null;
    staffId?: number | null;
    leaveTypeId?: number | null;
  } = {},
): Promise<{ leaves: LeaveEntryDto[]; leaveTypes: LeaveTypeDto[] }> {
  const qs = new URLSearchParams();
  if (params.fromDate) qs.set("fromDate", params.fromDate);
  if (params.toDate) qs.set("toDate", params.toDate);
  if (params.departmentId) qs.set("departmentId", String(params.departmentId));
  if (params.categoryId) qs.set("categoryId", String(params.categoryId));
  if (params.staffId) qs.set("staffId", String(params.staffId));
  if (params.leaveTypeId) qs.set("leaveTypeId", String(params.leaveTypeId));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<{ leaves: LeaveEntryDto[]; leaveTypes: LeaveTypeDto[] }>(
    tenantApiUrl(hname, `/resources/leave${suffix}`),
    { cache: "no-store" },
  );
}

export async function createLeaveEntryApi(
  hname: string,
  data: Record<string, unknown>,
): Promise<{ id: number; conflictedCount: number }> {
  return apiRequest<{ id: number; conflictedCount: number }>(
    tenantApiUrl(hname, "/resources/leave"),
    { method: "POST", body: JSON.stringify({ action: "create_leave", data }) },
  );
}

export async function cancelLeaveEntryApi(
  hname: string,
  id: number,
): Promise<{ success: boolean }> {
  return apiRequest<{ success: boolean }>(
    tenantApiUrl(hname, `/resources/leave?id=${id}`),
    { method: "DELETE" },
  );
}

export async function fetchEligibleReplacementsApi(
  hname: string,
  assignmentId: number,
): Promise<{ eligible: StaffResourceDto[] }> {
  return apiRequest<{ eligible: StaffResourceDto[] }>(
    tenantApiUrl(hname, `/resources/leave?replacementForAssignmentId=${assignmentId}`),
    { cache: "no-store" },
  );
}

export async function assignReplacementStaffApi(
  hname: string,
  data: { assignmentId: number; replacementStaffId: number; remarks?: string },
): Promise<{ replacementAssignmentId: number }> {
  return apiRequest<{ replacementAssignmentId: number }>(
    tenantApiUrl(hname, "/resources/leave"),
    { method: "POST", body: JSON.stringify({ action: "assign_replacement", data }) },
  );
}

export async function saveLeaveTypeApi(
  hname: string,
  data: { id?: number; code: string; name: string; description?: string; isActive?: boolean },
): Promise<{ leaveType: LeaveTypeDto }> {
  return apiRequest<{ leaveType: LeaveTypeDto }>(
    tenantApiUrl(hname, "/resources/leave"),
    { method: "POST", body: JSON.stringify({ action: "upsert_leave_type", data }) },
  );
}

export async function fetchResourceReportApi(
  hname: string,
  params: {
    reportType: ResourceReportType;
    fromDate?: string;
    toDate?: string;
    departmentId?: number | null;
    categoryId?: number | null;
    staffId?: number | null;
    shiftId?: number | null;
    includeDrafts?: boolean;
  },
): Promise<ResourceReportResponseDto> {
  const qs = new URLSearchParams({ reportType: params.reportType });
  if (params.fromDate) qs.set("fromDate", params.fromDate);
  if (params.toDate) qs.set("toDate", params.toDate);
  if (params.departmentId) qs.set("departmentId", String(params.departmentId));
  if (params.categoryId) qs.set("categoryId", String(params.categoryId));
  if (params.staffId) qs.set("staffId", String(params.staffId));
  if (params.shiftId) qs.set("shiftId", String(params.shiftId));
  if (params.includeDrafts) qs.set("includeDrafts", "true");
  return apiRequest<ResourceReportResponseDto>(
    tenantApiUrl(hname, `/resources/reports?${qs.toString()}`),
    { cache: "no-store" },
  );
}

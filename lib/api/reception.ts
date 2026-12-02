import { apiRequest, tenantApiUrl } from "@/lib/api/client";
import type {
  DailyClosingReportResponse,
  ManualDoctorOverrideStatus,
  ReceptionDashboardResponse,
} from "@/lib/services/reception-dashboard.service";

export type {
  DailyClosingReportResponse,
  DailyReportDoctorSummary,
  DailyReportPaymentModeItem,
  DailyReportTransactionItem,
  DoctorStatusAuditItem,
  ManualDoctorOverrideStatus,
  OperationalDoctorStatus,
  ReceptionAlert,
  ReceptionDashboardResponse,
  ReceptionDepartmentCard,
  ReceptionDoctorRow,
  ReceptionOverviewSummary,
  ReceptionQueueRow,
  WorkflowStatus,
} from "@/lib/services/reception-dashboard.service";

export async function fetchReceptionDashboard(
  hname: string,
  params: { date?: string; waitingThresholdMinutes?: number } = {},
): Promise<ReceptionDashboardResponse> {
  const qs = new URLSearchParams();
  if (params.date) qs.set("date", params.date);
  if (params.waitingThresholdMinutes) {
    qs.set("waitingThresholdMinutes", String(params.waitingThresholdMinutes));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<ReceptionDashboardResponse>(
    tenantApiUrl(hname, `/check-in/dashboard${suffix}`),
    { cache: "no-store" },
  );
}

export async function updateDoctorOperationalStatusApi(
  hname: string,
  body: {
    doctorName: string;
    doctorCode?: string;
    status: ManualDoctorOverrideStatus;
    reason?: string;
    effectiveDate?: string;
  },
): Promise<{ success: boolean }> {
  return apiRequest<{ success: boolean }>(
    tenantApiUrl(hname, "/check-in/doctor-status"),
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function fetchDailyClosingReport(
  hname: string,
  params: {
    fromDate?: string;
    toDate?: string;
    department?: string;
    doctor?: string;
  } = {},
): Promise<DailyClosingReportResponse> {
  const qs = new URLSearchParams();
  if (params.fromDate) qs.set("fromDate", params.fromDate);
  if (params.toDate) qs.set("toDate", params.toDate);
  if (params.department) qs.set("department", params.department);
  if (params.doctor) qs.set("doctor", params.doctor);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<DailyClosingReportResponse>(
    tenantApiUrl(hname, `/check-in/daily-report${suffix}`),
    { cache: "no-store" },
  );
}

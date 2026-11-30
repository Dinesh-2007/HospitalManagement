import { apiRequest, tenantApiUrl } from "@/lib/api/client";
import type { AdminDashboardData } from "@/lib/services/dashboard.service";

export type { AdminDashboardData };

export async function fetchAdminDashboard(hname: string) {
  return apiRequest<AdminDashboardData>(
    tenantApiUrl(hname, "/dashboard"),
    { cache: "no-store" },
  );
}

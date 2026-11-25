import { apiRequest } from "@/lib/api/client";

export type SuperAdminTenant = {
  id: number;
  hospital_name: string;
  admin_mail: string;
  creator_name: string;
  site_name: string;
  phone_number: string;
  country: string | null;
  timezone: string;
  currency_code: string;
  currency_name: string;
  currency_symbol: string;
  created_at: string;
  is_enabled: boolean;
  max_users: number | null;
  notes: string | null;
  feature_gate_count?: number;
};

export type SuperAdminPageGroup = {
  id: number;
  name: string;
  description: string | null;
  page_keys: string[];
  created_at: string;
};

export type SuperAdminAccount = {
  id: number;
  username: string;
  created_at: string;
};

export type AuditLogItem = {
  id: number;
  actor: string;
  actor_type: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

export async function superAdminLoginApi(
  username: string,
  password: string,
): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/super-admin/auth", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export async function fetchSuperAdminAuthStatusApi(): Promise<{
  authenticated: boolean;
  username?: string;
  firstTime: boolean;
}> {
  return apiRequest<{
    authenticated: boolean;
    username?: string;
    firstTime: boolean;
  }>("/api/super-admin/auth", { cache: "no-store" });
}

export async function superAdminLogoutApi(): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/super-admin/auth", {
    method: "DELETE",
  });
}

export async function fetchSuperAdminTenantsApi(): Promise<SuperAdminTenant[]> {
  const data = await apiRequest<{ tenants?: SuperAdminTenant[] }>(
    "/api/super-admin/tenants",
    { cache: "no-store" },
  );
  return data.tenants ?? [];
}

export async function createSuperAdminTenantApi(body: {
  hospitalName: string;
  adminMail: string;
  password: string;
  creatorName?: string;
  siteName: string;
  phoneNumber?: string;
  country?: string;
  timezone?: string;
  currencyCode?: string;
  currencyName?: string;
  currencySymbol?: string;
  maxUsers?: number | null;
  notes?: string | null;
  featureKeys?: string[];
}): Promise<{ ok: boolean; siteName: string }> {
  return apiRequest<{ ok: boolean; siteName: string }>(
    "/api/super-admin/tenants",
    { method: "POST", body: JSON.stringify(body) },
  );
}

export async function fetchTenantFeaturesApi(
  siteName: string,
): Promise<string[]> {
  const data = await apiRequest<{ pageKeys?: string[] }>(
    `/api/super-admin/tenants/${encodeURIComponent(siteName)}/features`,
    { cache: "no-store" },
  );
  return data.pageKeys ?? [];
}

export async function saveTenantFeaturesApi(
  siteName: string,
  pageKeys: string[],
): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/super-admin/tenants/${encodeURIComponent(siteName)}/features`,
    { method: "PUT", body: JSON.stringify({ pageKeys }) },
  );
}

export async function saveTenantSettingsApi(
  siteName: string,
  body: {
    is_enabled?: boolean;
    max_users?: number | null;
    notes?: string | null;
  },
): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/super-admin/tenants/${encodeURIComponent(siteName)}/settings`,
    { method: "PUT", body: JSON.stringify(body) },
  );
}

export async function fetchPageGroupsApi(): Promise<SuperAdminPageGroup[]> {
  const data = await apiRequest<{ groups?: SuperAdminPageGroup[] }>(
    "/api/super-admin/page-groups",
    { cache: "no-store" },
  );
  return data.groups ?? [];
}

export async function createPageGroupApi(body: {
  name: string;
  description: string;
  pageKeys: string[];
}): Promise<SuperAdminPageGroup | undefined> {
  const data = await apiRequest<{ group?: SuperAdminPageGroup }>(
    "/api/super-admin/page-groups",
    { method: "POST", body: JSON.stringify(body) },
  );
  return data.group;
}

export async function updatePageGroupApi(body: {
  id: number;
  name: string;
  description: string;
  pageKeys: string[];
}): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/super-admin/page-groups", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function deletePageGroupApi(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/super-admin/page-groups", {
    method: "DELETE",
    body: JSON.stringify({ id }),
  });
}

export async function updateTenantDetailsApi(
  siteName: string,
  body: {
    hospitalName?: string;
    adminMail?: string;
    phoneNumber?: string;
    country?: string | null;
    timezone?: string;
    currencyCode?: string;
    currencyName?: string;
    currencySymbol?: string;
  },
): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/super-admin/tenants/${encodeURIComponent(siteName)}`,
    { method: "PATCH", body: JSON.stringify(body) },
  );
}

export async function deleteTenantApi(
  siteName: string,
  options?: { dropDatabase?: boolean },
): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/super-admin/tenants/${encodeURIComponent(siteName)}`,
    {
      method: "DELETE",
      body: JSON.stringify({ dropDatabase: Boolean(options?.dropDatabase) }),
    },
  );
}

export async function resetTenantAdminPasswordApi(
  siteName: string,
  newPassword: string,
): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/super-admin/tenants/${encodeURIComponent(siteName)}/reset-admin-password`,
    { method: "POST", body: JSON.stringify({ newPassword }) },
  );
}

export async function fetchSuperAdminsApi(): Promise<{
  admins: SuperAdminAccount[];
  currentUsername: string;
}> {
  return apiRequest<{
    admins: SuperAdminAccount[];
    currentUsername: string;
  }>("/api/super-admin/admins", { cache: "no-store" });
}

export async function createSuperAdminApi(body: {
  username: string;
  password: string;
}): Promise<SuperAdminAccount | undefined> {
  const data = await apiRequest<{ admin?: SuperAdminAccount }>(
    "/api/super-admin/admins",
    { method: "POST", body: JSON.stringify(body) },
  );
  return data.admin;
}

export async function changeSuperAdminPasswordApi(body: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/super-admin/admins", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function deleteSuperAdminApi(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/super-admin/admins", {
    method: "DELETE",
    body: JSON.stringify({ id }),
  });
}

export async function fetchAuditLogsApi(params?: {
  limit?: number;
  offset?: number;
  action?: string;
  actor?: string;
}): Promise<{ logs: AuditLogItem[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.limit) query.set("limit", String(params.limit));
  if (params?.offset !== undefined) query.set("offset", String(params.offset));
  if (params?.action) query.set("action", params.action);
  if (params?.actor) query.set("actor", params.actor);
  const qs = query.toString();
  return apiRequest<{ logs: AuditLogItem[]; total: number }>(
    `/api/super-admin/audit-logs${qs ? `?${qs}` : ""}`,
    { cache: "no-store" },
  );
}

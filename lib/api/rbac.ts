import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export type MyPermissionsResponse = {
  username?: string;
  role?: string;
  isAdmin: boolean;
  allowedPages: string[];
  tenantFeatureGates: string[];
};

export type RoleItem = {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
  user_count?: number;
};

export async function fetchMyPermissions(
  hname: string,
): Promise<MyPermissionsResponse> {
  return apiRequest<MyPermissionsResponse>(
    tenantApiUrl(hname, "/my-permissions"),
    { cache: "no-store" },
  );
}

export async function fetchRolesApi(hname: string): Promise<RoleItem[]> {
  const data = await apiRequest<{ roles?: RoleItem[] }>(
    tenantApiUrl(hname, "/roles"),
    { cache: "no-store" },
  );
  return data.roles ?? [];
}

export async function createRoleApi(
  hname: string,
  body: { name: string; description: string },
): Promise<RoleItem | undefined> {
  const data = await apiRequest<{ role?: RoleItem }>(
    tenantApiUrl(hname, "/roles"),
    { method: "POST", body: JSON.stringify(body) },
  );
  return data.role;
}

export async function updateRoleApi(
  hname: string,
  body: { id: number; name: string; description: string },
): Promise<void> {
  await apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/roles"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function deleteRoleApi(hname: string, id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/roles"), {
    method: "DELETE",
    body: JSON.stringify({ id }),
  });
}

export async function fetchRolePermissionsApi(
  hname: string,
  roleId: number,
): Promise<string[]> {
  const data = await apiRequest<{ pageKeys?: string[] }>(
    tenantApiUrl(hname, `/roles/${roleId}/permissions`),
    { cache: "no-store" },
  );
  return data.pageKeys ?? [];
}

export async function saveRolePermissionsApi(
  hname: string,
  roleId: number,
  pageKeys: string[],
): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    tenantApiUrl(hname, `/roles/${roleId}/permissions`),
    { method: "PUT", body: JSON.stringify({ pageKeys }) },
  );
}

export async function fetchUserOverridesApi(
  hname: string,
  userId: number,
): Promise<string[]> {
  const data = await apiRequest<{ pageKeys?: string[] }>(
    tenantApiUrl(hname, `/user-overrides?userId=${userId}`),
    { cache: "no-store" },
  );
  return data.pageKeys ?? [];
}

export async function fetchUserOverrideEffectsApi(
  hname: string,
  userId: number,
): Promise<{ allowKeys: string[]; denyKeys: string[] }> {
  const data = await apiRequest<{
    allowKeys?: string[];
    denyKeys?: string[];
    pageKeys?: string[];
  }>(tenantApiUrl(hname, `/user-overrides?userId=${userId}`), {
    cache: "no-store",
  });
  return {
    allowKeys: data.allowKeys ?? data.pageKeys ?? [],
    denyKeys: data.denyKeys ?? [],
  };
}

export async function saveUserOverridesApi(
  hname: string,
  userId: number,
  pageKeys: string[],
): Promise<void> {
  await apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/user-overrides"), {
    method: "PUT",
    body: JSON.stringify({ userId, pageKeys }),
  });
}

export async function saveUserOverrideEffectsApi(
  hname: string,
  userId: number,
  allowKeys: string[],
  denyKeys: string[],
): Promise<void> {
  await apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/user-overrides"), {
    method: "PUT",
    body: JSON.stringify({ userId, allowKeys, denyKeys }),
  });
}

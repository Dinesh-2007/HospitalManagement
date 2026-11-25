import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function fetchUsersApi<T = Record<string, unknown>>(hname: string) {
  const data = await apiRequest<{ rows: T[] }>(
    tenantApiUrl(hname, "/manage-users"),
    { cache: "no-store" },
  );
  return data.rows ?? [];
}

export async function createUserApi(
  hname: string,
  body: { username: string; password: string; role: string; role_id?: number | null },
) {
  return apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/manage-users"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateUserApi(
  hname: string,
  body: { id: number; role?: string; role_id?: number | null; password?: string },
) {
  return apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/manage-users"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function deleteUserApi(hname: string, id: number) {
  return apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/manage-users"), {
    method: "DELETE",
    body: JSON.stringify({ id }),
  });
}

import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function fetchAppointments<T = Record<string, unknown>>(
  hname: string,
  query: Record<string, string | number | undefined>,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && String(value).length > 0) {
      params.set(key, String(value));
    }
  }
  return apiRequest<{
    rows?: T[];
    row?: T;
    total?: number;
    page?: number;
    pageSize?: number;
  }>(tenantApiUrl(hname, `/appointments?${params.toString()}`), {
    cache: "no-store",
  });
}

export async function createAppointment<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ row: T }>(tenantApiUrl(hname, "/appointments"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateAppointment<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ row: T }>(tenantApiUrl(hname, "/appointments"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function transferAppointment<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{
    row: T;
    notification: { title: string; message: string };
  }>(tenantApiUrl(hname, "/appointments"), {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function cancelAppointment(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ ok: boolean; count?: number }>(
    tenantApiUrl(hname, "/appointments"),
    {
      method: "DELETE",
      body: JSON.stringify(body),
    },
  );
}

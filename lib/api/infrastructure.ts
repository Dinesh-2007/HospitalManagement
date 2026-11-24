import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function fetchInfrastructure<T = Record<string, unknown>>(
  hname: string,
  query: Record<string, string | number | undefined> = {},
): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && String(value).length > 0) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return apiRequest<T>(
    tenantApiUrl(hname, `/infrastructure${qs ? `?${qs}` : ""}`),
    { cache: "no-store" },
  );
}

export async function postInfrastructureAction<T = Record<string, unknown>>(
  hname: string,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  return apiRequest<T>(tenantApiUrl(hname, "/infrastructure"), {
    method: "POST",
    body: JSON.stringify({ action, ...payload }),
  });
}

import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function fetchHospitalTimezone(hname: string) {
  return apiRequest<{ timezone: string; country: string }>(
    tenantApiUrl(hname, "/timezone"),
    { cache: "force-cache" },
  );
}

export async function fetchHospitalCurrency(hname: string) {
  return apiRequest<{ code: string; name: string; symbol: string }>(
    tenantApiUrl(hname, "/currency"),
    { cache: "force-cache" },
  );
}

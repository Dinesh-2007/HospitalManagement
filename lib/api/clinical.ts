import { apiRequest, tenantApiUrl } from "@/lib/api/client";
import type { CheckInAvailabilityResponse } from "@/lib/services/checkin.service";

export type {
  CheckInAvailabilityResponse,
  DepartmentAvailabilitySummary,
  DoctorAvailabilityItem,
  DoctorAvailabilityStatus,
} from "@/lib/services/checkin.service";

export async function fetchCheckInAvailability(
  hname: string,
): Promise<CheckInAvailabilityResponse> {
  return apiRequest<CheckInAvailabilityResponse>(
    tenantApiUrl(hname, "/check-in/availability"),
    { cache: "no-store" },
  );
}

export async function fetchVitals<T = Record<string, unknown>>(
  hname: string,
  query: { date?: string; doctor?: string; includePendingVitals?: boolean } = {},
) {
  const params = new URLSearchParams();
  if (query.date) params.set("date", query.date);
  if (query.doctor) params.set("doctor", query.doctor);
  if (query.includePendingVitals) params.set("includePendingVitals", "true");
  const qs = params.toString();
  const data = await apiRequest<{ rows: T[] }>(
    tenantApiUrl(hname, `/vitals${qs ? `?${qs}` : ""}`),
    { cache: "no-store" },
  );
  return data.rows ?? [];
}

export async function saveVitals<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ row: T; updated: boolean }>(
    tenantApiUrl(hname, "/vitals"),
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function performCheckIn<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<T>(tenantApiUrl(hname, "/check-in"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function fetchDoctorProfile<T = Record<string, unknown>>(
  hname: string,
  query: {
    username?: string;
    doctorId?: string;
    doctorCode?: string;
    doctorName?: string;
  },
) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v) params.set(k, v);
  }
  return apiRequest<{ row: T | null }>(
    tenantApiUrl(hname, `/doctor-profile?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function saveDoctorProfile(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ ok: boolean }>(tenantApiUrl(hname, "/doctor-profile"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

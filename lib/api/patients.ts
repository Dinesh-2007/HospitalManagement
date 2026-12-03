import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function patientSignIn<T = Record<string, unknown>>(
  hname: string,
  body: { phone?: string; name?: string },
) {
  return apiRequest<{ exists: boolean; row: T | null; patientId: number | null }>(
    tenantApiUrl(hname, "/patient-auth"),
    {
      method: "POST",
      body: JSON.stringify({ action: "signin", ...body }),
    },
  );
}

export async function patientSignUp<T = Record<string, unknown>>(
  hname: string,
  body: { phone?: string; name?: string; patient?: Record<string, unknown> },
) {
  return apiRequest<{ exists: boolean; row: T | null; patientId: number | null }>(
    tenantApiUrl(hname, "/patient-auth"),
    {
      method: "POST",
      body: JSON.stringify({ action: "signup", ...body }),
    },
  );
}

export async function addFamilyMemberApi<T = Record<string, unknown>>(
  hname: string,
  body: {
    parentPhone: string;
    parentName?: string;
    parentPatientId?: string;
    memberName: string;
    relation: string;
    dob: string;
    gender?: string;
  },
) {
  return apiRequest<{ row: T; patientId: string }>(
    tenantApiUrl(hname, "/patient-auth"),
    {
      method: "POST",
      body: JSON.stringify({ action: "add_family_member", ...body }),
    },
  );
}

export async function fetchFamilyMembers<T = Record<string, unknown>>(
  hname: string,
  parentPhone?: string,
  parentName?: string,
  parentPatientId?: string,
) {
  const params = new URLSearchParams();
  if (parentPhone) params.set("parentPhone", parentPhone);
  if (parentName) params.set("parentName", parentName);
  if (parentPatientId) params.set("parentPatientId", parentPatientId);
  return apiRequest<{ rows: T[] }>(
    tenantApiUrl(hname, `/patient-auth?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function updatePatient<T = Record<string, unknown>>(
  hname: string,
  body: {
    id?: number;
    phone?: string;
    name?: string;
    patient: Record<string, unknown>;
  },
) {
  return apiRequest<{ exists: boolean; row: T | null; patientId: number | null }>(
    tenantApiUrl(hname, "/patient-auth"),
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
}

export async function deletePatient(hname: string, id: number) {
  return apiRequest<{ success: boolean }>(tenantApiUrl(hname, "/patient-auth"), {
    method: "DELETE",
    body: JSON.stringify({ id }),
  });
}

export async function searchPatients<T = Record<string, unknown>>(
  hname: string,
  q: string,
) {
  const params = new URLSearchParams({ q });
  const data = await apiRequest<{ rows: T[] }>(
    tenantApiUrl(hname, `/patient-search?${params.toString()}`),
    { cache: "no-store" },
  );
  return data.rows ?? [];
}

export async function fetchPatientRecords<T = Record<string, unknown>>(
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
    rows: T[];
    totalCount?: number;
    page?: number;
    pageSize?: number;
  }>(tenantApiUrl(hname, `/patient-records?${params.toString()}`), {
    cache: "no-store",
  });
}

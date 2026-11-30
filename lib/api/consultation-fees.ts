import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export type EffectiveFeeStatus = "Active" | "Scheduled" | "Expired" | "Inactive";

export type DoctorMasterOption = {
  id: number;
  code: string;
  name: string;
  department: string;
  specialization: string;
};

export type ConsultationFeeRecord = {
  id: number;
  doctor_id: number;
  doctor_code: string;
  doctor_name: string;
  department: string;
  consultation_type: string;
  consultation_fee: number;
  active_from: string;
  inactive_from: string | null;
  stored_status: string;
  status: EffectiveFeeStatus;
  remarks: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  billed_count: number;
};

export type ResolvedConsultationFee = {
  found: boolean;
  feeMasterId: number | null;
  doctorId: number | null;
  doctorCode: string | null;
  doctorName: string | null;
  department: string | null;
  consultationType: string;
  consultationDate: string;
  consultationFee: number | null;
  activeFrom: string | null;
  inactiveFrom: string | null;
};

export type ConsultationFeeListResponse = {
  rows: ConsultationFeeRecord[];
  allMatchingCount: number;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  todayDate: string;
  consultationTypes: string[];
  doctors?: DoctorMasterOption[];
};

export type ConsultationFeeQuery = {
  search?: string;
  department?: string;
  status?: string;
  effectiveDate?: string;
  doctorId?: number | string;
  consultationType?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
  includeDoctors?: boolean;
};

export async function fetchConsultationFees(
  hname: string,
  query: ConsultationFeeQuery = {},
) {
  const params = new URLSearchParams();
  if (query.search) params.set("search", query.search);
  if (query.department) params.set("department", query.department);
  if (query.status) params.set("status", query.status);
  if (query.effectiveDate) params.set("effectiveDate", query.effectiveDate);
  if (query.doctorId !== undefined && String(query.doctorId) !== "") {
    params.set("doctorId", String(query.doctorId));
  }
  if (query.consultationType) params.set("consultationType", query.consultationType);
  if (query.sortBy) params.set("sortBy", query.sortBy);
  if (query.sortDir) params.set("sortDir", query.sortDir);
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.pageSize !== undefined) params.set("pageSize", String(query.pageSize));
  if (query.includeDoctors) params.set("includeDoctors", "true");

  const qs = params.toString();
  return apiRequest<ConsultationFeeListResponse>(
    tenantApiUrl(hname, `/consultation-fees${qs ? `?${qs}` : ""}`),
    { cache: "no-store" },
  );
}

export async function fetchConsultationFeeDoctors(hname: string) {
  return apiRequest<{ doctors: DoctorMasterOption[] }>(
    tenantApiUrl(hname, `/consultation-fees?action=doctors`),
    { cache: "no-store" },
  );
}

export async function resolveConsultationFeeApi(
  hname: string,
  params: {
    doctorId?: number | string;
    doctorCode?: string;
    doctorName?: string;
    consultationType?: string;
    date?: string;
  },
) {
  const qs = new URLSearchParams({ action: "resolve" });
  if (params.doctorId !== undefined && String(params.doctorId) !== "") {
    qs.set("doctorId", String(params.doctorId));
  }
  if (params.doctorCode) qs.set("doctorCode", params.doctorCode);
  if (params.doctorName) qs.set("doctorName", params.doctorName);
  if (params.consultationType) qs.set("consultationType", params.consultationType);
  if (params.date) qs.set("date", params.date);

  return apiRequest<ResolvedConsultationFee>(
    tenantApiUrl(hname, `/consultation-fees?${qs.toString()}`),
    { cache: "no-store" },
  );
}

export async function createConsultationFeeApi(
  hname: string,
  payload: {
    doctorId: number;
    consultationType: string;
    consultationFee: number;
    activeFrom: string;
    inactiveFrom?: string | null;
    status?: "Active" | "Inactive";
    remarks?: string;
    supersedeOpenEnded?: boolean;
  },
) {
  return apiRequest<{
    row: ConsultationFeeRecord;
    supersededId: number | null;
  }>(tenantApiUrl(hname, "/consultation-fees"), {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateConsultationFeeApi(
  hname: string,
  payload: {
    id: number;
    doctorId: number;
    consultationType: string;
    consultationFee: number;
    activeFrom: string;
    inactiveFrom?: string | null;
    status?: "Active" | "Inactive";
    remarks?: string;
    supersedeOpenEnded?: boolean;
  },
) {
  return apiRequest<{
    row: ConsultationFeeRecord;
    supersededId: number | null;
    billedInvoicesPreserved: number;
  }>(tenantApiUrl(hname, "/consultation-fees"), {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function toggleConsultationFeeStatusApi(
  hname: string,
  payload: { id: number; status: "Active" | "Inactive" },
) {
  return apiRequest<{ row: ConsultationFeeRecord }>(
    tenantApiUrl(hname, "/consultation-fees"),
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

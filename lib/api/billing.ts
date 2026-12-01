import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function fetchPendingBillings<
  TCons = Record<string, unknown>,
  TDisp = Record<string, unknown>,
  TDisc = Record<string, unknown>,
>(hname: string) {
  return apiRequest<{
    pendingConsultations: TCons[];
    pendingDispensings: TDisp[];
    pendingDischarges: TDisc[];
  }>(tenantApiUrl(hname, "/billing?action=pending"), {
    cache: "no-store",
  });
}

export type BillingQueryOptions = {
  search?: string;
  billingType?: string;
  status?: string;
  patientName?: string;
  patientPhone?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
};

export async function fetchBillingHistory<T = Record<string, unknown>>(
  hname: string,
  query?: BillingQueryOptions,
) {
  const params = new URLSearchParams({ action: "history" });
  if (query?.search) params.set("search", query.search);
  if (query?.billingType) params.set("billingType", query.billingType);
  if (query?.status) params.set("status", query.status);
  if (query?.patientName) params.set("patientName", query.patientName);
  if (query?.patientPhone) params.set("patientPhone", query.patientPhone);
  if (query?.fromDate) params.set("fromDate", query.fromDate);
  if (query?.toDate) params.set("toDate", query.toDate);
  if (query?.limit !== undefined) params.set("limit", String(query.limit));
  if (query?.offset !== undefined) params.set("offset", String(query.offset));
  return apiRequest<{ invoices: T[] }>(
    tenantApiUrl(hname, `/billing?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function fetchInvoices<T = Record<string, unknown>>(
  hname: string,
  searchOrOptions?: string | BillingQueryOptions,
) {
  const opts: BillingQueryOptions =
    typeof searchOrOptions === "string"
      ? { search: searchOrOptions }
      : (searchOrOptions ?? {});
  const params = new URLSearchParams();
  if (opts.search) params.set("search", opts.search);
  if (opts.billingType) params.set("billingType", opts.billingType);
  if (opts.status) params.set("status", opts.status);
  if (opts.fromDate) params.set("fromDate", opts.fromDate);
  if (opts.toDate) params.set("toDate", opts.toDate);
  if (opts.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts.offset !== undefined) params.set("offset", String(opts.offset));
  const qs = params.toString();
  return apiRequest<{ invoices: T[] }>(
    tenantApiUrl(hname, `/billing${qs ? `?${qs}` : ""}`),
    { cache: "no-store" },
  );
}

export async function checkFollowUp(
  hname: string,
  patientName: string,
  doctor: string,
  diagnosis: string,
  options?: { excludeId?: number; excludeToken?: string },
) {
  const params = new URLSearchParams({
    action: "check-followup",
    patientName,
    doctor,
    diagnosis,
  });
  if (options?.excludeId) params.set("excludeId", String(options.excludeId));
  if (options?.excludeToken) params.set("excludeToken", options.excludeToken);
  return apiRequest<{
    isFollowUp: boolean;
    originalVisitDate: string | null;
    pastVisitsCount: number;
  }>(tenantApiUrl(hname, `/billing?${params.toString()}`), {
    cache: "no-store",
  });
}

export async function checkVisitDiscount(hname: string, tokenNumber: string) {
  const params = new URLSearchParams({
    action: "check-discount",
    tokenNumber,
  });
  return apiRequest<{
    hasDiscount: boolean;
    invoiceNumber: string | null;
    billingType: string | null;
    discountAmount: number;
  }>(tenantApiUrl(hname, `/billing?${params.toString()}`), {
    cache: "no-store",
  });
}

export async function createInvoice<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ invoice: T }>(tenantApiUrl(hname, "/billing"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateInvoicePayment<T = Record<string, unknown>>(
  hname: string,
  body: {
    id: number;
    paymentStatus: string;
    paymentMethod?: string | null;
    transactionId?: string | null;
  },
) {
  return apiRequest<{ invoice: T }>(tenantApiUrl(hname, "/billing"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

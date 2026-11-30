import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export async function lookupDispensePatient<
  TPatient = Record<string, unknown>,
  THistory = Record<string, unknown>,
>(hname: string, phone: string) {
  const params = new URLSearchParams({ phone });
  return apiRequest<{
    exists: boolean;
    patient: TPatient | null;
    dispensingHistory: THistory[];
  }>(tenantApiUrl(hname, `/dispense?${params.toString()}`), {
    cache: "no-store",
  });
}

export async function createDispenseRecord<T = Record<string, unknown>>(
  hname: string,
  body: Record<string, unknown>,
) {
  return apiRequest<{ row: T }>(tenantApiUrl(hname, "/dispense"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function fetchPharmacyReturns<T = Record<string, unknown>>(
  hname: string,
) {
  return apiRequest<{ returns: T[] }>(
    tenantApiUrl(hname, "/dispense/returns"),
    { cache: "no-store" },
  );
}

export async function createPharmacyReturnApi<T = Record<string, unknown>>(
  hname: string,
  body: {
    dispensingId: number;
    invoiceNumber?: string;
    reason?: string;
    items: Array<{
      itemCode?: string;
      medicineName: string;
      batchId?: number | null;
      batchNo?: string;
      returnQty: number;
      perUnitPrice?: number;
      taxPercent?: number;
      taxAmount?: number;
      refundAmount?: number;
    }>;
  },
) {
  return apiRequest<{ row: T }>(tenantApiUrl(hname, "/dispense/returns"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

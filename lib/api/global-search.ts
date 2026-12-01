import { apiRequest, tenantApiUrl } from "./client";
import type { GlobalSearchResponse } from "@/lib/services/global-search.service";

export type {
  GlobalSearchResponse,
  GlobalSearchPatientHit,
  GlobalSearchDoctorHit,
  GlobalSearchMedicineHit,
  GlobalSearchInvoiceHit,
} from "@/lib/services/global-search.service";

export async function fetchGlobalSearch(
  hname: string,
  query: string,
  signal?: AbortSignal,
): Promise<GlobalSearchResponse> {
  return apiRequest<GlobalSearchResponse>(
    tenantApiUrl(hname, `/global-search?q=${encodeURIComponent(query)}`),
    { signal },
  );
}

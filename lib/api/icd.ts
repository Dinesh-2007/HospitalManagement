import { apiRequest } from "@/lib/api/client";

export type IcdDestinationEntity = {
  id: string;
  title: string;
  theCode?: string;
};

export async function searchIcd11(query: string) {
  const data = await apiRequest<{
    destinationEntities?: IcdDestinationEntity[];
  }>(
    `/api/icd-proxy/icd/release/11/2024-01/mms/search?q=${encodeURIComponent(query)}`,
  );
  return data.destinationEntities ?? [];
}

export async function lookupIcdCode(code: string) {
  return apiRequest<{ stemId?: string; code?: string }>(
    `/api/icd-proxy/icd/release/11/2024-01/mms/codeinfo/${encodeURIComponent(code.toUpperCase())}`,
  );
}

export async function fetchIcdEntity(stemPath: string) {
  const normalized = stemPath.startsWith("/") ? stemPath : `/${stemPath}`;
  return apiRequest<{ title?: string | { "@value"?: string } }>(
    `/api/icd-proxy${normalized}`,
  );
}

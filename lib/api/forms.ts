import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export type FormFieldPayload = {
  id: string;
  type:
    | "text"
    | "number"
    | "select"
    | "multiselect"
    | "checkbox"
    | "display"
    | "datetime-local"
    | "date"
    | "time"
    | "textarea"
    | "phone";
};

export async function fetchFormRows<T = Record<string, unknown>>(
  hname: string,
  table: string,
  query?: Record<string, string | number | undefined>,
): Promise<T[]> {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && String(value).length > 0) {
        params.set(key, String(value));
      }
    }
  }
  const qs = params.toString();
  const data = await apiRequest<{ rows?: T[] }>(
    `${tenantApiUrl(hname, `/forms/${encodeURIComponent(table)}`)}${qs ? `?${qs}` : ""}`,
    { method: "GET", cache: "no-store" },
  );
  return data.rows ?? [];
}

export async function fetchFormRowsBatch<T = Record<string, unknown>>(
  hname: string,
  tables: string[],
  limit = 500,
): Promise<Record<string, T[]>> {
  const cleanTables = Array.from(
    new Set(tables.map((t) => t.trim()).filter(Boolean)),
  );
  if (cleanTables.length === 0) return {};

  const params = new URLSearchParams({
    tables: cleanTables.join(","),
    limit: String(limit),
  });
  const data = await apiRequest<{ tables?: Record<string, T[]> }>(
    `${tenantApiUrl(hname, "/forms")}?${params.toString()}`,
    { method: "GET", cache: "no-store" },
  );
  return data.tables ?? {};
}

export async function createFormRow<T = Record<string, unknown>>(
  hname: string,
  table: string,
  body: {
    cardTitle?: string;
    fields: FormFieldPayload[];
    values: Record<string, unknown>;
  },
): Promise<{ row: T; tableName: string }> {
  return apiRequest<{ row: T; tableName: string }>(
    tenantApiUrl(hname, `/forms/${encodeURIComponent(table)}`),
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function updateFormRow<T = Record<string, unknown>>(
  hname: string,
  table: string,
  body: {
    id: number;
    cardTitle?: string;
    fields: FormFieldPayload[];
    values: Record<string, unknown>;
  },
): Promise<{ row: T; tableName: string }> {
  return apiRequest<{ row: T; tableName: string }>(
    tenantApiUrl(hname, `/forms/${encodeURIComponent(table)}`),
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
}

export async function deleteFormRow(
  hname: string,
  table: string,
  id: number,
): Promise<{ success: boolean; id: number }> {
  return apiRequest<{ success: boolean; id: number }>(
    tenantApiUrl(hname, `/forms/${encodeURIComponent(table)}`),
    {
      method: "DELETE",
      body: JSON.stringify({ id }),
    },
  );
}

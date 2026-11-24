export class ApiClientError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(
  /\/+$/,
  "",
);

const inflightGets = new Map<string, Promise<unknown>>();

export function tenantApiUrl(hname: string, endpoint: string): string {
  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;
  return `${API_BASE_URL}/api/${encodeURIComponent(hname)}${normalizedEndpoint}`;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = path.startsWith("http")
    ? path
    : `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  const method = (options.method ?? "GET").toUpperCase();
  const canDedupe = method === "GET" && !options.signal;

  if (canDedupe) {
    const existing = inflightGets.get(url);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const execute = (async () => {
    const headers = new Headers(options.headers);
    if (
      options.body !== undefined &&
      !(options.body instanceof FormData) &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(url, {
      ...options,
      headers,
    });

    const payload = (await response.json().catch(() => ({}))) as T & {
      error?: string;
    };

    if (!response.ok) {
      throw new ApiClientError(
        payload?.error || `Request failed with status ${response.status}`,
        response.status,
      );
    }

    return payload;
  })();

  if (canDedupe) {
    inflightGets.set(url, execute);
    void execute.finally(() => {
      if (inflightGets.get(url) === execute) {
        inflightGets.delete(url);
      }
    });
  }

  return execute;
}

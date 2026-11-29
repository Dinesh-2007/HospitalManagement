const ICD_BASE = "https://id.who.int";
const TOKEN_URL = "https://icdaccessmanagement.who.int/connect/token";
const ICD_FETCH_TIMEOUT_MS = 10_000;

type IcdTokenCache = {
  token: string | null;
  expiresAt: number;
  inflight: Promise<string> | null;
};

declare global {
  var __hsmsIcdTokenCache: IcdTokenCache | undefined;
}

const tokenCache: IcdTokenCache =
  globalThis.__hsmsIcdTokenCache ?? {
    token: null,
    expiresAt: 0,
    inflight: null,
  };
globalThis.__hsmsIcdTokenCache = tokenCache;

export async function getIcdAccessToken(): Promise<string> {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }

  if (tokenCache.inflight) {
    return tokenCache.inflight;
  }

  const clientId = process.env.ICD_CLIENT_ID;
  const clientSecret = process.env.ICD_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("ICD credentials not configured.");
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    scope: "icdapi_access",
  });

  tokenCache.inflight = (async () => {
    try {
      const response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(ICD_FETCH_TIMEOUT_MS),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Token fetch failed (${response.status}): ${text}`);
      }

      const data = (await response.json()) as {
        access_token: string;
        expires_in: number;
      };
      tokenCache.token = data.access_token;
      tokenCache.expiresAt = Date.now() + Math.max(60, data.expires_in - 300) * 1000;
      return tokenCache.token;
    } finally {
      tokenCache.inflight = null;
    }
  })();

  return tokenCache.inflight;
}

export async function proxyIcdRequest(
  pathSegments: string[],
  search: string,
): Promise<{ status: number; contentType: string; body: string }> {
  const token = await getIcdAccessToken();
  const icdPath = pathSegments.join("/");
  const upstreamUrl = `${ICD_BASE}/${icdPath}${search}`;

  const upstreamRes = await fetch(upstreamUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Accept-Language": "en",
      "API-Version": "v2",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(ICD_FETCH_TIMEOUT_MS),
  });

  const body = await upstreamRes.text();
  return {
    status: upstreamRes.status,
    contentType: upstreamRes.headers.get("Content-Type") ?? "application/json",
    body,
  };
}

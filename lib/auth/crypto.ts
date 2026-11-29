const DEV_FALLBACK_SECRET = "hsms-dev-insecure-fallback-secret-change-me";

declare global {
  var __hsmsEphemeralSecret: string | undefined;
  var __hsmsSecretWarned: boolean | undefined;
  var __hsmsHmacKeyCache: Map<string, Promise<CryptoKey>> | undefined;
}

const hmacKeyCache =
  globalThis.__hsmsHmacKeyCache ?? new Map<string, Promise<CryptoKey>>();
globalThis.__hsmsHmacKeyCache = hmacKeyCache;

export function getSigningSecret(): string {
  const configured =
    process.env.AUTH_SECRET?.trim() || process.env.RBAC_JWT_SECRET?.trim();
  if (configured) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    if (!globalThis.__hsmsSecretWarned) {
      globalThis.__hsmsSecretWarned = true;
      console.error(
        "[SECURITY] AUTH_SECRET environment variable is not set in production. Generating an ephemeral per-process secret; sessions will not survive restarts or multiple workers.",
      );
    }
    if (!globalThis.__hsmsEphemeralSecret) {
      const randomBytes = new Uint8Array(32);
      globalThis.crypto.getRandomValues(randomBytes);
      globalThis.__hsmsEphemeralSecret = Array.from(randomBytes, (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    }
    return globalThis.__hsmsEphemeralSecret;
  }

  return DEV_FALLBACK_SECRET;
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function importHmacKey(secret: string): Promise<CryptoKey> {
  const cached = hmacKeyCache.get(secret);
  if (cached) {
    return cached;
  }

  const encoder = new TextEncoder();
  const keyPromise = globalThis.crypto.subtle
    .importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    )
    .catch((err) => {
      hmacKeyCache.delete(secret);
      throw err;
    });

  hmacKeyCache.set(secret, keyPromise);
  return keyPromise;
}

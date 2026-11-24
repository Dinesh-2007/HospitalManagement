import {
  fromBase64Url,
  getSigningSecret,
  importHmacKey,
  toBase64Url,
} from "@/lib/auth/crypto";

const EXPIRY_SECONDS = 60 * 60 * 24; // 24 hours

export const SUPER_ADMIN_COOKIE = "super_admin_session";

function base64urlEncodeString(str: string): string {
  return toBase64Url(new TextEncoder().encode(str));
}

function base64urlDecodeString(str: string): string {
  return new TextDecoder().decode(fromBase64Url(str));
}

async function hmacSign(data: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret);
  const sigBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data),
  );
  return toBase64Url(new Uint8Array(sigBuffer));
}

async function hmacVerify(
  data: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(signature);
    const sigCopy = new Uint8Array(sigBytes.length);
    sigCopy.set(sigBytes);
    return await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigCopy.buffer,
      new TextEncoder().encode(data),
    );
  } catch {
    return false;
  }
}

export type PermissionPayload = {
  sub: string;
  /** Allowed page keys; `["*"]` grants full access. */
  pages: string[];
  iat: number;
  exp: number;
};

export type TenantGatesPayload = PermissionPayload;

export async function signPermissionJWT(
  payload: Omit<PermissionPayload, "iat" | "exp">,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: PermissionPayload = {
    ...payload,
    iat: now,
    exp: now + EXPIRY_SECONDS,
  };

  const header = base64urlEncodeString(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64urlEncodeString(JSON.stringify(fullPayload));
  const signature = await hmacSign(`${header}.${body}`, getSigningSecret());
  return `${header}.${body}.${signature}`;
}

export async function verifyPermissionJWT(
  token: string | undefined | null,
): Promise<PermissionPayload | null> {
  if (!token || typeof token !== "string") return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;
    const valid = await hmacVerify(`${header}.${body}`, signature, getSigningSecret());
    if (!valid) return null;

    const payload = JSON.parse(base64urlDecodeString(body)) as PermissionPayload;
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.pages)) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp < now) return null;

    return payload;
  } catch {
    return null;
  }
}

/**
 * Checks whether a normalized path (e.g. "/masters/clinical-masters/symptoms")
 * is permitted by the JWT payload (exact, descendant, or ancestor prefix match).
 */
export function isPathPermitted(
  payload: PermissionPayload,
  normalizedPath: string,
): boolean {
  if (payload.pages.length === 1 && payload.pages[0] === "*") {
    return true;
  }

  for (const allowed of payload.pages) {
    if (normalizedPath === allowed) return true;
    if (normalizedPath.startsWith(`${allowed}/`)) return true;
    if (allowed.startsWith(`${normalizedPath}/`)) return true;
  }

  return false;
}

export function permsCookieName(hname: string): string {
  return `perms_${hname.replace(/[^a-zA-Z0-9]/g, "_")}`;
}

export function tenantGatesCookieName(hname: string): string {
  return `tgates_${hname.replace(/[^a-zA-Z0-9]/g, "_")}`;
}

export async function signTenantGatesJWT(
  siteName: string,
  pageKeys: string[],
): Promise<string> {
  return signPermissionJWT({
    sub: siteName,
    pages: pageKeys.length === 0 ? ["*"] : pageKeys,
  });
}

export async function signSuperAdminJWT(username: string): Promise<string> {
  return signPermissionJWT({ sub: username, pages: ["__super_admin__"] });
}

export async function verifySuperAdminJWT(
  token: string | undefined | null,
): Promise<string | null> {
  const payload = await verifyPermissionJWT(token);
  if (!payload) return null;
  if (!payload.pages.includes("__super_admin__")) return null;
  return payload.sub;
}

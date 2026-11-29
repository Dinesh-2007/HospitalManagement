import {
  fromBase64Url,
  getSigningSecret,
  importHmacKey,
  toBase64Url,
} from "@/lib/auth/crypto";

export const STAFF_JWT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days (matches session TTL)
export const SUPER_ADMIN_JWT_TTL_SECONDS = 60 * 60 * 8; // 8 hours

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

export type JwtKind = "perms" | "tgates" | "super_admin";

export type PermissionPayload = {
  kind: JwtKind;
  sub: string;
  hname?: string;
  /** Allowed page keys; `["*"]` grants full access. */
  pages: string[];
  iat: number;
  exp: number;
};

export type TenantGatesPayload = PermissionPayload;

export async function signPermissionJWT(
  payload: Omit<PermissionPayload, "iat" | "exp">,
  ttlSeconds = STAFF_JWT_TTL_SECONDS,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: PermissionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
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
    if (
      !payload ||
      typeof payload !== "object" ||
      typeof payload.kind !== "string" ||
      typeof payload.sub !== "string" ||
      !Array.isArray(payload.pages)
    ) {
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
  if (payload.pages.includes("*")) {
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

export async function signUserPermissionsJWT(
  hname: string,
  username: string,
  pages: string[],
): Promise<string> {
  return signPermissionJWT(
    {
      kind: "perms",
      sub: username,
      hname: hname.trim().toLowerCase(),
      pages,
    },
    STAFF_JWT_TTL_SECONDS,
  );
}

export function validateUserPermissionsPayload(
  payload: PermissionPayload | null,
  expectedHname: string,
  expectedUsername: string,
): PermissionPayload | null {
  if (!payload || payload.kind !== "perms") return null;
  if (payload.hname !== expectedHname.trim().toLowerCase()) return null;
  if (payload.sub !== expectedUsername) return null;
  return payload;
}

export async function verifyUserPermissionsJWT(
  token: string | undefined | null,
  expectedHname: string,
  expectedUsername: string,
): Promise<PermissionPayload | null> {
  const payload = await verifyPermissionJWT(token);
  return validateUserPermissionsPayload(payload, expectedHname, expectedUsername);
}

export async function signTenantGatesJWT(
  siteName: string,
  pageKeys: string[],
): Promise<string> {
  return signPermissionJWT(
    {
      kind: "tgates",
      sub: siteName,
      hname: siteName.trim().toLowerCase(),
      pages: pageKeys.length === 0 ? ["*"] : pageKeys,
    },
    STAFF_JWT_TTL_SECONDS,
  );
}

export async function verifyTenantGatesJWT(
  token: string | undefined | null,
  expectedHname: string,
): Promise<PermissionPayload | null> {
  const payload = await verifyPermissionJWT(token);
  if (!payload || payload.kind !== "tgates") return null;
  if (payload.hname !== expectedHname.trim().toLowerCase()) return null;
  return payload;
}

export async function signSuperAdminJWT(username: string): Promise<string> {
  return signPermissionJWT(
    {
      kind: "super_admin",
      sub: username,
      pages: ["__super_admin__"],
    },
    SUPER_ADMIN_JWT_TTL_SECONDS,
  );
}

export async function verifySuperAdminJWT(
  token: string | undefined | null,
): Promise<string | null> {
  const payload = await verifyPermissionJWT(token);
  if (!payload || payload.kind !== "super_admin") return null;
  if (!payload.pages.includes("__super_admin__")) return null;
  return payload.sub;
}

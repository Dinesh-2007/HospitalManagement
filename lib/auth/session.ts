import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  fromBase64Url,
  getSigningSecret,
  importHmacKey,
  toBase64Url,
} from "@/lib/auth/crypto";
import { SUPER_ADMIN_COOKIE, verifySuperAdminJWT } from "@/lib/auth/jwt";
import { resolveUserPermissions } from "@/lib/services/rbac.service";
import {
  getTenantFeatureGates,
  isTenantEnabled,
} from "@/lib/services/super-admin.service";

export type SessionKind = "staff" | "patient";

export type StaffSessionPayload = {
  kind: "staff";
  username: string;
  hname: string;
  role: string;
  exp: number;
};

export type PatientSessionPayload = {
  kind: "patient";
  patientId: string;
  phone: string;
  name: string;
  hname: string;
  exp: number;
};

export type SessionPayload = StaffSessionPayload | PatientSessionPayload;

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function getAuthCookieName(hname: string): string {
  return `auth_${hname.replace(/[^a-zA-Z0-9]/g, "_")}`;
}

export function getPatientAuthCookieName(hname: string): string {
  return `patient_auth_${hname.replace(/[^a-zA-Z0-9]/g, "_")}`;
}

export function getSessionCookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_SECONDS,
  };
}

async function signPayload(payload: SessionPayload): Promise<string> {
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await importHmacKey(getSigningSecret());
  const sigBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payloadB64),
  );
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer));
  return `${payloadB64}.${sigB64}`;
}

export async function createStaffSessionToken(input: {
  username: string;
  hname: string;
  role: string;
}): Promise<string> {
  return signPayload({
    kind: "staff",
    username: input.username,
    hname: input.hname,
    role: input.role || "User",
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  });
}

export async function createPatientSessionToken(input: {
  patientId: string;
  phone: string;
  name: string;
  hname: string;
}): Promise<string> {
  return signPayload({
    kind: "patient",
    patientId: input.patientId,
    phone: input.phone,
    name: input.name,
    hname: input.hname,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  });
}

export async function verifySessionToken(
  token: string | undefined | null,
  expectedHname?: string,
  expectedKind?: SessionKind,
): Promise<SessionPayload | null> {
  if (!token || typeof token !== "string") {
    return null;
  }

  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex === token.length - 1) {
    return null;
  }

  const payloadB64 = token.slice(0, dotIndex);
  const sigB64 = token.slice(dotIndex + 1);

  try {
    const encoder = new TextEncoder();
    const key = await importHmacKey(getSigningSecret());
    const sigBytes = fromBase64Url(sigB64);
    const sigCopy = new Uint8Array(sigBytes.length);
    sigCopy.set(sigBytes);
    const isValid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigCopy.buffer,
      encoder.encode(payloadB64),
    );
    if (!isValid) {
      return null;
    }

    const decoded = new TextDecoder().decode(fromBase64Url(payloadB64));
    const parsed = JSON.parse(decoded) as SessionPayload;

    if (!parsed || typeof parsed !== "object" || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (expectedKind && parsed.kind !== expectedKind) {
      return null;
    }
    if (
      expectedHname &&
      parsed.hname.trim().toLowerCase() !== expectedHname.trim().toLowerCase()
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export async function getStaffSession(
  hname: string,
): Promise<StaffSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(getAuthCookieName(hname))?.value;
  const verified = await verifySessionToken(token, hname, "staff");
  return verified?.kind === "staff" ? verified : null;
}

export async function getPatientSession(
  hname: string,
): Promise<PatientSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(getPatientAuthCookieName(hname))?.value;
  const verified = await verifySessionToken(token, hname, "patient");
  return verified?.kind === "patient" ? verified : null;
}

export async function requireTenantEnabled(
  hname: string,
): Promise<NextResponse | null> {
  const enabled = await isTenantEnabled(hname);
  if (!enabled) {
    return NextResponse.json(
      { error: "This account has been suspended. Please contact support." },
      { status: 403 },
    );
  }
  return null;
}

export async function requireStaffAuth(
  hname: string,
): Promise<{ session: StaffSessionPayload } | { response: NextResponse }> {
  const session = await getStaffSession(hname);
  if (!session) {
    return {
      response: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 },
      ),
    };
  }
  const suspended = await requireTenantEnabled(hname);
  if (suspended) {
    return { response: suspended };
  }
  return { session };
}

function matchesAnyPrefix(
  grantedKeys: string[],
  requiredPrefixes: string[],
): boolean {
  if (grantedKeys.includes("*")) return true;
  for (const granted of grantedKeys) {
    for (const prefix of requiredPrefixes) {
      if (
        granted === prefix ||
        granted.startsWith(`${prefix}/`) ||
        prefix.startsWith(`${granted}/`)
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function requireStaffModuleAccess(
  hname: string,
  allowedPrefixes: string[],
): Promise<{ session: StaffSessionPayload } | { response: NextResponse }> {
  const auth = await requireStaffAuth(hname);
  if ("response" in auth) return auth;

  const [gates, info] = await Promise.all([
    getTenantFeatureGates(hname),
    resolveUserPermissions(hname, auth.session.username),
  ]);

  if (gates.length > 0 && !matchesAnyPrefix(gates, allowedPrefixes)) {
    return {
      response: NextResponse.json(
        { error: "This feature is not enabled for your account." },
        { status: 403 },
      ),
    };
  }

  if (!info.isAdmin && !matchesAnyPrefix(info.allowedPages, allowedPrefixes)) {
    return {
      response: NextResponse.json(
        { error: "You do not have permission to access this module." },
        { status: 403 },
      ),
    };
  }

  return auth;
}

export async function requireStaffOrPatientAuth(
  hname: string,
): Promise<
  | { session: StaffSessionPayload | PatientSessionPayload }
  | { response: NextResponse }
> {
  const staffSession = await getStaffSession(hname);
  if (staffSession) {
    const suspended = await requireTenantEnabled(hname);
    if (suspended) return { response: suspended };
    return { session: staffSession };
  }
  const patientSession = await getPatientSession(hname);
  if (patientSession) {
    const suspended = await requireTenantEnabled(hname);
    if (suspended) return { response: suspended };
    return { session: patientSession };
  }
  return {
    response: NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    ),
  };
}

export async function getSuperAdminSession(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  return verifySuperAdminJWT(token);
}

export async function requireSuperAdminAuth(): Promise<
  { username: string } | { response: NextResponse }
> {
  const username = await getSuperAdminSession();
  if (!username) {
    return {
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { username };
}

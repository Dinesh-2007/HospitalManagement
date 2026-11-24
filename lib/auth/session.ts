import { cookies } from "next/headers";
import { NextResponse } from "next/server";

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
const DEV_FALLBACK_SECRET = "hsms-dev-insecure-fallback-secret-change-me";

declare global {
  var __hsmsEphemeralSecret: string | undefined;
  var __hsmsSecretWarned: boolean | undefined;
}

function getSigningSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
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

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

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
  return { session };
}

export async function requireStaffOrPatientAuth(
  hname: string,
): Promise<
  | { session: StaffSessionPayload | PatientSessionPayload }
  | { response: NextResponse }
> {
  const staffSession = await getStaffSession(hname);
  if (staffSession) {
    return { session: staffSession };
  }
  const patientSession = await getPatientSession(hname);
  if (patientSession) {
    return { session: patientSession };
  }
  return {
    response: NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    ),
  };
}

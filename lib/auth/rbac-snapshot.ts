import { cookies } from "next/headers";
import {
  permsCookieName,
  tenantGatesCookieName,
  verifyTenantGatesJWT,
  verifyUserPermissionsJWT,
} from "@/lib/auth/jwt";
import { getAuthCookieName, verifySessionToken } from "@/lib/auth/session";

export type RBACSnapshot = {
  hname: string;
  username: string;
  role: string;
  isAdmin: boolean;
  allowedPages: string[];
  tenantFeatureGates: string[];
};

/**
 * Reads and verifies the HMAC-signed session, permission, and tenant-gate
 * cookies directly from the incoming request without hitting PostgreSQL.
 */
export async function getServerRBACSnapshot(
  hname: string,
): Promise<RBACSnapshot | null> {
  const cleanHname = hname.trim();
  if (!cleanHname) return null;

  const cookieStore = await cookies();
  const staffToken = cookieStore.get(getAuthCookieName(cleanHname))?.value;
  const staffSession = await verifySessionToken(staffToken, cleanHname, "staff");
  if (!staffSession || staffSession.kind !== "staff") {
    return null;
  }

  const permsToken = cookieStore.get(permsCookieName(cleanHname))?.value;
  const gatesToken = cookieStore.get(tenantGatesCookieName(cleanHname))?.value;

  const [permPayload, gatePayload] = await Promise.all([
    verifyUserPermissionsJWT(permsToken, cleanHname, staffSession.username),
    verifyTenantGatesJWT(gatesToken, cleanHname),
  ]);

  if (!permPayload) {
    return null;
  }

  const isAdmin =
    permPayload.pages.includes("*") ||
    staffSession.role.toLowerCase() === "admin";

  const tenantFeatureGates =
    gatePayload && !gatePayload.pages.includes("*") ? gatePayload.pages : [];

  return {
    hname: cleanHname,
    username: staffSession.username,
    role: staffSession.role,
    isAdmin,
    allowedPages: permPayload.pages,
    tenantFeatureGates,
  };
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import {
  permsCookieName,
  signTenantGatesJWT,
  signUserPermissionsJWT,
  tenantGatesCookieName,
} from "@/lib/auth/jwt";
import {
  createStaffSessionToken,
  getAuthCookieName,
  getSessionCookieOptions,
  getStaffSession,
} from "@/lib/auth/session";
import { PAGE_REGISTRY } from "@/lib/page-registry";
import {
  invalidateUserPermissionsCache,
  resolvePermissionsForUser,
  resolveUserPermissions,
} from "@/lib/services/rbac.service";
import {
  getTenantFeatureGates,
  isTenantEnabled,
} from "@/lib/services/super-admin.service";
import { authenticateStaffUser } from "@/lib/services/users.service";

function pathMatchesList(path: string, allowed: string[]): boolean {
  if (allowed.includes("*")) return true;
  return allowed.some(
    (entry) =>
      path === entry ||
      path.startsWith(`${entry}/`) ||
      entry.startsWith(`${path}/`),
  );
}

function resolveLandingPath(
  allowedPages: string[],
  featureGateKeys: string[],
  isAdmin: boolean,
): string {
  if (isAdmin) {
    return "/dashboard";
  }

  const isGateAllowed = (path: string) =>
    featureGateKeys.length === 0 || pathMatchesList(path, featureGateKeys);
  const isUserAllowed = (path: string) =>
    isAdmin || pathMatchesList(path, allowedPages);

  if (isGateAllowed("/masters") && isUserAllowed("/masters")) {
    return "/masters";
  }

  for (const page of PAGE_REGISTRY) {
    if (page.isAdminOnly) continue;
    if (isGateAllowed(page.key) && isUserAllowed(page.key)) {
      return page.key;
    }
  }

  if (isAdmin) {
    return "/settings";
  }

  return "/access-denied";
}

export async function loginAction(formData: FormData) {
  const hname = String(formData.get("hname") ?? "");
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  const rate = checkRateLimit(
    `staff:${hname.trim().toLowerCase()}:${username.trim().toLowerCase()}`,
    { limit: 10, windowMs: 15 * 60 * 1000 },
  );
  if (!rate.allowed) {
    throw new Error("Too many login attempts. Please try again later.");
  }

  const user = await authenticateStaffUser(hname, username, password);
  const trimmedHname = hname.trim();

  const [token, { isAdmin, allowedPages }, featureGateKeys] = await Promise.all([
    createStaffSessionToken({
      username: user.username,
      hname: trimmedHname,
      role: user.role,
    }),
    resolvePermissionsForUser(trimmedHname, user),
    getTenantFeatureGates(trimmedHname),
  ]);

  const [permJWT, tenantGatesJWT] = await Promise.all([
    signUserPermissionsJWT(trimmedHname, user.username, allowedPages),
    signTenantGatesJWT(trimmedHname, featureGateKeys),
  ]);

  const cookieOpts = getSessionCookieOptions();
  const cookieStore = await cookies();
  cookieStore.set(getAuthCookieName(trimmedHname), token, cookieOpts);
  cookieStore.set(permsCookieName(trimmedHname), permJWT, cookieOpts);
  cookieStore.set(tenantGatesCookieName(trimmedHname), tenantGatesJWT, cookieOpts);

  const landingPath = resolveLandingPath(allowedPages, featureGateKeys, isAdmin);
  redirect(`/${encodeURIComponent(trimmedHname)}${landingPath}`);
}

export async function logoutAction(hname: string) {
  const cookieStore = await cookies();
  cookieStore.delete(getAuthCookieName(hname));
  cookieStore.delete(permsCookieName(hname));
  cookieStore.delete(tenantGatesCookieName(hname));
}

export async function refreshPermissionsAction(hname: string): Promise<void> {
  const session = await getStaffSession(hname);
  if (!session) {
    throw new Error("Unauthorized");
  }
  if (!(await isTenantEnabled(hname))) {
    throw new Error("Account suspended");
  }

  invalidateUserPermissionsCache(hname, session.username);
  const [{ allowedPages }, featureGateKeys] = await Promise.all([
    resolveUserPermissions(hname, session.username),
    getTenantFeatureGates(hname),
  ]);

  const [permJWT, tenantGatesJWT] = await Promise.all([
    signUserPermissionsJWT(hname, session.username, allowedPages),
    signTenantGatesJWT(hname, featureGateKeys),
  ]);

  const cookieOpts = getSessionCookieOptions();
  const cookieStore = await cookies();
  cookieStore.set(permsCookieName(hname), permJWT, cookieOpts);
  cookieStore.set(tenantGatesCookieName(hname), tenantGatesJWT, cookieOpts);
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  permsCookieName,
  signPermissionJWT,
  signTenantGatesJWT,
  tenantGatesCookieName,
} from "@/lib/auth/jwt";
import {
  createStaffSessionToken,
  getAuthCookieName,
  getSessionCookieOptions,
} from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/services/rbac.service";
import { getTenantFeatureGates } from "@/lib/services/super-admin.service";
import { authenticateStaffUser } from "@/lib/services/users.service";

export async function loginAction(formData: FormData) {
  const hname = String(formData.get("hname") ?? "");
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  const user = await authenticateStaffUser(hname, username, password);
  const trimmedHname = hname.trim();

  const [token, { allowedPages }, featureGateKeys] = await Promise.all([
    createStaffSessionToken({
      username: user.username,
      hname: trimmedHname,
      role: user.role,
    }),
    resolveUserPermissions(trimmedHname, user.username),
    getTenantFeatureGates(trimmedHname),
  ]);

  const [permJWT, tenantGatesJWT] = await Promise.all([
    signPermissionJWT({ sub: user.username, pages: allowedPages }),
    signTenantGatesJWT(trimmedHname, featureGateKeys),
  ]);

  const cookieOpts = getSessionCookieOptions();
  const cookieStore = await cookies();
  cookieStore.set(getAuthCookieName(trimmedHname), token, cookieOpts);
  cookieStore.set(permsCookieName(trimmedHname), permJWT, cookieOpts);
  cookieStore.set(tenantGatesCookieName(trimmedHname), tenantGatesJWT, cookieOpts);

  redirect(`/${encodeURIComponent(trimmedHname)}/masters`);
}

export async function logoutAction(hname: string) {
  const cookieStore = await cookies();
  cookieStore.delete(getAuthCookieName(hname));
  cookieStore.delete(permsCookieName(hname));
  cookieStore.delete(tenantGatesCookieName(hname));
}

export async function refreshPermissionsAction(
  hname: string,
  username: string,
): Promise<void> {
  const { allowedPages } = await resolveUserPermissions(hname, username);
  const permJWT = await signPermissionJWT({ sub: username, pages: allowedPages });
  const cookieStore = await cookies();
  cookieStore.set(permsCookieName(hname), permJWT, getSessionCookieOptions());
}

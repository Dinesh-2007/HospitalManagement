import { NextResponse } from "next/server";
import {
  permsCookieName,
  signTenantGatesJWT,
  signUserPermissionsJWT,
  tenantGatesCookieName,
} from "@/lib/auth/jwt";
import { getSessionCookieOptions, requireStaffAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  invalidateUserPermissionsCache,
  resolveUserPermissions,
} from "@/lib/services/rbac.service";
import { getTenantFeatureGates } from "@/lib/services/super-admin.service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffAuth(hname);
    if ("response" in auth) return auth.response;

    invalidateUserPermissionsCache(hname, auth.session.username);
    const [info, tenantFeatureGates] = await Promise.all([
      resolveUserPermissions(hname, auth.session.username),
      getTenantFeatureGates(hname),
    ]);

    const [permJWT, tenantGatesJWT] = await Promise.all([
      signUserPermissionsJWT(hname, auth.session.username, info.allowedPages),
      signTenantGatesJWT(hname, tenantFeatureGates),
    ]);

    const response = NextResponse.json({
      username: auth.session.username,
      role: auth.session.role,
      isAdmin: info.isAdmin,
      allowedPages: info.allowedPages,
      tenantFeatureGates,
    });

    const cookieOpts = getSessionCookieOptions();
    response.cookies.set(permsCookieName(hname), permJWT, cookieOpts);
    response.cookies.set(tenantGatesCookieName(hname), tenantGatesJWT, cookieOpts);

    return response;
  } catch (error) {
    return handleApiError(error, "my-permissions GET", "Failed to load permissions");
  }
}

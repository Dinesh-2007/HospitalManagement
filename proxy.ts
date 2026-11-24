import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  isPathPermitted,
  permsCookieName,
  SUPER_ADMIN_COOKIE,
  tenantGatesCookieName,
  verifyPermissionJWT,
  verifySuperAdminJWT,
} from "@/lib/auth/jwt";
import {
  getAuthCookieName,
  getPatientAuthCookieName,
  verifySessionToken,
} from "@/lib/auth/session";

const PUBLIC_TENANT_ROUTES = new Set([
  "book-appointment",
  "patient-login",
  "patient-dashboard",
  "patient-book-appointment",
  "access-denied",
  "feature-unavailable",
]);

const PATIENT_PORTAL_ROUTES = new Set([
  "patient-appointments",
  "patient-profile",
  "manage-family",
]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.includes(".") ||
    pathname.startsWith("/api") ||
    pathname === "/" ||
    pathname === "/create-account"
  ) {
    return NextResponse.next();
  }

  // Super Admin routes
  if (pathname === "/SuperAdmin" || pathname.startsWith("/SuperAdmin/")) {
    if (pathname === "/SuperAdmin/login") {
      return NextResponse.next();
    }
    const token = request.cookies.get(SUPER_ADMIN_COOKIE)?.value;
    const username = await verifySuperAdminJWT(token);
    if (!username) {
      return NextResponse.redirect(new URL("/SuperAdmin/login", request.url));
    }
    return NextResponse.next();
  }

  const parts = pathname.split("/").filter(Boolean);
  if (parts.length > 1) {
    const subRoute = parts[1];
    if (PUBLIC_TENANT_ROUTES.has(subRoute)) {
      return NextResponse.next();
    }

    const hname = decodeURIComponent(parts[0]);
    const subPath = `/${parts.slice(1).join("/")}`;
    const staffToken = request.cookies.get(getAuthCookieName(hname))?.value;
    const staffSession = await verifySessionToken(staffToken, hname, "staff");

    if (staffSession) {
      const permsCookieKey = permsCookieName(hname);
      const permsCookie = request.cookies.get(permsCookieKey)?.value;
      const permPayload = await verifyPermissionJWT(permsCookie);

      if (!permPayload) {
        const loginUrl = new URL(`/${encodeURIComponent(hname)}`, request.url);
        loginUrl.searchParams.set("reason", "session_expired");
        const response = NextResponse.redirect(loginUrl);
        response.cookies.delete(getAuthCookieName(hname));
        if (permsCookie) response.cookies.delete(permsCookieKey);
        return response;
      }

      const isCoreAdminPage =
        subPath === "/manage-users" ||
        subPath.startsWith("/manage-users/") ||
        subPath === "/settings" ||
        subPath.startsWith("/settings/");

      if (!isCoreAdminPage) {
        const tenantGatesCookie = request.cookies.get(
          tenantGatesCookieName(hname),
        )?.value;
        if (tenantGatesCookie) {
          const gatePayload = await verifyPermissionJWT(tenantGatesCookie);
          if (gatePayload) {
            const isFullAccess =
              gatePayload.pages.length === 1 && gatePayload.pages[0] === "*";
            if (!isFullAccess && !isPathPermitted(gatePayload, subPath)) {
              const unavailableUrl = new URL(
                `/${encodeURIComponent(hname)}/feature-unavailable`,
                request.url,
              );
              unavailableUrl.searchParams.set("path", subPath);
              return NextResponse.redirect(unavailableUrl);
            }
          }
        }
      }

      if (isCoreAdminPage) {
        if (!permPayload.pages.includes("*")) {
          const deniedUrl = new URL(
            `/${encodeURIComponent(hname)}/access-denied`,
            request.url,
          );
          deniedUrl.searchParams.set("path", subPath);
          return NextResponse.redirect(deniedUrl);
        }
      } else if (!isPathPermitted(permPayload, subPath)) {
        const deniedUrl = new URL(
          `/${encodeURIComponent(hname)}/access-denied`,
          request.url,
        );
        deniedUrl.searchParams.set("path", subPath);
        return NextResponse.redirect(deniedUrl);
      }

      return NextResponse.next();
    }

    if (PATIENT_PORTAL_ROUTES.has(subRoute)) {
      const patientToken = request.cookies.get(
        getPatientAuthCookieName(hname),
      )?.value;
      const patientSession = await verifySessionToken(
        patientToken,
        hname,
        "patient",
      );
      if (patientSession) {
        return NextResponse.next();
      }
      return NextResponse.redirect(
        new URL(`/${encodeURIComponent(hname)}/patient-login`, request.url),
      );
    }

    const response = NextResponse.redirect(
      new URL(`/${encodeURIComponent(hname)}`, request.url),
    );
    if (staffToken) {
      response.cookies.delete(getAuthCookieName(hname));
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico).*)",
  ],
};

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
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

  const parts = pathname.split("/").filter(Boolean);
  if (parts.length > 1) {
    const subRoute = parts[1];
    if (PUBLIC_TENANT_ROUTES.has(subRoute)) {
      return NextResponse.next();
    }

    const hname = decodeURIComponent(parts[0]);
    const staffToken = request.cookies.get(getAuthCookieName(hname))?.value;
    const staffSession = await verifySessionToken(staffToken, hname, "staff");

    if (staffSession) {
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

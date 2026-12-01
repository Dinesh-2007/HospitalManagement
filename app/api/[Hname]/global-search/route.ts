import { NextResponse } from "next/server";
import { requireStaffAuth } from "@/lib/auth/session";
import { getServerRBACSnapshot } from "@/lib/auth/rbac-snapshot";
import { handleApiError } from "@/lib/api/response";
import { searchGlobalRecords } from "@/lib/services/global-search.service";

export const runtime = "nodejs";

function matchesPermissionKey(pageKey: string, allowedList: string[]): boolean {
  if (allowedList.includes("*")) return true;
  return allowedList.some(
    (allowed) =>
      allowed === pageKey ||
      pageKey.startsWith(`${allowed}/`) ||
      allowed.startsWith(`${pageKey}/`),
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffAuth(hname);
    if ("response" in auth) return auth.response;

    const snapshot = await getServerRBACSnapshot(hname);
    const isAdmin =
      snapshot?.isAdmin ?? auth.session.role.toLowerCase() === "admin";
    const allowedPages = snapshot?.allowedPages ?? [];
    const tenantGates = snapshot?.tenantFeatureGates ?? [];

    const canAccess = (pageKey: string): boolean => {
      if (
        tenantGates.length > 0 &&
        !matchesPermissionKey(pageKey, tenantGates)
      ) {
        return false;
      }
      if (isAdmin) return true;
      return matchesPermissionKey(pageKey, allowedPages);
    };

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? "";
    const results = await searchGlobalRecords(hname, q, { isAdmin, canAccess });
    return NextResponse.json(results);
  } catch (error) {
    return handleApiError(error, "global-search GET", "Global search failed.");
  }
}

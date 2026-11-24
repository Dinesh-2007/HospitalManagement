import { NextResponse } from "next/server";
import { requireStaffAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { resolveUserPermissions } from "@/lib/services/rbac.service";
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

    const [info, tenantFeatureGates] = await Promise.all([
      resolveUserPermissions(hname, auth.session.username),
      getTenantFeatureGates(hname),
    ]);

    return NextResponse.json({
      isAdmin: info.isAdmin,
      allowedPages: info.allowedPages,
      tenantFeatureGates,
    });
  } catch (error) {
    return handleApiError(error, "my-permissions GET", "Failed to load permissions");
  }
}

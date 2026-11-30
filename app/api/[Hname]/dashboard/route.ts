import { NextResponse } from "next/server";
import { requireTenantAdminAuth } from "@/lib/auth/admin";
import { handleApiError } from "@/lib/api/response";
import { getAdminDashboardData } from "@/lib/services/dashboard.service";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const data = await getAdminDashboardData(hname, {
      username: auth.session.username,
      role: auth.session.role,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "dashboard GET",
      "Failed to load admin dashboard.",
    );
  }
}

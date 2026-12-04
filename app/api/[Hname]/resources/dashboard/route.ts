import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { getResourceDashboardData } from "@/lib/services/resource-management.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/resource-management/dashboard",
      "/bed-management/care-plan",
      "/bed-management/allocation",
      "/checkin",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const deptRaw = searchParams.get("departmentId");
    const catRaw = searchParams.get("categoryId");
    const shiftRaw = searchParams.get("shiftId");

    const data = await getResourceDashboardData(hname, {
      date,
      departmentId: deptRaw ? Number(deptRaw) : null,
      categoryId: catRaw ? Number(catRaw) : null,
      shiftId: shiftRaw ? Number(shiftRaw) : null,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "resources dashboard GET",
      "Failed to load resource dashboard.",
    );
  }
}

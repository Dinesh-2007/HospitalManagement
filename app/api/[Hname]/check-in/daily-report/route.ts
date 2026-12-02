import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { getDailyClosingReport } from "@/lib/services/reception-dashboard.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/billing/consultation-billing",
      "/bed-management/reports",
      "/settings",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const department = searchParams.get("department");
    const doctor = searchParams.get("doctor");

    const data = await getDailyClosingReport(hname, {
      fromDate,
      toDate,
      department,
      doctor,
      generatedBy: auth.session.username,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "check-in daily-report GET",
      "Failed to load daily closing and collection report.",
    );
  }
}

import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  getResourceReportData,
  type ResourceReportType,
} from "@/lib/services/resource-management.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/resource-management/reports",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const reportType = (searchParams.get("reportType") || "daily-duty") as ResourceReportType;
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const deptRaw = searchParams.get("departmentId");
    const catRaw = searchParams.get("categoryId");
    const staffRaw = searchParams.get("staffId");
    const shiftRaw = searchParams.get("shiftId");
    const includeDrafts = searchParams.get("includeDrafts") === "true";

    const data = await getResourceReportData(hname, {
      reportType,
      fromDate,
      toDate,
      departmentId: deptRaw ? Number(deptRaw) : null,
      categoryId: catRaw ? Number(catRaw) : null,
      staffId: staffRaw ? Number(staffRaw) : null,
      shiftId: shiftRaw ? Number(shiftRaw) : null,
      includeDrafts,
      generatedBy: auth.session.username,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error, "resources reports GET", "Failed to load resource report.");
  }
}

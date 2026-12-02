import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { getReceptionDashboardData } from "@/lib/services/reception-dashboard.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/checkin",
      "/queue-management/out-patient",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const thresholdRaw = Number(searchParams.get("waitingThresholdMinutes") ?? 30);
    const waitingThresholdMinutes =
      Number.isFinite(thresholdRaw) && thresholdRaw > 0 ? thresholdRaw : 30;

    const data = await getReceptionDashboardData(hname, {
      date,
      waitingThresholdMinutes,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "check-in dashboard GET",
      "Failed to load reception dashboard data.",
    );
  }
}

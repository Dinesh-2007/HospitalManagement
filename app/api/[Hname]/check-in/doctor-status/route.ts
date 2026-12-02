import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  updateDoctorOperationalStatus,
  type ManualDoctorOverrideStatus,
} from "@/lib/services/reception-dashboard.service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/checkin",
      "/queue-management/out-patient",
      "/settings",
    ]);
    if ("response" in auth) return auth.response;

    const body = (await request.json()) as {
      doctorName?: string;
      doctorCode?: string;
      status?: ManualDoctorOverrideStatus;
      reason?: string;
      effectiveDate?: string;
    };

    const result = await updateDoctorOperationalStatus(hname, {
      doctorName: String(body.doctorName ?? ""),
      doctorCode: body.doctorCode,
      status: (body.status ?? "Available") as ManualDoctorOverrideStatus,
      reason: body.reason,
      effectiveDate: body.effectiveDate,
      actorUsername: auth.session.username,
      actorName: auth.session.username,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "check-in doctor-status POST",
      "Failed to update doctor operational status.",
    );
  }
}

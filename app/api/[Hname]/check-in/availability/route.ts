import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { getDepartmentDoctorAvailability } from "@/lib/services/checkin.service";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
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

    const data = await getDepartmentDoctorAvailability(hname);
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "check-in availability GET",
      "Failed to load department and doctor availability.",
    );
  }
}

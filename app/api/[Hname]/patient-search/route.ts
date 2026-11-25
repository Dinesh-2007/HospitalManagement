import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { searchPatients } from "@/lib/services/patients.service";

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
      "/patient-registration",
      "/patient-vitals",
      "/doctor-consultation",
      "/pharmacy-dispensing",
      "/billing",
      "/bed-management",
      "/records",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? "";
    const rows = await searchPatients(hname, q);
    return NextResponse.json({ rows });
  } catch (error) {
    return handleApiError(error, "patient-search GET", "Search failed.");
  }
}

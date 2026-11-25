import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { getPatientRecords } from "@/lib/services/patients.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/records",
      "/doctor-consultation",
      "/doctor-schedule",
      "/patient-history",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const data = await getPatientRecords(hname, {
      page: Number(searchParams.get("page") ?? 1),
      pageSize: Number(searchParams.get("pageSize") ?? 10),
      doctor: searchParams.get("doctor") ?? "",
      department: searchParams.get("department") ?? "",
      search: searchParams.get("search") ?? "",
      patientName: searchParams.get("patientName") ?? "",
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "patient-records GET",
      "Failed to fetch patient records.",
    );
  }
}

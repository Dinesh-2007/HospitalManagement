import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { getVitalsData, saveVitals } from "@/lib/services/vitals.service";
import { parseBody } from "@/lib/validation/parse";
import { vitalsSaveSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/patient-vitals",
      "/doctor-consultation",
      "/bed-management/care-plan",
      "/records",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const includePendingVitals =
      searchParams.get("includePendingVitals") === "true" ||
      searchParams.get("includePendingVitals") === "1";
    const rows = await getVitalsData(
      hname,
      searchParams.get("date"),
      searchParams.get("doctor") ?? "",
      { includePendingVitals },
    );
    return NextResponse.json({ rows });
  } catch (error) {
    return handleApiError(error, "vitals GET", "Failed to load vitals.", 400);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/patient-vitals",
      "/doctor-consultation",
      "/bed-management/care-plan",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(vitalsSaveSchema, await request.json());
    const result = await saveVitals(hname, body);
    return NextResponse.json(result, { status: result.updated ? 200 : 201 });
  } catch (error) {
    return handleApiError(error, "vitals POST", "Failed to save vitals.", 400);
  }
}

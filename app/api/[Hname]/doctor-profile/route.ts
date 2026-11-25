import { NextResponse } from "next/server";
import {
  requireStaffModuleAccess,
  requireTenantEnabled,
} from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  getDoctorProfile,
  upsertDoctorProfile,
} from "@/lib/services/doctor-profile.service";
import { parseBody } from "@/lib/validation/parse";
import { doctorProfileUpsertSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const suspended = await requireTenantEnabled(hname);
    if (suspended) return suspended;

    const { searchParams } = new URL(request.url);
    const row = await getDoctorProfile(hname, {
      username: searchParams.get("username") ?? "",
      doctorId: searchParams.get("doctorId") ?? "",
      doctorCode: searchParams.get("doctorCode") ?? "",
      doctorName: searchParams.get("doctorName") ?? "",
    });
    return NextResponse.json({ row });
  } catch (error) {
    return handleApiError(
      error,
      "doctor-profile GET",
      "Failed to load profile.",
      400,
    );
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
      "/doctor-consultation",
      "/doctor-schedule",
      "/masters/consultant-doctor-management",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(doctorProfileUpsertSchema, await request.json());
    await upsertDoctorProfile(hname, body);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "doctor-profile POST",
      "Failed to save profile.",
      400,
    );
  }
}

import { NextResponse } from "next/server";
import {
  requireStaffModuleAccess,
  requireTenantEnabled,
} from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  createConsultationFee,
  getConsultationFeeDoctors,
  listConsultationFees,
  resolveConsultationFee,
  toggleConsultationFeeStatus,
  updateConsultationFee,
} from "@/lib/services/consultation-fee.service";
import { parseBody } from "@/lib/validation/parse";
import {
  consultationFeeCreateSchema,
  consultationFeePatchSchema,
  consultationFeeUpdateSchema,
} from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const { searchParams } = new URL(request.url);
    const action = searchParams.get("action");

    // Appointment booking / patient lookup can resolve fees when tenant is active
    if (action === "resolve") {
      const suspended = await requireTenantEnabled(hname);
      if (suspended) return suspended;

      const resolved = await resolveConsultationFee(hname, {
        doctorId: searchParams.get("doctorId"),
        doctorCode: searchParams.get("doctorCode"),
        doctorName: searchParams.get("doctorName"),
        consultationType: searchParams.get("consultationType"),
        date: searchParams.get("date"),
      });
      return NextResponse.json(resolved, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const auth = await requireStaffModuleAccess(hname, [
      "/masters/consultant-doctor-management",
      "/masters",
      "/doctor-consultation",
      "/billing",
      "/checkin",
    ]);
    if ("response" in auth) return auth.response;

    if (action === "doctors") {
      const doctors = await getConsultationFeeDoctors(hname);
      return NextResponse.json({ doctors });
    }

    const doctorIdRaw = searchParams.get("doctorId");
    const pageRaw = searchParams.get("page");
    const pageSizeRaw = searchParams.get("pageSize");

    const data = await listConsultationFees(hname, {
      search: searchParams.get("search"),
      department: searchParams.get("department"),
      status: searchParams.get("status"),
      effectiveDate: searchParams.get("effectiveDate"),
      doctorId: doctorIdRaw ? Number(doctorIdRaw) : null,
      consultationType: searchParams.get("consultationType"),
      sortBy: searchParams.get("sortBy"),
      sortDir: searchParams.get("sortDir"),
      page: pageRaw ? Number(pageRaw) : undefined,
      pageSize: pageSizeRaw ? Number(pageSizeRaw) : undefined,
    });

    const includeDoctors = searchParams.get("includeDoctors") === "true";
    const doctors = includeDoctors
      ? await getConsultationFeeDoctors(hname)
      : undefined;

    return NextResponse.json(
      doctors ? { ...data, doctors } : data,
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleApiError(
      error,
      "consultation-fees GET",
      "Failed to fetch consultation fees.",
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
      "/masters/consultant-doctor-management",
      "/masters",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(consultationFeeCreateSchema, await request.json());
    const result = await createConsultationFee(
      hname,
      body,
      auth.session.username,
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(
      error,
      "consultation-fees POST",
      "Failed to save consultation fee.",
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/masters/consultant-doctor-management",
      "/masters",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(consultationFeeUpdateSchema, await request.json());
    const result = await updateConsultationFee(hname, body);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "consultation-fees PUT",
      "Failed to update consultation fee.",
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/masters/consultant-doctor-management",
      "/masters",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(consultationFeePatchSchema, await request.json());
    const row = await toggleConsultationFeeStatus(
      hname,
      body.id,
      body.status,
    );
    return NextResponse.json({ row });
  } catch (error) {
    return handleApiError(
      error,
      "consultation-fees PATCH",
      "Failed to update consultation fee status.",
    );
  }
}

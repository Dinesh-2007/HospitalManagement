import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  copyStaffingRequirements,
  deleteStaffingRequirement,
  listStaffingRequirements,
  upsertStaffingRequirement,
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
      "/resource-management/duty-roster",
      "/resource-management/dashboard",
      "/resource-management/reports",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const deptRaw = searchParams.get("departmentId");
    const requirements = await listStaffingRequirements(hname, {
      departmentId: deptRaw ? Number(deptRaw) : null,
    });
    return NextResponse.json({ requirements });
  } catch (error) {
    return handleApiError(
      error,
      "resources requirements GET",
      "Failed to load staffing requirements.",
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
      "/resource-management/actions/staffing-requirements",
    ]);
    if ("response" in auth) return auth.response;

    const body = (await request.json()) as { action?: string; data?: unknown };
    if (body?.action === "copy") {
      const res = await copyStaffingRequirements(hname, body.data, auth.session.username);
      return NextResponse.json(res, { status: 201 });
    }
    const saved = await upsertStaffingRequirement(
      hname,
      body?.data ?? body,
      auth.session.username,
    );
    return NextResponse.json(saved, { status: 201 });
  } catch (error) {
    return handleApiError(
      error,
      "resources requirements POST",
      "Failed to save staffing requirement.",
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/resource-management/actions/staffing-requirements",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError("Valid requirement id is required.");
    }
    await deleteStaffingRequirement(hname, id, auth.session.username);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(
      error,
      "resources requirements DELETE",
      "Failed to delete staffing requirement.",
    );
  }
}

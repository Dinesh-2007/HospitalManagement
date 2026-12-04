import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  assignReplacementStaff,
  cancelLeaveEntry,
  createLeaveEntry,
  getEligibleReplacements,
  listLeaveEntries,
  listLeaveTypes,
  upsertLeaveType,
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
      "/resource-management/leave-management",
      "/resource-management/duty-roster",
      "/resource-management/reports",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const replacementForAssignmentId = searchParams.get("replacementForAssignmentId");
    if (replacementForAssignmentId) {
      const eligible = await getEligibleReplacements(
        hname,
        Number(replacementForAssignmentId),
      );
      return NextResponse.json({ eligible });
    }

    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const deptRaw = searchParams.get("departmentId");
    const catRaw = searchParams.get("categoryId");
    const staffRaw = searchParams.get("staffId");
    const leaveTypeRaw = searchParams.get("leaveTypeId");

    const [leaves, leaveTypes] = await Promise.all([
      listLeaveEntries(hname, {
        fromDate,
        toDate,
        departmentId: deptRaw ? Number(deptRaw) : null,
        categoryId: catRaw ? Number(catRaw) : null,
        staffId: staffRaw ? Number(staffRaw) : null,
        leaveTypeId: leaveTypeRaw ? Number(leaveTypeRaw) : null,
      }),
      listLeaveTypes(hname),
    ]);

    return NextResponse.json({ leaves, leaveTypes });
  } catch (error) {
    return handleApiError(error, "resources leave GET", "Failed to load leave records.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const body = (await request.json()) as { action?: string; data?: unknown };
    const action = body?.action ?? "create_leave";

    if (action === "assign_replacement") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/assign-replacement",
      ]);
      if ("response" in auth) return auth.response;
      const res = await assignReplacementStaff(hname, body.data, auth.session.username);
      return NextResponse.json(res, { status: 201 });
    }

    if (action === "upsert_leave_type") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/manage-leave",
        "/resource-management/actions/record-leave",
      ]);
      if ("response" in auth) return auth.response;
      const leaveType = await upsertLeaveType(
        hname,
        body.data as { id?: number; code: string; name: string; description?: string; isActive?: boolean },
        auth.session.username,
      );
      return NextResponse.json({ leaveType }, { status: 201 });
    }

    const auth = await requireStaffModuleAccess(hname, [
      "/resource-management/actions/record-leave",
    ]);
    if ("response" in auth) return auth.response;
    const res = await createLeaveEntry(
      hname,
      body?.data ?? body,
      auth.session.username,
    );
    return NextResponse.json(res, { status: 201 });
  } catch (error) {
    return handleApiError(error, "resources leave POST", "Failed to save leave entry.");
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
      "/resource-management/actions/manage-leave",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError("Valid leave id is required.");
    }
    await cancelLeaveEntry(hname, id, auth.session.username);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "resources leave DELETE", "Failed to cancel leave.");
  }
}

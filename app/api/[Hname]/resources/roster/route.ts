import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  bulkAssignDuties,
  cancelDutyAssignment,
  copyPreviousWeekRoster,
  getDutyRosterData,
  updatePolicySettings,
  upsertDutyAssignment,
  validateAndPublishRoster,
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
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view") === "month" ? "month" : "week";
    const anchorDate = searchParams.get("anchorDate");
    const month = searchParams.get("month");
    const deptRaw = searchParams.get("departmentId");
    const catRaw = searchParams.get("categoryId");
    const shiftRaw = searchParams.get("shiftId");
    const search = searchParams.get("search");

    const data = await getDutyRosterData(hname, {
      view,
      anchorDate,
      month,
      departmentId: deptRaw ? Number(deptRaw) : null,
      categoryId: catRaw ? Number(catRaw) : null,
      shiftId: shiftRaw ? Number(shiftRaw) : null,
      search,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error, "resources roster GET", "Failed to load duty roster.");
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
    const action = body?.action ?? "upsert";

    if (action === "publish") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/publish-roster",
      ]);
      if ("response" in auth) return auth.response;
      const result = await validateAndPublishRoster(hname, body.data, auth.session.username);
      return NextResponse.json(result);
    }

    if (action === "bulk") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/bulk-assign",
      ]);
      if ("response" in auth) return auth.response;
      const result = await bulkAssignDuties(hname, body.data, auth.session.username);
      return NextResponse.json(result);
    }

    if (action === "copy_week") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/bulk-assign",
        "/resource-management/actions/create-duty",
      ]);
      if ("response" in auth) return auth.response;
      const result = await copyPreviousWeekRoster(hname, body.data, auth.session.username);
      return NextResponse.json(result);
    }

    if (action === "policy") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/staffing-requirements",
        "/resource-management/actions/publish-roster",
      ]);
      if ("response" in auth) return auth.response;
      const policy = await updatePolicySettings(hname, body.data, auth.session.username);
      return NextResponse.json({ policy });
    }

    const payload = (body?.data ?? body) as { assignmentId?: number };
    const requiredPerms = payload?.assignmentId
      ? ["/resource-management/actions/modify-duty"]
      : ["/resource-management/actions/create-duty", "/resource-management/actions/modify-duty"];
    const auth = await requireStaffModuleAccess(hname, requiredPerms);
    if ("response" in auth) return auth.response;

    const saved = await upsertDutyAssignment(hname, payload, auth.session.username);
    return NextResponse.json(saved, { status: 201 });
  } catch (error) {
    return handleApiError(error, "resources roster POST", "Failed to save duty assignment.");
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
      "/resource-management/actions/modify-duty",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const assignmentId = Number(searchParams.get("assignmentId"));
    const reason = searchParams.get("reason");
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      throw new ValidationError("Valid assignmentId is required.");
    }
    await cancelDutyAssignment(hname, assignmentId, reason, auth.session.username);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "resources roster DELETE", "Failed to remove assignment.");
  }
}

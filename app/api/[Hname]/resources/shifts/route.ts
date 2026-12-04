import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  getShiftById,
  initializeStandardShifts,
  listShifts,
  upsertShift,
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
      "/masters/administrative-general-masters/shift-master",
      "/resource-management/dashboard",
      "/resource-management/duty-roster",
      "/resource-management/leave-management",
      "/resource-management/reports",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const idRaw = searchParams.get("id");
    if (idRaw) {
      const id = Number(idRaw);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError("Valid shift id is required.");
      }
      const detail = await getShiftById(hname, id);
      return NextResponse.json(detail);
    }

    const shifts = await listShifts(hname);
    return NextResponse.json({ shifts });
  } catch (error) {
    return handleApiError(error, "resources shifts GET", "Failed to load shift master.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const body = (await request.json()) as {
      action?: string;
      data?: Record<string, unknown>;
    };

    if (body?.action === "init_defaults") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/shift-create",
        "/resource-management/actions/manage-shifts",
        "/masters/administrative-general-masters/shift-master",
      ]);
      if ("response" in auth) return auth.response;
      const shifts = await initializeStandardShifts(hname, auth.session.username);
      return NextResponse.json({ shifts }, { status: 201 });
    }

    const payload = (body?.data ?? body) as Record<string, unknown>;
    const isEdit = Boolean(payload?.id);
    const isDeactivate = isEdit && payload?.isActive === false;
    const required = isDeactivate
      ? [
          "/resource-management/actions/shift-deactivate",
          "/resource-management/actions/manage-shifts",
          "/masters/administrative-general-masters/shift-master",
        ]
      : isEdit
        ? [
            "/resource-management/actions/shift-edit",
            "/resource-management/actions/manage-shifts",
            "/masters/administrative-general-masters/shift-master",
          ]
        : [
            "/resource-management/actions/shift-create",
            "/resource-management/actions/manage-shifts",
            "/masters/administrative-general-masters/shift-master",
          ];

    const auth = await requireStaffModuleAccess(hname, required);
    if ("response" in auth) return auth.response;

    const shift = await upsertShift(hname, payload, auth.session.username);
    return NextResponse.json({ shift }, { status: 201 });
  } catch (error) {
    return handleApiError(error, "resources shifts POST", "Failed to save shift.");
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  return POST(request, { params });
}

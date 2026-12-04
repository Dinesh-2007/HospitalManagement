import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  getStaffResourceById,
  listStaffMasterData,
  upsertStaffCategory,
  upsertStaffResource,
} from "@/lib/services/resource-management.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const { searchParams } = new URL(request.url);
    const idRaw = searchParams.get("id");
    const syncExplicit = searchParams.get("sync") === "true";

    if (syncExplicit) {
      const syncAuth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/staff-sync-doctors",
        "/masters/administrative-general-masters/staff-master",
      ]);
      if ("response" in syncAuth) return syncAuth.response;
    } else {
      const auth = await requireStaffModuleAccess(hname, [
        "/masters/administrative-general-masters/staff-master",
        "/resource-management/dashboard",
        "/resource-management/duty-roster",
        "/resource-management/leave-management",
        "/resource-management/reports",
        "/bed-management/care-plan",
        "/checkin",
      ]);
      if ("response" in auth) return auth.response;
    }

    if (idRaw) {
      const id = Number(idRaw);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError("Valid staff id is required.");
      }
      const detail = await getStaffResourceById(hname, id);
      return NextResponse.json(detail);
    }

    const data = await listStaffMasterData(hname, { syncDoctors: true });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error, "resources staff GET", "Failed to load staff resources.");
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
      kind?: string;
      data?: Record<string, unknown>;
      id?: number;
      isActive?: boolean;
    };

    if (body?.kind === "category") {
      const auth = await requireStaffModuleAccess(hname, [
        "/resource-management/actions/staff-categories",
        "/masters/administrative-general-masters/staff-master",
      ]);
      if ("response" in auth) return auth.response;
      const category = await upsertStaffCategory(hname, body.data, auth.session.username);
      return NextResponse.json({ category }, { status: 201 });
    }

    const payload = (body?.data ?? body) as Record<string, unknown>;
    const isEdit = Boolean(payload?.id);
    const isDeactivate = isEdit && payload?.isActive === false;
    const required = isDeactivate
      ? [
          "/resource-management/actions/staff-deactivate",
          "/masters/administrative-general-masters/staff-master",
        ]
      : isEdit
        ? [
            "/resource-management/actions/staff-edit",
            "/masters/administrative-general-masters/staff-master",
          ]
        : [
            "/resource-management/actions/staff-create",
            "/masters/administrative-general-masters/staff-master",
          ];

    const auth = await requireStaffModuleAccess(hname, required);
    if ("response" in auth) return auth.response;

    const saved = await upsertStaffResource(hname, payload, auth.session.username);
    return NextResponse.json({ staff: saved }, { status: 201 });
  } catch (error) {
    return handleApiError(error, "resources staff POST", "Failed to save staff resource.");
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  return POST(request, { params });
}

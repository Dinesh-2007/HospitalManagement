import { NextResponse } from "next/server";
import { requireTenantAdminAuth } from "@/lib/auth/admin";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  getRolePermissions,
  setRolePermissions,
} from "@/lib/services/rbac.service";
import { parseBody } from "@/lib/validation/parse";
import { rolePermissionsUpdateSchema } from "@/lib/validation/schemas";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ Hname: string; roleId: string }> },
) {
  try {
    const { Hname, roleId } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const id = parseInt(roleId, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError("Invalid role id");
    }
    const pageKeys = await getRolePermissions(hname, id);
    return NextResponse.json({ pageKeys });
  } catch (error) {
    return handleApiError(
      error,
      "roles/[roleId]/permissions GET",
      "Failed to load permissions",
      400,
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string; roleId: string }> },
) {
  try {
    const { Hname, roleId } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const id = parseInt(roleId, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError("Invalid role id");
    }
    const body = parseBody(rolePermissionsUpdateSchema, await request.json());
    await setRolePermissions(hname, id, body.pageKeys);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "roles/[roleId]/permissions PUT",
      "Failed to save permissions",
      400,
    );
  }
}

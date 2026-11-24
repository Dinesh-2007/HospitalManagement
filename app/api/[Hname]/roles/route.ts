import { NextResponse } from "next/server";
import { requireTenantAdminAuth } from "@/lib/auth/admin";
import { handleApiError } from "@/lib/api/response";
import {
  createRole,
  deleteRole,
  getRoles,
  updateRole,
} from "@/lib/services/rbac.service";
import { parseBody } from "@/lib/validation/parse";
import {
  roleCreateSchema,
  roleDeleteSchema,
  roleUpdateSchema,
} from "@/lib/validation/schemas";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const roles = await getRoles(hname);
    return NextResponse.json({ roles });
  } catch (error) {
    return handleApiError(error, "roles GET", "Failed to load roles", 400);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(roleCreateSchema, await request.json());
    const role = await createRole(hname, body.name, body.description);
    return NextResponse.json({ role });
  } catch (error) {
    return handleApiError(error, "roles POST", "Failed to create role", 400);
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(roleUpdateSchema, await request.json());
    await updateRole(hname, body.id, body.name, body.description);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error, "roles PUT", "Failed to update role", 400);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(roleDeleteSchema, await request.json());
    await deleteRole(hname, body.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error, "roles DELETE", "Failed to delete role", 400);
  }
}

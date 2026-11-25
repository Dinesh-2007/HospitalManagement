import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  changeSuperAdminPassword,
  createSuperAdmin,
  deleteSuperAdmin,
  listSuperAdmins,
  recordAuditLog,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import {
  superAdminChangePasswordSchema,
  superAdminCreateSchema,
  superAdminDeleteSchema,
} from "@/lib/validation/schemas";

export async function GET() {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const admins = await listSuperAdmins();
    return NextResponse.json({ admins, currentUsername: auth.username });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin admins GET",
      "Failed to load Super Admins",
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminCreateSchema, await request.json());
    const admin = await createSuperAdmin(body.username, body.password);

    await recordAuditLog({
      actor: auth.username,
      action: "super_admin.create",
      targetType: "super_admin",
      targetId: admin.username,
    });

    return NextResponse.json({ admin }, { status: 201 });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin admins POST",
      "Failed to create Super Admin",
      400,
    );
  }
}

export async function PUT(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminChangePasswordSchema, await request.json());
    await changeSuperAdminPassword(
      auth.username,
      body.currentPassword,
      body.newPassword,
    );

    await recordAuditLog({
      actor: auth.username,
      action: "super_admin.change_password",
      targetType: "super_admin",
      targetId: auth.username,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin admins PUT",
      "Failed to change password",
      400,
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminDeleteSchema, await request.json());
    await deleteSuperAdmin(body.id, auth.username);

    await recordAuditLog({
      actor: auth.username,
      action: "super_admin.delete",
      targetType: "super_admin",
      targetId: String(body.id),
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin admins DELETE",
      "Failed to delete Super Admin",
      400,
    );
  }
}

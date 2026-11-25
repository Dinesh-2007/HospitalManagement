import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  createPageGroup,
  deletePageGroup,
  getPageGroups,
  recordAuditLog,
  updatePageGroup,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import {
  superAdminPageGroupCreateSchema,
  superAdminPageGroupDeleteSchema,
  superAdminPageGroupUpdateSchema,
} from "@/lib/validation/schemas";

export async function GET() {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const groups = await getPageGroups();
    return NextResponse.json({ groups });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin page-groups GET",
      "Failed to load page groups",
      400,
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminPageGroupCreateSchema, await request.json());
    const group = await createPageGroup(
      body.name,
      body.description,
      body.pageKeys,
    );
    await recordAuditLog({
      actor: auth.username,
      action: "page_group.create",
      targetType: "page_group",
      targetId: String(group.id),
      details: { name: group.name, count: group.page_keys.length },
    });
    return NextResponse.json({ group });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin page-groups POST",
      "Failed to create group",
      400,
    );
  }
}

export async function PUT(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminPageGroupUpdateSchema, await request.json());
    await updatePageGroup(
      body.id,
      body.name,
      body.description,
      body.pageKeys,
    );
    await recordAuditLog({
      actor: auth.username,
      action: "page_group.update",
      targetType: "page_group",
      targetId: String(body.id),
      details: { name: body.name, count: body.pageKeys.length },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin page-groups PUT",
      "Failed to update group",
      400,
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminPageGroupDeleteSchema, await request.json());
    await deletePageGroup(body.id);
    await recordAuditLog({
      actor: auth.username,
      action: "page_group.delete",
      targetType: "page_group",
      targetId: String(body.id),
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin page-groups DELETE",
      "Failed to delete group",
      400,
    );
  }
}

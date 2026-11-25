import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  deleteTenant,
  recordAuditLog,
  updateTenantDetails,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import {
  superAdminTenantDeleteSchema,
  superAdminTenantUpdateSchema,
} from "@/lib/validation/schemas";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ siteName: string }> },
) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { siteName } = await params;
    const cleanSite = decodeURIComponent(siteName);
    const body = parseBody(superAdminTenantUpdateSchema, await request.json());

    await updateTenantDetails(cleanSite, body);
    await recordAuditLog({
      actor: auth.username,
      action: "tenant.update",
      targetType: "tenant",
      targetId: cleanSite,
      details: body,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenant PATCH",
      "Failed to update tenant details",
      400,
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ siteName: string }> },
) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { siteName } = await params;
    const cleanSite = decodeURIComponent(siteName);
    const raw = await request.json().catch(() => ({}));
    const body = parseBody(superAdminTenantDeleteSchema, raw);

    await deleteTenant(cleanSite, { dropDatabase: body.dropDatabase });
    await recordAuditLog({
      actor: auth.username,
      action: "tenant.delete",
      targetType: "tenant",
      targetId: cleanSite,
      details: { dropDatabase: Boolean(body.dropDatabase) },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenant DELETE",
      "Failed to delete tenant",
      400,
    );
  }
}

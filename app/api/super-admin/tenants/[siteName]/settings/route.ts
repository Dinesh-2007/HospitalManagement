import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  getTenantSettings,
  recordAuditLog,
  upsertTenantSettings,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import { superAdminTenantSettingsUpdateSchema } from "@/lib/validation/schemas";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ siteName: string }> },
) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { siteName } = await params;
    const settings = await getTenantSettings(decodeURIComponent(siteName));
    return NextResponse.json(settings);
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenant settings GET",
      "Failed to load tenant settings",
      400,
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ siteName: string }> },
) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { siteName } = await params;
    const cleanSite = decodeURIComponent(siteName);
    const body = parseBody(
      superAdminTenantSettingsUpdateSchema,
      await request.json(),
    );
    await upsertTenantSettings(cleanSite, body);
    await recordAuditLog({
      actor: auth.username,
      action: "tenant.settings_update",
      targetType: "tenant",
      targetId: cleanSite,
      details: body,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenant settings PUT",
      "Failed to update tenant settings",
      400,
    );
  }
}

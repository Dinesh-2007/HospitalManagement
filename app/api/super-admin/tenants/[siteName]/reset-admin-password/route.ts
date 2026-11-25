import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  recordAuditLog,
  resetTenantAdminPassword,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import { superAdminResetPasswordSchema } from "@/lib/validation/schemas";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteName: string }> },
) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { siteName } = await params;
    const cleanSite = decodeURIComponent(siteName);
    const body = parseBody(superAdminResetPasswordSchema, await request.json());

    await resetTenantAdminPassword(cleanSite, body.newPassword);
    await recordAuditLog({
      actor: auth.username,
      action: "tenant.reset_admin_password",
      targetType: "tenant",
      targetId: cleanSite,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin reset-admin-password POST",
      "Failed to reset admin password",
      400,
    );
  }
}

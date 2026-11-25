import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  getTenantFeatureGates,
  recordAuditLog,
  setTenantFeatureGates,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import { superAdminTenantFeaturesUpdateSchema } from "@/lib/validation/schemas";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ siteName: string }> },
) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { siteName } = await params;
    const pageKeys = await getTenantFeatureGates(decodeURIComponent(siteName));
    return NextResponse.json({ pageKeys });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenant features GET",
      "Failed to load tenant features",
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
      superAdminTenantFeaturesUpdateSchema,
      await request.json(),
    );
    await setTenantFeatureGates(cleanSite, body.pageKeys);
    await recordAuditLog({
      actor: auth.username,
      action: "tenant.features_update",
      targetType: "tenant",
      targetId: cleanSite,
      details: { count: body.pageKeys.length },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenant features PUT",
      "Failed to save tenant features",
      400,
    );
  }
}

import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  createTenantFromSuperAdmin,
  getAllTenants,
  recordAuditLog,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import { superAdminTenantCreateSchema } from "@/lib/validation/schemas";

export async function GET() {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const tenants = await getAllTenants();
    return NextResponse.json({ tenants });
  } catch (error) {
    return handleApiError(error, "super-admin tenants GET", "Failed to load tenants");
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const body = parseBody(superAdminTenantCreateSchema, await request.json());
    const result = await createTenantFromSuperAdmin(body);
    await recordAuditLog({
      actor: auth.username,
      action: "tenant.create",
      targetType: "tenant",
      targetId: result.siteName,
      details: { hospitalName: body.hospitalName, maxUsers: body.maxUsers ?? null },
    });
    return NextResponse.json({ ok: true, siteName: result.siteName });
  } catch (error) {
    return handleApiError(
      error,
      "super-admin tenants POST",
      "Failed to create tenant",
      400,
    );
  }
}

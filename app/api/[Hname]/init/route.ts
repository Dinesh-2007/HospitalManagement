import { NextResponse } from "next/server";
import mainPool, { getTenantDB } from "@/lib/db";
import {
  CURRENT_TENANT_SCHEMA_VERSION,
  ensureMainSchema,
  ensureTenantSchema,
  getTenantSchemaStatus,
} from "@/lib/db/schema";
import { getStaffSession, getSuperAdminSession } from "@/lib/auth/session";
import { isTenantAdmin } from "@/lib/services/users.service";
import { handleApiError } from "@/lib/api/response";

export const runtime = "nodejs";

async function authorizeInitRequest(
  hname: string,
): Promise<{ isSuperAdmin: boolean } | { response: NextResponse }> {
  const superAdmin = await getSuperAdminSession();
  if (superAdmin) {
    return { isSuperAdmin: true };
  }

  const staffSession = await getStaffSession(hname);
  if (!staffSession) {
    return {
      response: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 },
      ),
    };
  }

  const admin = await isTenantAdmin(hname, staffSession.username);
  if (!admin) {
    return {
      response: NextResponse.json(
        { error: "Administrator access required." },
        { status: 403 },
      ),
    };
  }

  return { isSuperAdmin: false };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await authorizeInitRequest(hname);
    if ("response" in auth) return auth.response;

    const tenantPool = await getTenantDB(hname);
    const status = await getTenantSchemaStatus(tenantPool);
    return NextResponse.json(status);
  } catch (error) {
    return handleApiError(error, "init GET", "Failed to read schema status");
  }
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await authorizeInitRequest(hname);
    if ("response" in auth) return auth.response;

    const tenantPool = await getTenantDB(hname);
    await Promise.all([
      auth.isSuperAdmin ? ensureMainSchema(mainPool, { force: true }) : Promise.resolve(),
      ensureTenantSchema(tenantPool, hname, { force: true }),
    ]);

    return NextResponse.json({
      ok: true,
      hname,
      version: CURRENT_TENANT_SCHEMA_VERSION,
    });
  } catch (error) {
    return handleApiError(error, "init POST", "Failed to initialize tenant schema");
  }
}

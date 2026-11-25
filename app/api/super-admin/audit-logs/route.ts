import { NextResponse } from "next/server";
import { requireSuperAdminAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { listAuditLogs } from "@/lib/services/super-admin.service";
import { parsePagination } from "@/lib/validation/parse";

export async function GET(request: Request) {
  try {
    const auth = await requireSuperAdminAuth();
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const { limit, offset } = parsePagination(searchParams, {
      defaultLimit: 50,
      maxLimit: 200,
    });

    const data = await listAuditLogs({
      limit,
      offset,
      action: searchParams.get("action") ?? undefined,
      actor: searchParams.get("actor") ?? undefined,
    });

    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "super-admin audit-logs GET",
      "Failed to load audit logs",
    );
  }
}

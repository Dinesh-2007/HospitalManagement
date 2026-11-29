import { NextResponse } from "next/server";
import { requireStaffAuth, requireTenantEnabled } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import { ensureSafeIdentifier } from "@/lib/master-form-table";
import {
  listFormRowsBatch,
  PUBLIC_READONLY_MASTER_TABLES,
} from "@/lib/services/forms.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const { searchParams } = new URL(request.url);

    const rawTables = (searchParams.get("tables") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (rawTables.length === 0 || rawTables.length > 15) {
      throw new ValidationError("Provide between 1 and 15 table names.");
    }

    const safeTables = rawTables.map((t) => ensureSafeIdentifier(t, "table"));
    const allPublicReadonly = safeTables.every((t) =>
      PUBLIC_READONLY_MASTER_TABLES.has(t),
    );

    if (allPublicReadonly) {
      const suspended = await requireTenantEnabled(hname);
      if (suspended) return suspended;
    } else {
      const auth = await requireStaffAuth(hname);
      if ("response" in auth) return auth.response;
    }

    const limitParam = Number(searchParams.get("limit") ?? 500);
    const tables = await listFormRowsBatch(
      hname,
      safeTables,
      Number.isFinite(limitParam) ? limitParam : 500,
    );

    return NextResponse.json(
      { tables },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleApiError(error, "forms batch GET", "Failed to fetch records.");
  }
}

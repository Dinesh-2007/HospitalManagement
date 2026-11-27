import { NextResponse } from "next/server";
import {
  requireStaffAuth,
  requireStaffOrPatientAuth,
  requireTenantEnabled,
} from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import type { DynamicFormField } from "@/lib/db/schema";
import { ensureSafeIdentifier } from "@/lib/master-form-table";
import {
  createFormRow,
  deleteFormRow,
  listFormRows,
  PUBLIC_READONLY_MASTER_TABLES,
  updateFormRow,
} from "@/lib/services/forms.service";
import { parseBody } from "@/lib/validation/parse";
import {
  formsCreateSchema,
  formsDeleteSchema,
  formsUpdateSchema,
} from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string; table: string }> },
) {
  try {
    const { Hname, table } = await params;
    const hname = decodeURIComponent(Hname);

    let safeTable = "";
    try {
      safeTable = ensureSafeIdentifier(table, "table");
    } catch {
      return NextResponse.json({ rows: [] });
    }

    if (PUBLIC_READONLY_MASTER_TABLES.has(safeTable)) {
      const suspended = await requireTenantEnabled(hname);
      if (suspended) return suspended;
    } else if (safeTable === "patient_registration") {
      const auth = await requireStaffOrPatientAuth(hname);
      if ("response" in auth) return auth.response;
    } else {
      const auth = await requireStaffAuth(hname);
      if ("response" in auth) return auth.response;
    }

    const { searchParams } = new URL(request.url);
    const rows = await listFormRows(hname, safeTable, searchParams);
    return NextResponse.json(
      { rows },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleApiError(error, "forms GET", "Failed to fetch records.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string; table: string }> },
) {
  try {
    const { Hname, table } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(formsCreateSchema, await request.json());
    const result = await createFormRow(hname, table, body as {
      cardTitle?: string;
      fields?: DynamicFormField[];
      values?: Record<string, unknown>;
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error, "forms POST", "Failed to save form values.");
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string; table: string }> },
) {
  try {
    const { Hname, table } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(formsUpdateSchema, await request.json());
    const result = await updateFormRow(hname, table, body as {
      id?: number;
      cardTitle?: string;
      fields?: DynamicFormField[];
      values?: Record<string, unknown>;
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error, "forms PUT", "Failed to update form values.");
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ Hname: string; table: string }> },
) {
  try {
    const { Hname, table } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(formsDeleteSchema, await request.json());
    const result = await deleteFormRow(hname, table, body.id);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "forms DELETE",
      "Failed to delete form values.",
    );
  }
}

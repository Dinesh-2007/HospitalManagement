import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  createDispenseRecord,
  lookupDispensePatient,
} from "@/lib/services/dispense.service";
import { parseBody } from "@/lib/validation/parse";
import { dispenseCreateSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/pharmacy-dispensing",
      "/billing/pharmacy-billing",
      "/records",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const result = await lookupDispensePatient(
      hname,
      searchParams.get("phone") ?? "",
    );
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "dispense GET",
      "Failed to look up patient.",
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, ["/pharmacy-dispensing"]);
    if ("response" in auth) return auth.response;

    const body = parseBody(dispenseCreateSchema, await request.json());
    const row = await createDispenseRecord(hname, body, auth.session.username);
    return NextResponse.json({ row }, { status: 201 });
  } catch (error) {
    return handleApiError(
      error,
      "dispense POST",
      "Failed to save dispense record.",
    );
  }
}

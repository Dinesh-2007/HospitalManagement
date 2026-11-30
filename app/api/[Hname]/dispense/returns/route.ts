import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  createPharmacyReturn,
  listPharmacyReturns,
} from "@/lib/services/dispense.service";
import { parseBody } from "@/lib/validation/parse";
import { dispenseReturnSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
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

    const returns = await listPharmacyReturns(hname);
    return NextResponse.json({ returns });
  } catch (error) {
    return handleApiError(
      error,
      "dispense returns GET",
      "Failed to load pharmacy returns.",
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
    const auth = await requireStaffModuleAccess(hname, [
      "/pharmacy-dispensing",
      "/billing/pharmacy-billing",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(dispenseReturnSchema, await request.json());
    const row = await createPharmacyReturn(hname, body, auth.session.username);
    return NextResponse.json({ row }, { status: 201 });
  } catch (error) {
    return handleApiError(
      error,
      "dispense returns POST",
      "Failed to process pharmacy return.",
    );
  }
}

import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { performCheckIn } from "@/lib/services/checkin.service";
import { parseBody } from "@/lib/validation/parse";
import { checkInSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/checkin",
      "/queue-management/out-patient",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(checkInSchema, await request.json());
    const result = await performCheckIn(hname, body);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "check-in POST",
      "Failed to perform check-in.",
    );
  }
}

import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  handleInfrastructureGet,
  handleInfrastructurePost,
} from "@/lib/services/infrastructure.service";
import { parseBody } from "@/lib/validation/parse";
import { infrastructurePostSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/bed-management",
      "/housekeeping",
      "/queue-management/in-patient",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const data = await handleInfrastructureGet(hname, searchParams);
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(
      error,
      "infrastructure GET",
      "Failed to fetch infrastructure data.",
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
      "/bed-management",
      "/housekeeping",
      "/queue-management/in-patient",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(infrastructurePostSchema, await request.json());
    const { status, data } = await handleInfrastructurePost(
      hname,
      body,
      auth.session.username,
    );
    return NextResponse.json(data, { status });
  } catch (error) {
    return handleApiError(
      error,
      "infrastructure POST",
      "Failed to process infrastructure request.",
    );
  }
}

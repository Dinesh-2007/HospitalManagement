import { NextResponse } from "next/server";
import { requireTenantAdminAuth } from "@/lib/auth/admin";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  getUserOverrides,
  setUserOverrides,
} from "@/lib/services/rbac.service";
import { parseBody } from "@/lib/validation/parse";
import { userOverridesUpdateSchema } from "@/lib/validation/schemas";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const url = new URL(request.url);
    const userId = parseInt(url.searchParams.get("userId") ?? "", 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new ValidationError("Invalid userId");
    }
    const pageKeys = await getUserOverrides(hname, userId);
    return NextResponse.json({ pageKeys });
  } catch (error) {
    return handleApiError(
      error,
      "user-overrides GET",
      "Failed to load overrides",
      400,
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireTenantAdminAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(userOverridesUpdateSchema, await request.json());
    await setUserOverrides(hname, body.userId, body.pageKeys);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(
      error,
      "user-overrides PUT",
      "Failed to save overrides",
      400,
    );
  }
}

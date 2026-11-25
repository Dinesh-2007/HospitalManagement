import { NextResponse } from "next/server";
import { requireTenantAdminAuth } from "@/lib/auth/admin";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  getUserOverrideEffects,
  setUserOverrideEffects,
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
    const { allow, deny } = await getUserOverrideEffects(hname, userId);
    return NextResponse.json({
      pageKeys: allow,
      allowKeys: allow,
      denyKeys: deny,
    });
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
    await setUserOverrideEffects(
      hname,
      body.userId,
      body.allowKeys ?? body.pageKeys ?? [],
      body.denyKeys ?? [],
    );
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

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { SUPER_ADMIN_COOKIE } from "@/lib/auth/jwt";
import { getSuperAdminSession } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  authenticateSuperAdmin,
  getSuperAdminCount,
  recordAuditLog,
} from "@/lib/services/super-admin.service";
import { parseBody } from "@/lib/validation/parse";
import { superAdminAuthSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  try {
    const body = parseBody(superAdminAuthSchema, await request.json());
    const rate = checkRateLimit(
      `superadmin:${getClientIp(request)}:${body.username.trim().toLowerCase()}`,
      { limit: 10, windowMs: 15 * 60 * 1000 },
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
      );
    }

    const { username, token } = await authenticateSuperAdmin(
      body.username,
      body.password,
    );

    const cookieStore = await cookies();
    cookieStore.set(SUPER_ADMIN_COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 8,
    });

    await recordAuditLog({
      actor: username,
      action: "super_admin.login",
      targetType: "super_admin",
      targetId: username,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error, "super-admin auth POST", "Login failed", 401);
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(SUPER_ADMIN_COOKIE);
  return NextResponse.json({ ok: true });
}

export async function GET() {
  try {
    const [username, count] = await Promise.all([
      getSuperAdminSession(),
      getSuperAdminCount(),
    ]);
    if (!username) {
      return NextResponse.json({
        authenticated: false,
        firstTime: count === 0,
      });
    }
    return NextResponse.json({
      authenticated: true,
      username,
      firstTime: count === 0,
    });
  } catch {
    return NextResponse.json({ authenticated: false, firstTime: false });
  }
}

import { NextResponse } from "next/server";
import { requireStaffAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  createUser,
  deleteUser,
  isTenantAdmin,
  listUsers,
  updateUserPasswordById,
  updateUserRoleById,
} from "@/lib/services/users.service";
import { parseBody } from "@/lib/validation/parse";
import {
  manageUsersCreateSchema,
  manageUsersDeleteSchema,
  manageUsersUpdateSchema,
} from "@/lib/validation/schemas";

async function requireAdmin(hname: string) {
  const auth = await requireStaffAuth(hname);
  if ("response" in auth) return auth;
  const admin = await isTenantAdmin(hname, auth.session.username);
  if (!admin) {
    return {
      response: NextResponse.json({ error: "Unauthorized" }, { status: 403 }),
    };
  }
  return auth;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireAdmin(hname);
    if ("response" in auth) return auth.response;

    const rows = await listUsers(hname);
    return NextResponse.json({ rows });
  } catch (error) {
    return handleApiError(error, "manage-users GET", "Failed to load users.", 400);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireAdmin(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(manageUsersCreateSchema, await request.json());
    await createUser(
      hname,
      body.username,
      body.password,
      body.role,
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error, "manage-users POST", "Failed to save user.", 400);
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireAdmin(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(manageUsersUpdateSchema, await request.json());
    const password = String(body.password ?? "").trim();

    if (password) {
      await updateUserPasswordById(hname, body.id, password);
    }
    await updateUserRoleById(hname, body.id, body.role);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error, "manage-users PUT", "Failed to update user.", 400);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireAdmin(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(manageUsersDeleteSchema, await request.json());
    await deleteUser(hname, body.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error, "manage-users DELETE", "Failed to delete user.", 400);
  }
}

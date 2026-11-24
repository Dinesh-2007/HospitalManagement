import { NextResponse } from "next/server";
import { requireStaffAuth, type StaffSessionPayload } from "@/lib/auth/session";
import { isTenantAdmin } from "@/lib/services/users.service";

export async function requireTenantAdminAuth(
  hname: string,
): Promise<{ session: StaffSessionPayload } | { response: NextResponse }> {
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

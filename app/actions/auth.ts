"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  createStaffSessionToken,
  getAuthCookieName,
  getSessionCookieOptions,
} from "@/lib/auth/session";
import { authenticateStaffUser } from "@/lib/services/users.service";

export async function loginAction(formData: FormData) {
  const hname = String(formData.get("hname") ?? "");
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  const user = await authenticateStaffUser(hname, username, password);
  const trimmedHname = hname.trim();

  const token = await createStaffSessionToken({
    username: user.username,
    hname: trimmedHname,
    role: user.role,
  });

  const cookieStore = await cookies();
  cookieStore.set(
    getAuthCookieName(trimmedHname),
    token,
    getSessionCookieOptions(),
  );

  redirect(`/${encodeURIComponent(trimmedHname)}/masters`);
}

export async function logoutAction(hname: string) {
  const cookieStore = await cookies();
  cookieStore.delete(getAuthCookieName(hname));
}

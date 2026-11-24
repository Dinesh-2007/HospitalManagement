"use server";

import { getStaffSession } from "@/lib/auth/session";
import { changeOwnPassword } from "@/lib/services/users.service";

export async function changePasswordAction(hname: string, formData: FormData) {
  const session = await getStaffSession(hname);
  if (!session) {
    throw new Error("Not logged in");
  }

  await changeOwnPassword(
    hname,
    session.username,
    String(formData.get("oldPassword") ?? ""),
    String(formData.get("newPassword") ?? ""),
  );

  return { success: true };
}

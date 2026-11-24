"use server";

import { getStaffSession } from "@/lib/auth/session";
import {
  createUser,
  deleteUser,
  isTenantAdmin,
  listUsers,
  updateUserPasswordById,
  updateUserRoleById,
} from "@/lib/services/users.service";

export async function checkIsAdmin(hname: string) {
  const session = await getStaffSession(hname);
  if (!session) return false;
  return isTenantAdmin(hname, session.username);
}

export async function fetchUsers(hname: string) {
  if (!(await checkIsAdmin(hname))) throw new Error("Unauthorized");
  return listUsers(hname);
}

export async function addUser(hname: string, formData: FormData) {
  if (!(await checkIsAdmin(hname))) throw new Error("Unauthorized");
  const rawRoleId = formData.get("role_id");
  const roleId = rawRoleId && String(rawRoleId).trim() ? Number(rawRoleId) : null;
  await createUser(
    hname,
    String(formData.get("username") ?? ""),
    String(formData.get("password") ?? ""),
    String(formData.get("role") ?? "User"),
    roleId,
  );
}

export async function removeUser(hname: string, formData: FormData) {
  if (!(await checkIsAdmin(hname))) throw new Error("Unauthorized");
  const id = parseInt(String(formData.get("id") ?? ""), 10);
  await deleteUser(hname, id);
}

export async function changeUserPassword(hname: string, formData: FormData) {
  if (!(await checkIsAdmin(hname))) throw new Error("Unauthorized");
  const id = parseInt(String(formData.get("id") ?? ""), 10);
  await updateUserPasswordById(
    hname,
    id,
    String(formData.get("password") ?? ""),
  );
}

export async function updateUserRole(hname: string, formData: FormData) {
  if (!(await checkIsAdmin(hname))) throw new Error("Unauthorized");
  const id = parseInt(String(formData.get("id") ?? ""), 10);
  const rawRoleId = formData.get("role_id");
  const roleId = rawRoleId && String(rawRoleId).trim() ? Number(rawRoleId) : null;
  await updateUserRoleById(
    hname,
    id,
    String(formData.get("role") ?? ""),
    roleId,
  );
}

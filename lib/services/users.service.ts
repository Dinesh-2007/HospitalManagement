import bcrypt from "bcrypt";
import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import {
  getTenantSettings,
  isTenantEnabled,
} from "@/lib/services/super-admin.service";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/api/response";

export async function authenticateStaffUser(
  hname: string,
  username: string,
  password: string,
): Promise<{ username: string; role: string }> {
  const trimmedHname = hname.trim();
  const trimmedUsername = username.trim();
  const trimmedPassword = password.trim();

  if (!trimmedHname || !trimmedUsername || !trimmedPassword) {
    throw new ValidationError("Missing credentials");
  }

  const enabled = await isTenantEnabled(trimmedHname);
  if (!enabled) {
    throw new ForbiddenError("This account has been suspended. Please contact support.");
  }

  const pool = await getTenantDB(trimmedHname);
  await ensureTenantSchema(pool, trimmedHname);

  const res = await pool.query<{ username: string; password: string; role: string }>(
    `SELECT username, password, role FROM users WHERE username = $1 LIMIT 1`,
    [trimmedUsername],
  );

  if (res.rowCount === 0) {
    throw new UnauthorizedError("Invalid username or password");
  }

  const user = res.rows[0];
  const isMatch = await bcrypt.compare(trimmedPassword, user.password);
  if (!isMatch) {
    throw new UnauthorizedError("Invalid username or password");
  }

  return { username: user.username, role: user.role ?? "User" };
}

export async function isTenantAdmin(
  hname: string,
  username: string,
): Promise<boolean> {
  const pool = await getTenantDB(hname);
  try {
    await ensureTenantSchema(pool, hname);
    const res = await pool.query<{ role: string | null }>(
      "SELECT role FROM users WHERE username = $1 LIMIT 1",
      [username],
    );
    return res.rows[0]?.role?.toLowerCase() === "admin";
  } catch {
    return false;
  }
}

export async function listUsers(hname: string) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const res = await pool.query(`
    SELECT u.id, u.username, u.role, u.role_id, r.name AS role_name, u.created_at
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id
    ORDER BY u.id ASC
  `);
  return res.rows;
}

export async function createUser(
  hname: string,
  username: string,
  password: string,
  role = "User",
  roleId: number | null = null,
): Promise<void> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  const cleanRole = role.trim() || "User";

  if (!cleanUser || !cleanPass) {
    throw new ValidationError("Missing fields");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const { max_users } = await getTenantSettings(hname);
  if (max_users !== null && cleanRole.toLowerCase() !== "admin") {
    const countRes = await pool.query<{ count: string }>(
      "SELECT COUNT(*) FROM users WHERE LOWER(role) != 'admin'",
    );
    const currentCount = parseInt(countRes.rows[0]?.count ?? "0", 10);
    if (currentCount >= max_users) {
      throw new ValidationError(
        `User limit reached (max ${max_users}). Contact your administrator to increase the limit.`,
      );
    }
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(cleanPass, salt);

  try {
    await pool.query(
      "INSERT INTO users (username, password, role, role_id) VALUES ($1, $2, $3, $4)",
      [cleanUser, hashedPassword, cleanRole, roleId],
    );
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new ConflictError("Username already exists");
    }
    throw error;
  }
}

export async function deleteUser(hname: string, id: number): Promise<void> {
  if (!Number.isInteger(id)) {
    throw new ValidationError("Invalid id");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const userRes = await pool.query<{ username: string; role: string }>(
    "SELECT username, role FROM users WHERE id = $1",
    [id],
  );
  if (userRes.rows[0]?.role?.toLowerCase() === "admin") {
    throw new ValidationError("Cannot remove admin user");
  }

  await pool.query("DELETE FROM users WHERE id = $1", [id]);
}

export async function updateUserPasswordById(
  hname: string,
  id: number,
  password: string,
): Promise<void> {
  const cleanPass = password.trim();
  if (!Number.isInteger(id) || !cleanPass) {
    throw new ValidationError("Missing fields");
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(cleanPass, salt);

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  await pool.query("UPDATE users SET password = $1 WHERE id = $2", [
    hashedPassword,
    id,
  ]);
}

export async function updateUserRoleById(
  hname: string,
  id: number,
  role: string,
  roleId: number | null = null,
): Promise<void> {
  const cleanRole = role.trim();
  if (!Number.isInteger(id) || !cleanRole) {
    throw new ValidationError("Missing fields");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  await pool.query("UPDATE users SET role = $1, role_id = $2 WHERE id = $3", [
    cleanRole,
    roleId,
    id,
  ]);
}

export async function changeOwnPassword(
  hname: string,
  username: string,
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  const cleanOld = oldPassword.trim();
  const cleanNew = newPassword.trim();
  if (!cleanOld || !cleanNew) {
    throw new ValidationError("Missing password fields");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<{ id: number; password: string }>(
    "SELECT id, password FROM users WHERE username = $1",
    [username],
  );
  if (res.rowCount === 0) {
    throw new NotFoundError("User not found");
  }

  const isMatch = await bcrypt.compare(cleanOld, res.rows[0].password);
  if (!isMatch) {
    throw new ValidationError("Incorrect old password");
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(cleanNew, salt);
  await pool.query("UPDATE users SET password = $1 WHERE username = $2", [
    hashedPassword,
    username,
  ]);
}

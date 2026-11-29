import bcrypt from "bcrypt";
import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import {
  getTenantSettings,
  isTenantEnabled,
} from "@/lib/services/super-admin.service";
import {
  invalidateUserPermissionsCache,
  resolveUserPermissions,
} from "@/lib/services/rbac.service";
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
): Promise<{ id: number; username: string; role: string; role_id: number | null }> {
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

  const res = await pool.query<{
    id: number;
    username: string;
    password: string;
    role: string;
    role_id: number | null;
  }>(
    `SELECT id, username, password, role, role_id FROM users WHERE username = $1 LIMIT 1`,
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

  return {
    id: user.id,
    username: user.username,
    role: user.role ?? "User",
    role_id: user.role_id ?? null,
  };
}

export async function isTenantAdmin(
  hname: string,
  username: string,
): Promise<boolean> {
  try {
    const info = await resolveUserPermissions(hname, username);
    return info.isAdmin;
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
  if (cleanRole.toLowerCase() === "admin") {
    throw new ValidationError("'admin' is a reserved role name");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const { max_users } = await getTenantSettings(hname);
  if (max_users !== null) {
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
    invalidateUserPermissionsCache(hname, cleanUser);
  } catch (error) {
    const pgCode =
      error instanceof Error && "code" in error
        ? (error as { code?: string }).code
        : undefined;
    if (pgCode === "23505") {
      throw new ConflictError("Username already exists");
    }
    if (pgCode === "23503") {
      throw new ValidationError("Selected role does not exist.");
    }
    throw error;
  }
}

export async function deleteUser(hname: string, id: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("Invalid id");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const userRes = await pool.query<{ username: string; role: string }>(
    "SELECT username, role FROM users WHERE id = $1",
    [id],
  );
  if (userRes.rowCount === 0) {
    throw new NotFoundError("User not found");
  }
  if (userRes.rows[0]?.role?.toLowerCase() === "admin") {
    throw new ValidationError("Cannot remove admin user");
  }

  await pool.query("DELETE FROM users WHERE id = $1", [id]);
  invalidateUserPermissionsCache(hname, userRes.rows[0]?.username);
}

export async function updateUserPasswordById(
  hname: string,
  id: number,
  password: string,
): Promise<void> {
  const cleanPass = password.trim();
  if (!Number.isInteger(id) || id <= 0 || !cleanPass) {
    throw new ValidationError("Missing fields");
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(cleanPass, salt);

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const res = await pool.query("UPDATE users SET password = $1 WHERE id = $2", [
    hashedPassword,
    id,
  ]);
  if (res.rowCount === 0) {
    throw new NotFoundError("User not found");
  }
  invalidateUserPermissionsCache(hname);
}

export async function updateUserRoleById(
  hname: string,
  id: number,
  role: string,
  roleId: number | null = null,
): Promise<void> {
  const cleanRole = role.trim();
  if (!Number.isInteger(id) || id <= 0 || !cleanRole) {
    throw new ValidationError("Missing fields");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const existing = await pool.query<{ role: string | null }>(
    "SELECT role FROM users WHERE id = $1 LIMIT 1",
    [id],
  );
  if (existing.rowCount === 0) {
    throw new NotFoundError("User not found");
  }
  const currentIsAdmin = existing.rows[0]?.role?.toLowerCase() === "admin";
  if (currentIsAdmin && cleanRole.toLowerCase() !== "admin") {
    throw new ValidationError("Cannot change role of an admin user");
  }
  if (!currentIsAdmin && cleanRole.toLowerCase() === "admin") {
    throw new ValidationError("'admin' is a reserved role name");
  }

  try {
    await pool.query("UPDATE users SET role = $1, role_id = $2 WHERE id = $3", [
      cleanRole,
      currentIsAdmin ? null : roleId,
      id,
    ]);
    invalidateUserPermissionsCache(hname);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23503"
    ) {
      throw new ValidationError("Selected role does not exist.");
    }
    throw error;
  }
}

export async function updateUserById(
  hname: string,
  id: number,
  input: {
    password?: string;
    role?: string;
    roleId?: number | null;
  },
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("Invalid id");
  }

  const cleanPass = input.password?.trim() ?? "";
  const cleanRole = input.role?.trim();

  if (!cleanPass && cleanRole === undefined && input.roleId === undefined) {
    throw new ValidationError("No update fields provided");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const hashedPassword = cleanPass
    ? await bcrypt.hash(cleanPass, await bcrypt.genSalt(10))
    : null;

  await withTransaction(pool, async (client) => {
    const existing = await client.query<{ role: string | null }>(
      "SELECT role FROM users WHERE id = $1 LIMIT 1",
      [id],
    );
    if (existing.rowCount === 0) {
      throw new NotFoundError("User not found");
    }

    const currentIsAdmin = existing.rows[0]?.role?.toLowerCase() === "admin";

    if (hashedPassword) {
      await client.query("UPDATE users SET password = $1 WHERE id = $2", [
        hashedPassword,
        id,
      ]);
    }

    if (cleanRole !== undefined) {
      if (!cleanRole) {
        throw new ValidationError("Role is required");
      }
      if (currentIsAdmin && cleanRole.toLowerCase() !== "admin") {
        throw new ValidationError("Cannot change role of an admin user");
      }
      if (!currentIsAdmin && cleanRole.toLowerCase() === "admin") {
        throw new ValidationError("'admin' is a reserved role name");
      }

      if (!currentIsAdmin) {
        try {
          await client.query(
            "UPDATE users SET role = $1, role_id = $2 WHERE id = $3",
            [cleanRole, input.roleId ?? null, id],
          );
        } catch (error) {
          if (
            error instanceof Error &&
            "code" in error &&
            (error as { code?: string }).code === "23503"
          ) {
            throw new ValidationError("Selected role does not exist.");
          }
          throw error;
        }
      }
    }
  });
  invalidateUserPermissionsCache(hname);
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

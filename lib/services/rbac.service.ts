import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ConflictError, ValidationError } from "@/lib/api/response";

export type RoleRow = {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
  user_count?: number;
};

export type UserPermissionInfo = {
  isAdmin: boolean;
  /** Allowed page keys. `["*"]` grants full access (admin). */
  allowedPages: string[];
};

export async function getRoles(hname: string): Promise<RoleRow[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<RoleRow>(`
    SELECT r.id, r.name, r.description, r.created_at,
           COUNT(u.id)::int AS user_count
    FROM roles r
    LEFT JOIN users u ON u.role_id = r.id
    GROUP BY r.id, r.name, r.description, r.created_at
    ORDER BY r.created_at ASC
  `);
  return res.rows;
}

export async function createRole(
  hname: string,
  name: string,
  description: string,
): Promise<RoleRow> {
  const safeName = name.trim();
  if (!safeName) throw new ValidationError("Role name is required");
  if (safeName.toLowerCase() === "admin") {
    throw new ValidationError("'admin' is a reserved role name");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  try {
    const res = await pool.query<RoleRow>(
      "INSERT INTO roles (name, description) VALUES ($1, $2) RETURNING *",
      [safeName, description.trim() || null],
    );
    return res.rows[0];
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new ConflictError("A role with this name already exists");
    }
    throw error;
  }
}

export async function updateRole(
  hname: string,
  roleId: number,
  name: string,
  description: string,
): Promise<void> {
  const safeName = name.trim();
  if (!Number.isInteger(roleId) || roleId <= 0) {
    throw new ValidationError("Invalid role id");
  }
  if (!safeName) throw new ValidationError("Role name is required");
  if (safeName.toLowerCase() === "admin") {
    throw new ValidationError("'admin' is a reserved role name");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  try {
    await pool.query("UPDATE roles SET name = $1, description = $2 WHERE id = $3", [
      safeName,
      description.trim() || null,
      roleId,
    ]);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new ConflictError("A role with this name already exists");
    }
    throw error;
  }
}

export async function deleteRole(hname: string, roleId: number): Promise<void> {
  if (!Number.isInteger(roleId) || roleId <= 0) {
    throw new ValidationError("Invalid role id");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    await client.query("UPDATE users SET role_id = NULL WHERE role_id = $1", [roleId]);
    await client.query("DELETE FROM roles WHERE id = $1", [roleId]);
  });
}

export async function getRolePermissions(
  hname: string,
  roleId: number,
): Promise<string[]> {
  if (!Number.isInteger(roleId) || roleId <= 0) {
    throw new ValidationError("Invalid role id");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<{ page_key: string }>(
    "SELECT page_key FROM role_page_permissions WHERE role_id = $1 ORDER BY page_key",
    [roleId],
  );
  return res.rows.map((r) => r.page_key);
}

export async function setRolePermissions(
  hname: string,
  roleId: number,
  pageKeys: string[],
): Promise<void> {
  if (!Number.isInteger(roleId) || roleId <= 0) {
    throw new ValidationError("Invalid role id");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    await client.query("DELETE FROM role_page_permissions WHERE role_id = $1", [roleId]);
    for (const key of pageKeys) {
      const cleanKey = key.trim();
      if (!cleanKey) continue;
      await client.query(
        "INSERT INTO role_page_permissions (role_id, page_key) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [roleId, cleanKey],
      );
    }
  });
}

export async function getUserOverrides(
  hname: string,
  userId: number,
): Promise<string[]> {
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new ValidationError("Invalid userId");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<{ page_key: string }>(
    "SELECT page_key FROM user_page_overrides WHERE user_id = $1 ORDER BY page_key",
    [userId],
  );
  return res.rows.map((r) => r.page_key);
}

export async function setUserOverrides(
  hname: string,
  userId: number,
  pageKeys: string[],
): Promise<void> {
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new ValidationError("Invalid userId");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    await client.query("DELETE FROM user_page_overrides WHERE user_id = $1", [userId]);
    for (const key of pageKeys) {
      const cleanKey = key.trim();
      if (!cleanKey) continue;
      await client.query(
        "INSERT INTO user_page_overrides (user_id, page_key) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [userId, cleanKey],
      );
    }
  });
}

export async function resolveUserPermissions(
  hname: string,
  username: string,
): Promise<UserPermissionInfo> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const userRes = await pool.query<{ id: number; role: string; role_id: number | null }>(
    "SELECT id, role, role_id FROM users WHERE username = $1 LIMIT 1",
    [username],
  );

  if (userRes.rowCount === 0) {
    return { isAdmin: false, allowedPages: [] };
  }

  const user = userRes.rows[0];
  if (user.role?.toLowerCase() === "admin") {
    return { isAdmin: true, allowedPages: ["*"] };
  }

  const allowedSet = new Set<string>();

  if (user.role_id != null) {
    const rolePerms = await pool.query<{ page_key: string }>(
      "SELECT page_key FROM role_page_permissions WHERE role_id = $1",
      [user.role_id],
    );
    for (const row of rolePerms.rows) {
      allowedSet.add(row.page_key);
    }
  }

  const overrides = await pool.query<{ page_key: string }>(
    "SELECT page_key FROM user_page_overrides WHERE user_id = $1",
    [user.id],
  );
  for (const row of overrides.rows) {
    allowedSet.add(row.page_key);
  }

  return { isAdmin: false, allowedPages: [...allowedSet] };
}

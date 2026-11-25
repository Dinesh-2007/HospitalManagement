import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/response";
import { sanitizeAssignablePageKeys } from "@/lib/page-registry";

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
    const res = await pool.query(
      "UPDATE roles SET name = $1, description = $2 WHERE id = $3",
      [safeName, description.trim() || null, roleId],
    );
    if (res.rowCount === 0) {
      throw new NotFoundError("Role not found");
    }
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
    const res = await client.query("DELETE FROM roles WHERE id = $1", [roleId]);
    if (res.rowCount === 0) {
      throw new NotFoundError("Role not found");
    }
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

  const cleanKeys = sanitizeAssignablePageKeys(pageKeys);
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    const exists = await client.query<{ exists: number }>(
      "SELECT 1 AS exists FROM roles WHERE id = $1 LIMIT 1",
      [roleId],
    );
    if (exists.rowCount === 0) {
      throw new NotFoundError("Role not found");
    }

    await client.query("DELETE FROM role_page_permissions WHERE role_id = $1", [roleId]);
    if (cleanKeys.length > 0) {
      await client.query(
        "INSERT INTO role_page_permissions (role_id, page_key) SELECT $1, UNNEST($2::text[]) ON CONFLICT DO NOTHING",
        [roleId, cleanKeys],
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

  const cleanKeys = sanitizeAssignablePageKeys(pageKeys);
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    const exists = await client.query<{ exists: number }>(
      "SELECT 1 AS exists FROM users WHERE id = $1 LIMIT 1",
      [userId],
    );
    if (exists.rowCount === 0) {
      throw new NotFoundError("User not found");
    }

    await client.query("DELETE FROM user_page_overrides WHERE user_id = $1", [userId]);
    if (cleanKeys.length > 0) {
      await client.query(
        "INSERT INTO user_page_overrides (user_id, page_key) SELECT $1, UNNEST($2::text[]) ON CONFLICT DO NOTHING",
        [userId, cleanKeys],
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

  const permsRes =
    user.role_id != null
      ? await pool.query<{ page_key: string }>(
          `
            SELECT page_key FROM role_page_permissions WHERE role_id = $1
            UNION
            SELECT page_key FROM user_page_overrides WHERE user_id = $2
          `,
          [user.role_id, user.id],
        )
      : await pool.query<{ page_key: string }>(
          "SELECT page_key FROM user_page_overrides WHERE user_id = $1",
          [user.id],
        );

  return {
    isAdmin: false,
    allowedPages: permsRes.rows.map((r) => r.page_key),
  };
}

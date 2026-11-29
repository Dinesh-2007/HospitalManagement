import bcrypt from "bcrypt";
import pool, {
  closeTenantPool,
  getSafeDbName,
  getTenantDB,
  withTransaction,
} from "@/lib/db";
import { ensureMainSchema, ensureTenantSchema } from "@/lib/db/schema";
import { signSuperAdminJWT } from "@/lib/auth/jwt";
import { createHospitalTenant } from "@/lib/services/tenant.service";
import { sanitizeAssignablePageKeys } from "@/lib/page-registry";
import { clearCurrencyCache } from "@/lib/currency";
import { clearTimezoneCache } from "@/lib/timezone";
import { invalidateUserPermissionsCache } from "@/lib/services/rbac.service";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/api/response";

const CACHE_TTL_MS = 5 * 60_000;
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6V6b3pW8kQ2N2wKqzY6Kqv3W5v9eF6y";
const SUPER_ADMIN_BOOTSTRAP_LOCK_ID = 74829103;

type CacheEntry<T> = { value: T; expiresAt: number };

declare global {
  var __hsmsTenantEnabledCache: Map<string, CacheEntry<boolean>> | undefined;
  var __hsmsTenantGatesCache: Map<string, CacheEntry<string[]>> | undefined;
  var __hsmsTenantEnabledInflight: Map<string, Promise<boolean>> | undefined;
  var __hsmsTenantGatesInflight: Map<string, Promise<string[]>> | undefined;
}

const tenantEnabledCache =
  globalThis.__hsmsTenantEnabledCache ?? new Map<string, CacheEntry<boolean>>();
const tenantGatesCache =
  globalThis.__hsmsTenantGatesCache ?? new Map<string, CacheEntry<string[]>>();
const tenantEnabledInflight =
  globalThis.__hsmsTenantEnabledInflight ?? new Map<string, Promise<boolean>>();
const tenantGatesInflight =
  globalThis.__hsmsTenantGatesInflight ?? new Map<string, Promise<string[]>>();

globalThis.__hsmsTenantEnabledCache = tenantEnabledCache;
globalThis.__hsmsTenantGatesCache = tenantGatesCache;
globalThis.__hsmsTenantEnabledInflight = tenantEnabledInflight;
globalThis.__hsmsTenantGatesInflight = tenantGatesInflight;

function normalizeCacheKey(siteName: string): string {
  return siteName.trim().toLowerCase();
}

export function invalidateTenantCache(siteName: string): void {
  const key = normalizeCacheKey(siteName);
  tenantEnabledCache.delete(key);
  tenantGatesCache.delete(key);
}

export type TenantRow = {
  id: number;
  hospital_name: string;
  admin_mail: string;
  creator_name: string;
  site_name: string;
  phone_number: string;
  country: string | null;
  timezone: string;
  currency_code: string;
  currency_name: string;
  currency_symbol: string;
  created_at: string;
  is_enabled: boolean;
  max_users: number | null;
  notes: string | null;
  feature_gate_count?: number;
};

export type TenantSettings = {
  is_enabled: boolean;
  max_users: number | null;
  notes: string | null;
};

export type PageGroupRow = {
  id: number;
  name: string;
  description: string | null;
  page_keys: string[];
  created_at: string;
};

export type SuperAdminRow = {
  id: number;
  username: string;
  created_at: string;
};

export type AuditLogRow = {
  id: number;
  actor: string;
  actor_type: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

export async function getSuperAdminCount(): Promise<number> {
  await ensureMainSchema(pool);
  const res = await pool.query<{ count: string }>("SELECT COUNT(*) FROM super_admins");
  return parseInt(res.rows[0]?.count ?? "0", 10);
}

async function assertTenantExists(siteName: string): Promise<void> {
  const exists = await pool.query<{ exists: number }>(
    "SELECT 1 AS exists FROM hospitals WHERE site_name = $1 LIMIT 1",
    [siteName],
  );
  if (exists.rowCount === 0) {
    throw new NotFoundError("Tenant not found");
  }
}

export async function authenticateSuperAdmin(
  username: string,
  password: string,
): Promise<{ username: string; token: string }> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (!cleanUser || !cleanPass) {
    throw new ValidationError("Missing credentials");
  }

  await ensureMainSchema(pool);

  const res = await pool.query<{ password_hash: string }>(
    "SELECT password_hash FROM super_admins WHERE username = $1 LIMIT 1",
    [cleanUser],
  );
  const record = res.rows[0];
  if (!record) {
    const anyAdminRes = await pool.query<{ exists: number }>(
      "SELECT 1 AS exists FROM super_admins LIMIT 1",
    );
    if (anyAdminRes.rowCount === 0) {
      const bootstrapped = await withTransaction(pool, async (client) => {
        await client.query("SELECT pg_advisory_xact_lock($1)", [
          SUPER_ADMIN_BOOTSTRAP_LOCK_ID,
        ]);
        const countRes = await client.query<{ count: string }>(
          "SELECT COUNT(*) FROM super_admins",
        );
        const count = parseInt(countRes.rows[0]?.count ?? "0", 10);
        if (count !== 0) {
          return false;
        }
        if (cleanPass.length < 8) {
          throw new ValidationError(
            "Initial Super Admin password must be at least 8 characters.",
          );
        }
        const salt = await bcrypt.genSalt(12);
        const hash = await bcrypt.hash(cleanPass, salt);
        await client.query(
          "INSERT INTO super_admins (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING",
          [cleanUser, hash],
        );
        return true;
      });
      if (bootstrapped) {
        const token = await signSuperAdminJWT(cleanUser);
        return { username: cleanUser, token };
      }
    }

    await bcrypt.compare(cleanPass, DUMMY_BCRYPT_HASH);
    throw new UnauthorizedError("Invalid credentials");
  }

  const isMatch = await bcrypt.compare(cleanPass, record.password_hash);
  if (!isMatch) {
    throw new UnauthorizedError("Invalid credentials");
  }

  const token = await signSuperAdminJWT(cleanUser);
  return { username: cleanUser, token };
}

export async function getAllTenants(): Promise<TenantRow[]> {
  await ensureMainSchema(pool);

  const res = await pool.query<TenantRow>(`
    SELECT
      h.*,
      COALESCE(ts.is_enabled, TRUE) AS is_enabled,
      ts.max_users,
      ts.notes,
      COALESCE(tfg.feature_gate_count, 0) AS feature_gate_count
    FROM hospitals h
    LEFT JOIN tenant_settings ts ON ts.site_name = h.site_name
    LEFT JOIN (
      SELECT site_name, COUNT(*)::int AS feature_gate_count
      FROM tenant_feature_gates
      GROUP BY site_name
    ) tfg ON tfg.site_name = h.site_name
    ORDER BY h.created_at DESC
  `);

  return res.rows;
}

export async function getTenantSettings(siteName: string): Promise<TenantSettings> {
  await ensureMainSchema(pool);
  const res = await pool.query<TenantSettings>(
    "SELECT is_enabled, max_users, notes FROM tenant_settings WHERE site_name = $1",
    [siteName],
  );
  return res.rows[0] ?? { is_enabled: true, max_users: null, notes: null };
}

export async function upsertTenantSettings(
  siteName: string,
  settings: { is_enabled?: boolean; max_users?: number | null; notes?: string | null },
): Promise<void> {
  await ensureMainSchema(pool);
  await assertTenantExists(siteName);

  const hasEnabled = settings.is_enabled !== undefined;
  const hasMaxUsers = settings.max_users !== undefined;
  const hasNotes = settings.notes !== undefined;

  await pool.query(
    `
      INSERT INTO tenant_settings (site_name, is_enabled, max_users, notes, updated_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (site_name) DO UPDATE SET
        is_enabled = CASE WHEN $5 THEN EXCLUDED.is_enabled ELSE tenant_settings.is_enabled END,
        max_users = CASE WHEN $6 THEN EXCLUDED.max_users ELSE tenant_settings.max_users END,
        notes = CASE WHEN $7 THEN EXCLUDED.notes ELSE tenant_settings.notes END,
        updated_at = NOW()
    `,
    [
      siteName,
      settings.is_enabled ?? true,
      settings.max_users ?? null,
      settings.notes ?? null,
      hasEnabled,
      hasMaxUsers,
      hasNotes,
    ],
  );

  invalidateTenantCache(siteName);
}

export async function isTenantEnabled(siteName: string): Promise<boolean> {
  const cacheKey = normalizeCacheKey(siteName);
  const cached = tenantEnabledCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const inflight = tenantEnabledInflight.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const promise = (async () => {
    try {
      await ensureMainSchema(pool);
      const res = await pool.query<{ is_enabled: boolean }>(
        "SELECT is_enabled FROM tenant_settings WHERE site_name = $1 LIMIT 1",
        [siteName],
      );
      const enabled = res.rows[0]?.is_enabled !== false;
      tenantEnabledCache.set(cacheKey, {
        value: enabled,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return enabled;
    } finally {
      tenantEnabledInflight.delete(cacheKey);
    }
  })();

  tenantEnabledInflight.set(cacheKey, promise);
  return promise;
}

export async function getTenantFeatureGates(siteName: string): Promise<string[]> {
  const cacheKey = normalizeCacheKey(siteName);
  const cached = tenantGatesCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const inflight = tenantGatesInflight.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const promise = (async () => {
    try {
      await ensureMainSchema(pool);
      const res = await pool.query<{ page_key: string }>(
        "SELECT page_key FROM tenant_feature_gates WHERE site_name = $1 ORDER BY page_key",
        [siteName],
      );
      const gates = res.rows.map((r) => r.page_key);
      tenantGatesCache.set(cacheKey, {
        value: gates,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return gates;
    } finally {
      tenantGatesInflight.delete(cacheKey);
    }
  })();

  tenantGatesInflight.set(cacheKey, promise);
  return promise;
}

export async function setTenantFeatureGates(
  siteName: string,
  pageKeys: string[],
): Promise<void> {
  await ensureMainSchema(pool);
  await assertTenantExists(siteName);

  const cleanKeys = sanitizeAssignablePageKeys(pageKeys);

  await withTransaction(pool, async (client) => {
    await client.query("DELETE FROM tenant_feature_gates WHERE site_name = $1", [siteName]);
    if (cleanKeys.length > 0) {
      await client.query(
        "INSERT INTO tenant_feature_gates (site_name, page_key) SELECT $1, UNNEST($2::text[]) ON CONFLICT DO NOTHING",
        [siteName, cleanKeys],
      );
    }
  });

  invalidateTenantCache(siteName);
}

export async function createTenantFromSuperAdmin(data: {
  hospitalName: string;
  adminMail: string;
  password: string;
  creatorName?: string;
  siteName: string;
  phoneNumber?: string;
  country?: string;
  timezone?: string;
  currencyCode?: string;
  currencyName?: string;
  currencySymbol?: string;
  maxUsers?: number | null;
  notes?: string | null;
  featureKeys?: string[];
}): Promise<{ siteName: string }> {
  const cleanSiteName = data.siteName.trim();
  if (!cleanSiteName) {
    throw new ValidationError("Site name is required.");
  }

  await ensureMainSchema(pool);
  const existing = await pool.query<{ exists: number }>(
    "SELECT 1 AS exists FROM hospitals WHERE site_name = $1 LIMIT 1",
    [cleanSiteName],
  );
  if ((existing.rowCount ?? 0) > 0) {
    throw new ConflictError("A tenant with this site name already exists.");
  }

  const { siteName } = await createHospitalTenant({
    hospitalName: data.hospitalName,
    adminMail: data.adminMail,
    password: data.password,
    creatorName: data.creatorName ?? "",
    siteName: cleanSiteName,
    phoneNumber: data.phoneNumber ?? "",
    country: data.country ?? "",
    timezone: data.timezone ?? "Asia/Kolkata",
    currencyCode: data.currencyCode ?? "INR",
    currencyName: data.currencyName ?? "Indian Rupee",
    currencySymbol: data.currencySymbol ?? "₹",
  });

  await upsertTenantSettings(siteName, {
    is_enabled: true,
    max_users: data.maxUsers ?? null,
    notes: data.notes ?? null,
  });

  if (data.featureKeys && data.featureKeys.length > 0) {
    await setTenantFeatureGates(siteName, data.featureKeys);
  }

  invalidateTenantCache(siteName);
  return { siteName };
}

export async function deleteTenant(
  siteName: string,
  options?: { dropDatabase?: boolean },
): Promise<void> {
  await ensureMainSchema(pool);
  const res = await pool.query("DELETE FROM hospitals WHERE site_name = $1", [siteName]);
  if (res.rowCount === 0) {
    throw new NotFoundError("Tenant not found");
  }
  invalidateTenantCache(siteName);
  invalidateUserPermissionsCache(siteName);
  clearTimezoneCache(siteName);
  clearCurrencyCache(siteName);
  await closeTenantPool(siteName);

  if (options?.dropDatabase) {
    const safeDbName = getSafeDbName(siteName);
    try {
      await pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [safeDbName],
      );
      await pool.query(`DROP DATABASE IF EXISTS "${safeDbName}"`);
    } catch (error) {
      console.error(`[deleteTenant] Failed to drop database ${safeDbName}:`, error);
    }
  }
}

export async function updateTenantDetails(
  siteName: string,
  data: {
    hospitalName?: string;
    adminMail?: string;
    phoneNumber?: string;
    country?: string | null;
    timezone?: string;
    currencyCode?: string;
    currencyName?: string;
    currencySymbol?: string;
  },
): Promise<void> {
  await ensureMainSchema(pool);

  const updates: string[] = [];
  const values: unknown[] = [];

  const pushField = (col: string, val: unknown) => {
    values.push(val);
    updates.push(`${col} = $${values.length}`);
  };

  if (data.hospitalName !== undefined) {
    const v = data.hospitalName.trim();
    if (!v) throw new ValidationError("Hospital name cannot be empty");
    pushField("hospital_name", v);
  }
  if (data.adminMail !== undefined) {
    const v = data.adminMail.trim();
    if (!v) throw new ValidationError("Admin email cannot be empty");
    pushField("admin_mail", v);
  }
  if (data.phoneNumber !== undefined) {
    pushField("phone_number", data.phoneNumber.trim());
  }
  if (data.country !== undefined) {
    pushField("country", data.country?.trim() || null);
  }
  if (data.timezone !== undefined) {
    const v = data.timezone.trim();
    if (!v) throw new ValidationError("Timezone cannot be empty");
    pushField("timezone", v);
  }
  if (data.currencyCode !== undefined) {
    const v = data.currencyCode.trim();
    if (!v) throw new ValidationError("Currency code cannot be empty");
    pushField("currency_code", v);
  }
  if (data.currencyName !== undefined) {
    const v = data.currencyName.trim();
    if (!v) throw new ValidationError("Currency name cannot be empty");
    pushField("currency_name", v);
  }
  if (data.currencySymbol !== undefined) {
    const v = data.currencySymbol.trim();
    if (!v) throw new ValidationError("Currency symbol cannot be empty");
    pushField("currency_symbol", v);
  }

  if (updates.length === 0) {
    throw new ValidationError("No fields provided to update");
  }

  values.push(siteName);
  const res = await pool.query(
    `UPDATE hospitals SET ${updates.join(", ")} WHERE site_name = $${values.length}`,
    values,
  );
  if (res.rowCount === 0) {
    throw new NotFoundError("Tenant not found");
  }
  clearTimezoneCache(siteName);
  clearCurrencyCache(siteName);
}

export async function resetTenantAdminPassword(
  siteName: string,
  newPassword: string,
): Promise<void> {
  const cleanPass = newPassword.trim();
  if (cleanPass.length < 8) {
    throw new ValidationError("New password must be at least 8 characters.");
  }

  await ensureMainSchema(pool);
  await assertTenantExists(siteName);

  const tenantPool = await getTenantDB(siteName);
  await ensureTenantSchema(tenantPool, siteName);

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(cleanPass, salt);

  const res = await tenantPool.query(
    "UPDATE users SET password = $1 WHERE LOWER(role) = 'admin'",
    [hashedPassword],
  );
  if (res.rowCount === 0) {
    throw new NotFoundError("No admin user found for this tenant");
  }
}

export async function listSuperAdmins(): Promise<SuperAdminRow[]> {
  await ensureMainSchema(pool);
  const res = await pool.query<SuperAdminRow>(
    "SELECT id, username, created_at FROM super_admins ORDER BY created_at ASC, id ASC",
  );
  return res.rows;
}

export async function createSuperAdmin(
  username: string,
  password: string,
): Promise<SuperAdminRow> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (!cleanUser) throw new ValidationError("Username is required.");
  if (cleanPass.length < 8) {
    throw new ValidationError("Password must be at least 8 characters.");
  }

  await ensureMainSchema(pool);
  const salt = await bcrypt.genSalt(12);
  const hash = await bcrypt.hash(cleanPass, salt);

  try {
    const res = await pool.query<SuperAdminRow>(
      "INSERT INTO super_admins (username, password_hash) VALUES ($1, $2) RETURNING id, username, created_at",
      [cleanUser, hash],
    );
    return res.rows[0];
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new ConflictError("A Super Admin with this username already exists");
    }
    throw error;
  }
}

export async function changeSuperAdminPassword(
  username: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const cleanCurrent = currentPassword.trim();
  const cleanNew = newPassword.trim();
  if (!cleanCurrent || !cleanNew) {
    throw new ValidationError("Current and new passwords are required.");
  }
  if (cleanNew.length < 8) {
    throw new ValidationError("New password must be at least 8 characters.");
  }

  await ensureMainSchema(pool);
  const res = await pool.query<{ id: number; password_hash: string }>(
    "SELECT id, password_hash FROM super_admins WHERE username = $1 LIMIT 1",
    [username],
  );
  const record = res.rows[0];
  if (!record) {
    throw new NotFoundError("Super Admin account not found");
  }

  const isMatch = await bcrypt.compare(cleanCurrent, record.password_hash);
  if (!isMatch) {
    throw new UnauthorizedError("Current password is incorrect");
  }

  const salt = await bcrypt.genSalt(12);
  const hash = await bcrypt.hash(cleanNew, salt);
  await pool.query("UPDATE super_admins SET password_hash = $1 WHERE id = $2", [
    hash,
    record.id,
  ]);
}

export async function deleteSuperAdmin(
  id: number,
  actingUsername: string,
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("Invalid Super Admin id");
  }

  await ensureMainSchema(pool);

  await withTransaction(pool, async (client) => {
    const targetRes = await client.query<{ id: number; username: string }>(
      "SELECT id, username FROM super_admins WHERE id = $1 LIMIT 1",
      [id],
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new NotFoundError("Super Admin not found");
    }
    if (target.username === actingUsername) {
      throw new ValidationError("You cannot delete your own active account");
    }

    const countRes = await client.query<{ count: string }>(
      "SELECT COUNT(*) FROM super_admins",
    );
    const count = parseInt(countRes.rows[0]?.count ?? "0", 10);
    if (count <= 1) {
      throw new ValidationError("Cannot delete the last remaining Super Admin");
    }

    await client.query("DELETE FROM super_admins WHERE id = $1", [id]);
  });
}

export async function recordAuditLog(input: {
  actor: string;
  actorType?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await ensureMainSchema(pool);
    await pool.query(
      `
        INSERT INTO audit_logs (actor, actor_type, action, target_type, target_id, details)
        VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [
        input.actor,
        input.actorType ?? "super_admin",
        input.action,
        input.targetType ?? null,
        input.targetId ?? null,
        input.details ? JSON.stringify(input.details) : null,
      ],
    );
  } catch (error) {
    console.error("[audit_logs]", error);
  }
}

export async function listAuditLogs(options?: {
  limit?: number;
  offset?: number;
  action?: string;
  actor?: string;
}): Promise<{ logs: AuditLogRow[]; total: number }> {
  await ensureMainSchema(pool);

  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
  const offset = Math.max(options?.offset ?? 0, 0);
  const filters: string[] = [];
  const params: unknown[] = [];

  if (options?.action?.trim()) {
    params.push(`%${options.action.trim()}%`);
    filters.push(`action ILIKE $${params.length}`);
  }
  if (options?.actor?.trim()) {
    params.push(`%${options.actor.trim()}%`);
    filters.push(`actor ILIKE $${params.length}`);
  }

  const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";

  const countRes = await pool.query<{ count: string }>(
    `SELECT COUNT(*) FROM audit_logs ${whereClause}`,
    params,
  );
  const total = parseInt(countRes.rows[0]?.count ?? "0", 10);

  const listParams = [...params, limit, offset];
  const rowsRes = await pool.query<AuditLogRow>(
    `
      SELECT id, actor, actor_type, action, target_type, target_id, details, created_at
      FROM audit_logs
      ${whereClause}
      ORDER BY created_at DESC, id DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
    `,
    listParams,
  );

  return { logs: rowsRes.rows, total };
}

export async function getPageGroups(): Promise<PageGroupRow[]> {
  await ensureMainSchema(pool);
  const res = await pool.query<PageGroupRow>(
    "SELECT * FROM page_groups ORDER BY name ASC",
  );
  return res.rows;
}

export async function createPageGroup(
  name: string,
  description: string,
  pageKeys: string[],
): Promise<PageGroupRow> {
  const cleanName = name.trim();
  if (!cleanName) throw new ValidationError("Group name is required");
  const cleanKeys = sanitizeAssignablePageKeys(pageKeys);

  await ensureMainSchema(pool);
  try {
    const res = await pool.query<PageGroupRow>(
      "INSERT INTO page_groups (name, description, page_keys) VALUES ($1, $2, $3) RETURNING *",
      [cleanName, description.trim() || null, cleanKeys],
    );
    return res.rows[0];
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new ConflictError("A page group with this name already exists");
    }
    throw error;
  }
}

export async function updatePageGroup(
  id: number,
  name: string,
  description: string,
  pageKeys: string[],
): Promise<void> {
  const cleanName = name.trim();
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError("Invalid id");
  if (!cleanName) throw new ValidationError("Group name is required");
  const cleanKeys = sanitizeAssignablePageKeys(pageKeys);

  await ensureMainSchema(pool);
  try {
    const res = await pool.query(
      "UPDATE page_groups SET name = $1, description = $2, page_keys = $3 WHERE id = $4",
      [cleanName, description.trim() || null, cleanKeys, id],
    );
    if (res.rowCount === 0) {
      throw new NotFoundError("Page group not found");
    }
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new ConflictError("A page group with this name already exists");
    }
    throw error;
  }
}

export async function deletePageGroup(id: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError("Invalid id");
  await ensureMainSchema(pool);
  const res = await pool.query("DELETE FROM page_groups WHERE id = $1", [id]);
  if (res.rowCount === 0) {
    throw new NotFoundError("Page group not found");
  }
}

import bcrypt from "bcrypt";
import pool, { withTransaction } from "@/lib/db";
import { ensureMainSchema } from "@/lib/db/schema";
import { signSuperAdminJWT } from "@/lib/auth/jwt";
import { createHospitalTenant } from "@/lib/services/tenant.service";
import {
  ConflictError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/api/response";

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

export async function getSuperAdminCount(): Promise<number> {
  await ensureMainSchema(pool);
  const res = await pool.query<{ count: string }>("SELECT COUNT(*) FROM super_admins");
  return parseInt(res.rows[0]?.count ?? "0", 10);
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

  const count = await getSuperAdminCount();
  if (count === 0) {
    const salt = await bcrypt.genSalt(12);
    const hash = await bcrypt.hash(cleanPass, salt);
    await pool.query(
      "INSERT INTO super_admins (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING",
      [cleanUser, hash],
    );
  }

  const res = await pool.query<{ password_hash: string }>(
    "SELECT password_hash FROM super_admins WHERE username = $1 LIMIT 1",
    [cleanUser],
  );
  const record = res.rows[0];
  if (!record) {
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
      (SELECT COUNT(*) FROM tenant_feature_gates tfg WHERE tfg.site_name = h.site_name)::int AS feature_gate_count
    FROM hospitals h
    LEFT JOIN tenant_settings ts ON ts.site_name = h.site_name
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

  await pool.query(
    `
      INSERT INTO tenant_settings (site_name, is_enabled, max_users, notes, updated_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (site_name) DO UPDATE SET
        is_enabled = EXCLUDED.is_enabled,
        max_users = EXCLUDED.max_users,
        notes = EXCLUDED.notes,
        updated_at = NOW()
    `,
    [
      siteName,
      settings.is_enabled ?? true,
      settings.max_users ?? null,
      settings.notes ?? null,
    ],
  );
}

export async function isTenantEnabled(siteName: string): Promise<boolean> {
  await ensureMainSchema(pool);
  const res = await pool.query<{ is_enabled: boolean }>(
    "SELECT is_enabled FROM tenant_settings WHERE site_name = $1 LIMIT 1",
    [siteName],
  );
  return res.rows[0]?.is_enabled !== false;
}

export async function getTenantFeatureGates(siteName: string): Promise<string[]> {
  await ensureMainSchema(pool);
  const res = await pool.query<{ page_key: string }>(
    "SELECT page_key FROM tenant_feature_gates WHERE site_name = $1 ORDER BY page_key",
    [siteName],
  );
  return res.rows.map((r) => r.page_key);
}

export async function setTenantFeatureGates(
  siteName: string,
  pageKeys: string[],
): Promise<void> {
  await ensureMainSchema(pool);

  await withTransaction(pool, async (client) => {
    await client.query("DELETE FROM tenant_feature_gates WHERE site_name = $1", [siteName]);
    for (const key of pageKeys) {
      const cleanKey = key.trim();
      if (!cleanKey) continue;
      await client.query(
        "INSERT INTO tenant_feature_gates (site_name, page_key) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [siteName, cleanKey],
      );
    }
  });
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
}): Promise<{ siteName: string }> {
  const { siteName } = await createHospitalTenant({
    hospitalName: data.hospitalName,
    adminMail: data.adminMail,
    password: data.password,
    creatorName: data.creatorName ?? "",
    siteName: data.siteName,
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

  return { siteName };
}

export async function deleteTenant(siteName: string): Promise<void> {
  await ensureMainSchema(pool);
  await pool.query("DELETE FROM hospitals WHERE site_name = $1", [siteName]);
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

  await ensureMainSchema(pool);
  try {
    const res = await pool.query<PageGroupRow>(
      "INSERT INTO page_groups (name, description, page_keys) VALUES ($1, $2, $3) RETURNING *",
      [cleanName, description.trim() || null, pageKeys],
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

  await ensureMainSchema(pool);
  try {
    await pool.query(
      "UPDATE page_groups SET name = $1, description = $2, page_keys = $3 WHERE id = $4",
      [cleanName, description.trim() || null, pageKeys, id],
    );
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
  await pool.query("DELETE FROM page_groups WHERE id = $1", [id]);
}

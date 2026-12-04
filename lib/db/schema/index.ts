import type { Pool, PoolClient } from "pg";
import { getSafeDbName } from "@/lib/db/pool";
import { ensureMainSchema as runMainSchema } from "@/lib/db/schema/main";
import { ensureUsersSchema } from "@/lib/db/schema/users";
import { ensureRbacSchema } from "@/lib/db/schema/rbac";
import { ensurePatientsSchema } from "@/lib/db/schema/patients";
import { ensureAppointmentsSchema } from "@/lib/db/schema/appointments";
import { ensureClinicalSchema } from "@/lib/db/schema/clinical";
import { ensurePharmacySchema } from "@/lib/db/schema/pharmacy";
import { ensureBillingSchema } from "@/lib/db/schema/billing";
import { ensureInfrastructureSchema } from "@/lib/db/schema/infrastructure";
import { ensureConsultationFeeSchema } from "@/lib/db/schema/consultation-fee";
import { ensureMealPlanSchema } from "@/lib/db/schema/meal-plan";
import { ensureResourceManagementSchema } from "@/lib/db/schema/resource-management";

export { ensureDynamicMasterTable, type DynamicFormField } from "@/lib/db/schema/masters";

export const CURRENT_MAIN_SCHEMA_VERSION = 1;
export const CURRENT_TENANT_SCHEMA_VERSION = 5;

declare global {
  var __hsmsMainSchemaPromise: Promise<void> | undefined;
  var __hsmsTenantSchemaPromises: Map<string, Promise<void>> | undefined;
}

const tenantSchemaPromises =
  globalThis.__hsmsTenantSchemaPromises ?? new Map<string, Promise<void>>();
globalThis.__hsmsTenantSchemaPromises = tenantSchemaPromises;

async function readSchemaVersion(db: Pool | PoolClient): Promise<number> {
  try {
    const res = await db.query<{ version: number }>(
      `SELECT version FROM _hsms_schema_meta WHERE id = 1 LIMIT 1`,
    );
    return Number(res.rows[0]?.version ?? 0);
  } catch (err) {
    if (
      err instanceof Error &&
      "code" in err &&
      (err as { code?: string }).code === "42P01"
    ) {
      return 0;
    }
    throw err;
  }
}

async function writeSchemaVersion(
  db: Pool | PoolClient,
  version: number,
): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS _hsms_schema_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(
    `
      INSERT INTO _hsms_schema_meta (id, version, updated_at)
      VALUES (1, $1, NOW())
      ON CONFLICT (id) DO UPDATE
      SET version = EXCLUDED.version, updated_at = NOW()
    `,
    [version],
  );
}

export async function ensureMainSchema(
  pool: Pool,
  options?: { force?: boolean },
): Promise<void> {
  const mainKey = `main:v${CURRENT_MAIN_SCHEMA_VERSION}`;
  if (!options?.force) {
    const existing = tenantSchemaPromises.get(mainKey);
    if (existing) {
      return existing;
    }
  }

  const run = (async () => {
    if (!options?.force) {
      const currentVersion = await readSchemaVersion(pool);
      if (currentVersion >= CURRENT_MAIN_SCHEMA_VERSION) {
        return;
      }
    }
    const client = await pool.connect();
    try {
      await runMainSchema(client);
      await writeSchemaVersion(client, CURRENT_MAIN_SCHEMA_VERSION);
    } finally {
      client.release();
    }
  })().catch((err) => {
    tenantSchemaPromises.delete(mainKey);
    throw err;
  });

  tenantSchemaPromises.set(mainKey, run);
  globalThis.__hsmsMainSchemaPromise = run;
  return run;
}

export async function ensureTenantSchema(
  pool: Pool,
  hospitalName: string,
  options?: { force?: boolean },
): Promise<void> {
  const key = `${getSafeDbName(hospitalName)}:v${CURRENT_TENANT_SCHEMA_VERSION}`;
  if (!options?.force) {
    const existing = tenantSchemaPromises.get(key);
    if (existing) {
      return existing;
    }
  }

  const promise = (async () => {
    if (!options?.force) {
      const currentVersion = await readSchemaVersion(pool);
      if (currentVersion >= CURRENT_TENANT_SCHEMA_VERSION) {
        return;
      }
    }

    const client = await pool.connect();
    try {
      await ensureUsersSchema(client);
      await ensureRbacSchema(client);
      await ensurePatientsSchema(client);
      await ensureAppointmentsSchema(client);
      await ensureClinicalSchema(client);
      await ensurePharmacySchema(client);
      await ensureBillingSchema(client);
      await ensureInfrastructureSchema(client);
      await ensureConsultationFeeSchema(client);
      await ensureMealPlanSchema(client);
      await ensureResourceManagementSchema(client);
      await writeSchemaVersion(client, CURRENT_TENANT_SCHEMA_VERSION);
    } finally {
      client.release();
    }
  })().catch((err) => {
    tenantSchemaPromises.delete(key);
    throw err;
  });

  tenantSchemaPromises.set(key, promise);
  return promise;
}

export async function getTenantSchemaStatus(pool: Pool): Promise<{
  initialized: boolean;
  currentVersion: number;
  targetVersion: number;
}> {
  const currentVersion = await readSchemaVersion(pool);
  return {
    initialized: currentVersion >= CURRENT_TENANT_SCHEMA_VERSION,
    currentVersion,
    targetVersion: CURRENT_TENANT_SCHEMA_VERSION,
  };
}

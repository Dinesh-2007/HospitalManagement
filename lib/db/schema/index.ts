import type { Pool } from "pg";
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

export { ensureDynamicMasterTable, type DynamicFormField } from "@/lib/db/schema/masters";

declare global {
  var __hsmsMainSchemaPromise: Promise<void> | undefined;
  var __hsmsTenantSchemaPromises: Map<string, Promise<void>> | undefined;
}

const tenantSchemaPromises =
  globalThis.__hsmsTenantSchemaPromises ?? new Map<string, Promise<void>>();

if (process.env.NODE_ENV !== "production") {
  globalThis.__hsmsTenantSchemaPromises = tenantSchemaPromises;
}

export async function ensureMainSchema(pool: Pool): Promise<void> {
  if (!globalThis.__hsmsMainSchemaPromise) {
    globalThis.__hsmsMainSchemaPromise = runMainSchema(pool).catch((err) => {
      globalThis.__hsmsMainSchemaPromise = undefined;
      throw err;
    });
  }
  return globalThis.__hsmsMainSchemaPromise;
}

export async function ensureTenantSchema(
  pool: Pool,
  hospitalName: string,
): Promise<void> {
  const key = getSafeDbName(hospitalName);
  const existing = tenantSchemaPromises.get(key);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    await ensureUsersSchema(pool);
    await ensureRbacSchema(pool);
    await ensurePatientsSchema(pool);
    await ensureAppointmentsSchema(pool);
    await ensureClinicalSchema(pool);
    await ensurePharmacySchema(pool);
    await ensureBillingSchema(pool);
    await ensureInfrastructureSchema(pool);
  })().catch((err) => {
    tenantSchemaPromises.delete(key);
    throw err;
  });

  tenantSchemaPromises.set(key, promise);
  return promise;
}

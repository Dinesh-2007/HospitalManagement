import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const TABLE = quoteIdentifier("patient_registration");

export async function ensureSharedFamilyMobileAllowed(
  pool: Pool | PoolClient,
): Promise<void> {
  // 1. Drop any unique constraint covering `mobile` on patient_registration
  const constraints = await pool.query<{ conname: string }>(
    `SELECT c.conname
     FROM pg_constraint c
     JOIN pg_class t ON t.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'patient_registration'
       AND c.contype = 'u'
       AND EXISTS (
         SELECT 1
         FROM pg_attribute a
         WHERE a.attrelid = t.oid
           AND a.attnum = ANY(c.conkey)
           AND a.attname = 'mobile'
       )`,
  );
  for (const row of constraints.rows) {
    await pool.query(
      `ALTER TABLE ${TABLE} DROP CONSTRAINT IF EXISTS ${quoteIdentifier(row.conname)} CASCADE`,
    );
  }

  // 2. Drop any standalone non-partial unique index covering `mobile`
  const indexes = await pool.query<{ indexname: string }>(
    `SELECT i.relname AS indexname
     FROM pg_index ix
     JOIN pg_class t ON t.oid = ix.indrelid
     JOIN pg_class i ON i.oid = ix.indexrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'patient_registration'
       AND ix.indisunique = true
       AND ix.indisprimary = false
       AND ix.indpred IS NULL
       AND EXISTS (
         SELECT 1
         FROM pg_attribute a
         WHERE a.attrelid = t.oid
           AND a.attnum = ANY(ix.indkey)
           AND a.attname = 'mobile'
       )`,
  );
  for (const row of indexes.rows) {
    await pool.query(
      `DROP INDEX IF EXISTS ${quoteIdentifier(row.indexname)} CASCADE`,
    );
  }

  // 3. Enforce unique mobile only for primary standalone accounts (not linked family members)
  try {
    await pool.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS patient_registration_primary_mobile_uidx
       ON ${TABLE} (mobile)
       WHERE mobile IS NOT NULL AND TRIM(mobile) <> ''
         AND (linked_patient_id IS NULL OR TRIM(linked_patient_id) = '')`,
    );
  } catch {
    // Ignore if duplicate primary legacy mobile rows exist
  }
}

export async function ensurePatientsSchema(pool: Pool | PoolClient): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      id BIGSERIAL PRIMARY KEY,
      patient_id TEXT,
      first_name TEXT,
      last_name TEXT,
      patient_name TEXT,
      dob DATE,
      gender TEXT,
      address TEXT,
      country TEXT,
      state TEXT,
      city TEXT,
      zip_code TEXT,
      email TEXT,
      phone_office TEXT,
      phone_resi TEXT,
      mobile TEXT,
      mobile_country_code TEXT,
      hn_number TEXT,
      number_of_visits NUMERIC,
      last_visit_date_time TIMESTAMP,
      last_visit_doctor_name TEXT,
      profession TEXT,
      patient_type TEXT,
      preferred_payment_type TEXT,
      mediclaim_policy_available TEXT,
      policy_details TEXT,
      linked_patient_id TEXT,
      relationship_ship_linked_patient TEXT,
      active_from TIMESTAMP,
      inactive_from TIMESTAMP,
      inactive_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE ${TABLE}
      ADD COLUMN IF NOT EXISTS patient_id TEXT,
      ADD COLUMN IF NOT EXISTS dob DATE,
      ADD COLUMN IF NOT EXISTS gender TEXT,
      ADD COLUMN IF NOT EXISTS mobile TEXT,
      ADD COLUMN IF NOT EXISTS mobile_country_code TEXT,
      ADD COLUMN IF NOT EXISTS first_name TEXT,
      ADD COLUMN IF NOT EXISTS last_name TEXT,
      ADD COLUMN IF NOT EXISTS patient_type TEXT,
      ADD COLUMN IF NOT EXISTS linked_patient_id TEXT,
      ADD COLUMN IF NOT EXISTS relationship_ship_linked_patient TEXT
  `);

  await pool.query(
    `UPDATE ${TABLE} SET first_name = patient_name WHERE first_name IS NULL AND patient_name IS NOT NULL AND patient_name <> ''`,
  );

  try {
    await pool.query(
      `ALTER TABLE ${TABLE} ADD CONSTRAINT patient_registration_patient_id_unique UNIQUE (patient_id)`,
    );
  } catch {
    // Constraint already exists or duplicate legacy rows prevent adding it
  }

  // Allow linked family members to share the primary patient's mobile number
  // while keeping primary standalone patient accounts unique per mobile number.
  await ensureSharedFamilyMobileAllowed(pool);

  await Promise.all([
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_patient_registration_mobile ON ${TABLE} (mobile)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_patient_registration_linked_pid ON ${TABLE} (linked_patient_id)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_patient_registration_name_lower ON ${TABLE} (LOWER(patient_name))`,
    ),
    pool
      .query(
        `CREATE INDEX IF NOT EXISTS idx_patient_registration_mobile_digits ON ${TABLE} (regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'))`,
      )
      .catch(() => {}),
    pool
      .query(
        `CREATE INDEX IF NOT EXISTS idx_patient_registration_full_name_lower ON ${TABLE} (LOWER(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))))`,
      )
      .catch(() => {}),
  ]);
}

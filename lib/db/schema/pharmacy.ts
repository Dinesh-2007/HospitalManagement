import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const DISPENSING = quoteIdentifier("pharmacy_dispensing");

export async function ensurePharmacySchema(pool: Pool | PoolClient): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${DISPENSING} (
      id BIGSERIAL PRIMARY KEY,
      token_number TEXT,
      patient_name TEXT,
      payment_status TEXT,
      billing_amount NUMERIC,
      medicine_lines TEXT,
      pharmacy_only TEXT,
      patient_phone TEXT,
      patient_dob TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE ${DISPENSING}
      ADD COLUMN IF NOT EXISTS pharmacy_only TEXT,
      ADD COLUMN IF NOT EXISTS patient_phone TEXT,
      ADD COLUMN IF NOT EXISTS patient_dob TEXT
  `);

  await Promise.all([
    pool.query(`CREATE SEQUENCE IF NOT EXISTS pharmacy_token_seq START 1`),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_pharmacy_dispensing_token ON ${DISPENSING} (token_number)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_pharmacy_dispensing_phone ON ${DISPENSING} (patient_phone)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_pharmacy_dispensing_created ON ${DISPENSING} (created_at DESC)`,
    ),
  ]);
}

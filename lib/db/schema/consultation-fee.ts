import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const DOCTOR_MASTER = quoteIdentifier("consultant_doctor_master");
const FEE_MASTER = quoteIdentifier("consultation_fee_master");

export async function ensureConsultationFeeSchema(
  pool: Pool | PoolClient,
): Promise<void> {
  // Ensure consultant_doctor_master exists so the FK constraint on doctor_id
  // succeeds even on a brand-new tenant before the doctor form is opened.
  // Column names & TEXT types match lib/db/schema/masters.ts so
  // ensureDynamicMasterTable remains 100% compatible.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${DOCTOR_MASTER} (
      id BIGSERIAL PRIMARY KEY,
      code TEXT,
      doctor_consultant_name TEXT,
      clinic TEXT,
      specialization TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE ${DOCTOR_MASTER}
      ADD COLUMN IF NOT EXISTS code TEXT,
      ADD COLUMN IF NOT EXISTS doctor_consultant_name TEXT,
      ADD COLUMN IF NOT EXISTS clinic TEXT,
      ADD COLUMN IF NOT EXISTS specialization TEXT
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${FEE_MASTER} (
      id BIGSERIAL PRIMARY KEY,
      doctor_id BIGINT NOT NULL REFERENCES ${DOCTOR_MASTER}(id) ON DELETE RESTRICT,
      consultation_type TEXT NOT NULL,
      consultation_fee NUMERIC(12, 2) NOT NULL CHECK (consultation_fee > 0),
      active_from DATE NOT NULL,
      inactive_from DATE,
      status TEXT NOT NULL DEFAULT 'Active',
      remarks TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_consultation_fee_dates CHECK (inactive_from IS NULL OR inactive_from > active_from)
    )
  `);

  await pool.query(`
    ALTER TABLE ${FEE_MASTER}
      ADD COLUMN IF NOT EXISTS doctor_id BIGINT,
      ADD COLUMN IF NOT EXISTS consultation_type TEXT,
      ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(12, 2),
      ADD COLUMN IF NOT EXISTS active_from DATE,
      ADD COLUMN IF NOT EXISTS inactive_from DATE,
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Active',
      ADD COLUMN IF NOT EXISTS remarks TEXT,
      ADD COLUMN IF NOT EXISTS created_by TEXT,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `);

  await Promise.all([
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_consultation_fee_lookup ON ${FEE_MASTER} (doctor_id, consultation_type, active_from, inactive_from)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_consultation_fee_status ON ${FEE_MASTER} (status)`,
    ),
  ]);
}

import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";
import { TABLE_NAMES } from "@/lib/infrastructure";

export async function ensureInfrastructureSchema(pool: Pool | PoolClient): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.BUILDING)} (
      id BIGSERIAL PRIMARY KEY,
      code TEXT,
      building_name TEXT,
      description TEXT,
      status TEXT DEFAULT 'Active',
      active_from TIMESTAMP,
      inactive_date_from TIMESTAMP,
      inactive_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.FLOOR)} (
      id BIGSERIAL PRIMARY KEY,
      code TEXT,
      floor_name TEXT,
      floor_number NUMERIC,
      building TEXT,
      building_id BIGINT,
      active_from TIMESTAMP,
      inactive_date_from TIMESTAMP,
      inactive_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`ALTER TABLE ${quoteIdentifier(TABLE_NAMES.FLOOR)} ADD COLUMN IF NOT EXISTS building_id BIGINT`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.ROOM_PURPOSE)} (
      id BIGSERIAL PRIMARY KEY,
      code TEXT,
      description TEXT,
      active_from TIMESTAMP,
      inactive_date_from TIMESTAMP,
      inactive_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} (
      id BIGSERIAL PRIMARY KEY,
      floor_id BIGINT,
      floor_name TEXT,
      building_id BIGINT,
      building_name TEXT,
      department_id BIGINT,
      department_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} (
      id BIGSERIAL PRIMARY KEY,
      ward_type TEXT,
      floor_dept_assignment_id BIGINT,
      building_name TEXT,
      floor_name TEXT,
      department_name TEXT,
      status TEXT DEFAULT 'Active',
      active_from TIMESTAMP,
      inactive_date_from TIMESTAMP,
      inactive_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const ROOM = quoteIdentifier(TABLE_NAMES.ROOM);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${ROOM} (
      id BIGSERIAL PRIMARY KEY,
      code TEXT,
      description TEXT,
      room_type TEXT,
      room_purpose TEXT,
      rate NUMERIC DEFAULT 0,
      capacity NUMERIC DEFAULT 1,
      status TEXT DEFAULT 'Available',
      location TEXT,
      ward_instance_id BIGINT,
      building_name TEXT,
      floor_name TEXT,
      department_name TEXT,
      ward_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const roomAlterClauses = (
    [
      ["ward_instance_id", "BIGINT"],
      ["room_purpose", "TEXT"],
      ["capacity", "NUMERIC"],
      ["status", "TEXT"],
      ["building_name", "TEXT"],
      ["floor_name", "TEXT"],
      ["department_name", "TEXT"],
      ["ward_name", "TEXT"],
    ] as const
  )
    .map(([col, type]) => `ADD COLUMN IF NOT EXISTS ${quoteIdentifier(col)} ${type}`)
    .join(",\n      ");
  await pool.query(`ALTER TABLE ${ROOM}\n      ${roomAlterClauses}`);

  const BED = quoteIdentifier(TABLE_NAMES.BED);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${BED} (
      id BIGSERIAL PRIMARY KEY,
      code TEXT,
      description TEXT,
      bed_number TEXT,
      bed_id TEXT,
      bed_type TEXT DEFAULT 'Standard',
      rate NUMERIC DEFAULT 0,
      charge NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'Available',
      ward TEXT,
      room_id BIGINT,
      building_name TEXT,
      floor_name TEXT,
      department_name TEXT,
      ward_name TEXT,
      room_name TEXT,
      patient_id TEXT,
      patient_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const bedAlterClauses = (
    [
      ["room_id", "BIGINT"],
      ["bed_number", "TEXT"],
      ["bed_type", "TEXT"],
      ["status", "TEXT"],
      ["charge", "NUMERIC"],
      ["patient_id", "TEXT"],
      ["patient_name", "TEXT"],
      ["building_name", "TEXT"],
      ["floor_name", "TEXT"],
      ["department_name", "TEXT"],
      ["ward_name", "TEXT"],
      ["room_name", "TEXT"],
      ["bed_id", "TEXT"],
    ] as const
  )
    .map(([col, type]) => `ADD COLUMN IF NOT EXISTS ${quoteIdentifier(col)} ${type}`)
    .join(",\n      ");
  await pool.query(`ALTER TABLE ${BED}\n      ${bedAlterClauses}`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} (
      id BIGSERIAL PRIMARY KEY,
      bed_id BIGINT,
      patient_id TEXT,
      patient_name TEXT,
      building_name TEXT,
      floor_name TEXT,
      department_name TEXT,
      ward_name TEXT,
      room_name TEXT,
      bed_name TEXT,
      allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      allocated_by_name TEXT,
      allocated_by_role TEXT,
      discharged_at TIMESTAMPTZ,
      status TEXT DEFAULT 'Active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const TRANSFER = quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TRANSFER} (
      id BIGSERIAL PRIMARY KEY,
      patient_id TEXT,
      patient_name TEXT,
      old_bed_id BIGINT,
      old_bed_name TEXT,
      old_room_name TEXT,
      old_ward_name TEXT,
      old_floor_name TEXT,
      old_building_name TEXT,
      new_bed_id BIGINT,
      new_bed_name TEXT,
      new_room_name TEXT,
      new_ward_name TEXT,
      new_floor_name TEXT,
      new_building_name TEXT,
      transferred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      transferred_by_name TEXT,
      transferred_by_role TEXT,
      reason TEXT,
      event_type TEXT DEFAULT 'Transfer',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`ALTER TABLE ${TRANSFER} ADD COLUMN IF NOT EXISTS event_type TEXT DEFAULT 'Transfer'`);

  await Promise.all([
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${quoteIdentifier(TABLE_NAMES.BED_STATUS_AUDIT)} (
        id BIGSERIAL PRIMARY KEY,
        bed_id BIGINT,
        bed_name TEXT,
        old_status TEXT,
        new_status TEXT,
        changed_by_name TEXT,
        changed_by_role TEXT,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS bed_billing_line (
        id BIGSERIAL PRIMARY KEY,
        patient_id TEXT,
        patient_name TEXT,
        bed_id BIGINT,
        bed_name TEXT,
        room_id BIGINT,
        room_name TEXT,
        ward_name TEXT,
        floor_name TEXT,
        building_name TEXT,
        rate_per_day NUMERIC DEFAULT 0,
        start_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        end_at TIMESTAMPTZ,
        days_count NUMERIC,
        total_amount NUMERIC,
        admission_ref TEXT,
        status TEXT DEFAULT 'Open',
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS housekeeping_task (
        id BIGSERIAL PRIMARY KEY,
        bed_id BIGINT,
        bed_name TEXT,
        room_id BIGINT,
        room_name TEXT,
        ward_name TEXT,
        floor_name TEXT,
        building_name TEXT,
        vacated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        assigned_to TEXT,
        status TEXT DEFAULT 'Pending',
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        completed_by TEXT,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
  ]);

  await Promise.all([
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_floor_building ON ${quoteIdentifier(TABLE_NAMES.FLOOR)} (building_id)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_room_ward ON ${ROOM} (ward_instance_id)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_room ON ${BED} (room_id)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_status ON ${BED} (status)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_patient ON ${BED} (patient_id)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_alloc_bed_status ON ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} (bed_id, status)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_alloc_patient ON ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} (patient_id, status)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_bed_billing_line_patient_status ON bed_billing_line (patient_id, status)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_transfer_patient ON ${TRANSFER} (patient_id, transferred_at DESC)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_infra_bed_audit_bed ON ${quoteIdentifier(TABLE_NAMES.BED_STATUS_AUDIT)} (bed_id, changed_at DESC)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_housekeeping_status ON housekeeping_task (status, bed_id)`,
    ),
  ]);
}

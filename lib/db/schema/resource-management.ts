import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const DEPARTMENT_MASTER = quoteIdentifier("department_master");
const CONSULTANT_DOCTOR_MASTER = quoteIdentifier("consultant_doctor_master");

export async function ensureResourceManagementSchema(
  pool: Pool | PoolClient,
): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS staff_category_master (
      id BIGSERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      description TEXT,
      display_order INTEGER NOT NULL DEFAULT 1,
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_leave_types (
      id BIGSERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_shift_master (
      id BIGSERIAL PRIMARY KEY,
      shift_uid TEXT UNIQUE NOT NULL,
      shift_code TEXT UNIQUE NOT NULL,
      shift_name TEXT NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      is_overnight BOOLEAN NOT NULL DEFAULT FALSE,
      break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes >= 0),
      duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
      color TEXT NOT NULL DEFAULT '#3B82F6',
      display_order INTEGER NOT NULL DEFAULT 1,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_policy_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      max_daily_duty_hours NUMERIC(5,2),
      max_weekly_duty_hours NUMERIC(6,2),
      min_rest_hours NUMERIC(5,2) NOT NULL DEFAULT 8,
      max_consecutive_days INTEGER,
      allow_multiple_shifts_per_day BOOLEAN NOT NULL DEFAULT FALSE,
      allow_publish_with_shortage BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE SEQUENCE IF NOT EXISTS staff_master_code_seq START WITH 1 INCREMENT BY 1
  `);

  await pool.query(`
    CREATE SEQUENCE IF NOT EXISTS resource_shift_uid_seq START WITH 1 INCREMENT BY 1
  `);

  const hasDept = await pool
    .query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'department_master') AS exists`,
    )
    .then((r) => Boolean(r.rows[0]?.exists));

  const hasDoc = await pool
    .query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'consultant_doctor_master') AS exists`,
    )
    .then((r) => Boolean(r.rows[0]?.exists));

  await pool.query(`
    CREATE TABLE IF NOT EXISTS staff_master (
      id BIGSERIAL PRIMARY KEY,
      staff_code TEXT UNIQUE NOT NULL,
      staff_name TEXT NOT NULL,
      category_id BIGINT NOT NULL REFERENCES staff_category_master(id),
      designation TEXT,
      primary_department_id BIGINT${hasDept ? ` REFERENCES ${DEPARTMENT_MASTER}(id) ON DELETE SET NULL` : ""},
      eligible_department_ids BIGINT[] NOT NULL DEFAULT '{}',
      employment_type TEXT NOT NULL DEFAULT 'Full-Time',
      phone TEXT,
      email TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      linked_user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      consultant_doctor_id BIGINT UNIQUE${hasDoc ? ` REFERENCES ${CONSULTANT_DOCTOR_MASTER}(id) ON DELETE SET NULL` : ""},
      max_weekly_hours NUMERIC(5,2),
      notes TEXT,
      created_by TEXT,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS department_staffing_requirements (
      id BIGSERIAL PRIMARY KEY,
      department_id BIGINT NOT NULL${hasDept ? ` REFERENCES ${DEPARTMENT_MASTER}(id) ON DELETE CASCADE` : ""},
      category_id BIGINT NOT NULL REFERENCES staff_category_master(id) ON DELETE CASCADE,
      shift_id BIGINT NOT NULL REFERENCES resource_shift_master(id) ON DELETE CASCADE,
      required_count INTEGER NOT NULL CHECK (required_count >= 0),
      day_of_week TEXT NOT NULL DEFAULT 'ALL',
      ward_id BIGINT,
      effective_from DATE NOT NULL,
      effective_to DATE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (effective_to IS NULL OR effective_to >= effective_from)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_roster_periods (
      id BIGSERIAL PRIMARY KEY,
      period_type TEXT NOT NULL CHECK (period_type IN ('week', 'month')),
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Validated', 'Published')),
      version INTEGER NOT NULL DEFAULT 1,
      shortage_ack_reason TEXT,
      published_by TEXT,
      published_at TIMESTAMPTZ,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (period_type, start_date, end_date),
      CHECK (end_date >= start_date)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_duty_assignments (
      id BIGSERIAL PRIMARY KEY,
      staff_id BIGINT NOT NULL REFERENCES staff_master(id) ON DELETE CASCADE,
      department_id BIGINT${hasDept ? ` REFERENCES ${DEPARTMENT_MASTER}(id) ON DELETE SET NULL` : ""},
      shift_id BIGINT REFERENCES resource_shift_master(id) ON DELETE RESTRICT,
      duty_date DATE NOT NULL,
      entry_type TEXT NOT NULL DEFAULT 'SHIFT' CHECK (entry_type IN ('SHIFT', 'WEEKLY_OFF')),
      roster_status TEXT NOT NULL DEFAULT 'Draft' CHECK (roster_status IN ('Draft', 'Published', 'Cancelled')),
      conflict_flag BOOLEAN NOT NULL DEFAULT FALSE,
      conflict_reason TEXT,
      replaced_from_staff_id BIGINT REFERENCES staff_master(id) ON DELETE SET NULL,
      ward_name TEXT,
      remarks TEXT,
      snapshot_shift_code TEXT,
      snapshot_shift_name TEXT,
      snapshot_start_time TEXT,
      snapshot_end_time TEXT,
      snapshot_is_overnight BOOLEAN NOT NULL DEFAULT FALSE,
      snapshot_duration_minutes INTEGER,
      snapshot_break_minutes INTEGER NOT NULL DEFAULT 0,
      snapshot_color TEXT,
      start_at_utc TIMESTAMPTZ,
      end_at_utc TIMESTAMPTZ,
      version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_leave_entries (
      id BIGSERIAL PRIMARY KEY,
      staff_id BIGINT NOT NULL REFERENCES staff_master(id) ON DELETE CASCADE,
      leave_type_id BIGINT NOT NULL REFERENCES resource_leave_types(id),
      leave_type_name TEXT NOT NULL,
      from_date DATE NOT NULL,
      to_date DATE NOT NULL,
      is_partial BOOLEAN NOT NULL DEFAULT FALSE,
      start_time TIME,
      end_time TIME,
      duration_days NUMERIC(6,2) NOT NULL CHECK (duration_days > 0),
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Cancelled')),
      recorded_by TEXT,
      cancelled_by TEXT,
      cancelled_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (to_date >= from_date)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resource_audit_logs (
      id BIGSERIAL PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      duty_date DATE,
      staff_id BIGINT,
      department_id BIGINT,
      previous_data JSONB,
      new_data JSONB,
      reason TEXT,
      changed_by TEXT,
      changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Seed default configurable staff categories (idempotent)
  await pool.query(`
    INSERT INTO staff_category_master (code, name, description, display_order, is_system, is_active)
    VALUES
      ('DOCTOR', 'Duty Doctor', 'Consultant and duty medical doctors', 1, TRUE, TRUE),
      ('NURSE', 'Nurse', 'Registered nursing and ward care staff', 2, TRUE, TRUE),
      ('ATTENDANT', 'Hospital Attendant', 'Hospital ward attendants and patient support staff', 3, TRUE, TRUE)
    ON CONFLICT (code) DO NOTHING
  `);

  // Seed default configurable leave types (idempotent)
  await pool.query(`
    INSERT INTO resource_leave_types (code, name, description, is_active)
    VALUES
      ('CL', 'Casual Leave', 'Planned personal or casual leave', TRUE),
      ('SL', 'Sick Leave', 'Medical or illness leave', TRUE),
      ('PL', 'Personal Leave', 'Personal time off', TRUE),
      ('EL', 'Emergency Leave', 'Unplanned urgent absence', TRUE),
      ('OL', 'Other Leave', 'Other approved absence', TRUE)
    ON CONFLICT (code) DO NOTHING
  `);

  // Ensure default policy row exists
  await pool.query(`
    INSERT INTO resource_policy_settings (
      id, min_rest_hours, allow_multiple_shifts_per_day, allow_publish_with_shortage
    )
    VALUES (1, 8, FALSE, TRUE)
    ON CONFLICT (id) DO NOTHING
  `);

  // Indexes & uniqueness guards
  await Promise.all([
    pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_resource_duty_active_unique
      ON resource_duty_assignments (staff_id, duty_date, COALESCE(shift_id, 0), entry_type)
      WHERE roster_status <> 'Cancelled'
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_staff_master_category
      ON staff_master (category_id, is_active)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_staff_master_primary_dept
      ON staff_master (primary_department_id)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_dept_req_lookup
      ON department_staffing_requirements (department_id, effective_from, effective_to, is_active)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_duty_date_dept_status
      ON resource_duty_assignments (duty_date, department_id, roster_status)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_duty_staff_date
      ON resource_duty_assignments (staff_id, duty_date, roster_status)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_duty_utc_window
      ON resource_duty_assignments (staff_id, start_at_utc, end_at_utc)
      WHERE roster_status <> 'Cancelled' AND entry_type = 'SHIFT'
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_leave_staff_dates
      ON resource_leave_entries (staff_id, from_date, to_date, status)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_resource_audit_entity
      ON resource_audit_logs (entity_type, changed_at DESC)
    `),
  ]);
}

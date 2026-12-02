import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const APPOINTMENTS = quoteIdentifier("appointments");
const TRANSFER_TABLE = quoteIdentifier("appointment_transfer_history");
const NOTIFICATION_TABLE = quoteIdentifier("patient_notifications");
const AUDIT_TABLE = quoteIdentifier("appointment_audit_logs");
const DOCTOR_STATUS_OVERRIDES = quoteIdentifier("doctor_status_overrides");
const DOCTOR_STATUS_AUDIT = quoteIdentifier("doctor_status_audit_logs");

export async function ensureAppointmentsSchema(
  pool: Pool | PoolClient,
): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${APPOINTMENTS} (
      id BIGSERIAL PRIMARY KEY,
      appointment_date DATE NOT NULL,
      appointment_day TEXT,
      department TEXT NOT NULL,
      doctor TEXT NOT NULL,
      patient_id TEXT,
      patient_name TEXT NOT NULL,
      patient_phone TEXT,
      appointment_time TIME,
      appointment_end_time TIME,
      time_slot_minutes INTEGER,
      patient_type TEXT NOT NULL DEFAULT 'scheduled',
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'Scheduled',
      reschedule_count INTEGER NOT NULL DEFAULT 0,
      reschedule_history JSONB NOT NULL DEFAULT '[]'::jsonb,
      transferred_from_doctor TEXT,
      transferred_to_doctor TEXT,
      transferred_by_name TEXT,
      transferred_by_username TEXT,
      transferred_at TIMESTAMPTZ,
      cancelled_by_role TEXT,
      cancelled_by_name TEXT,
      cancelled_by_username TEXT,
      cancelled_reason TEXT,
      cancelled_at TIMESTAMPTZ,
      check_in_time TIMESTAMPTZ,
      appointment_number INTEGER,
      appointment_id_display TEXT,
      queue_id TEXT,
      has_attendant BOOLEAN NOT NULL DEFAULT FALSE,
      attendant_name TEXT,
      attendant_phone TEXT,
      attendant_gender TEXT,
      attendant_relation TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const columns: Array<[string, string]> = [
    ["time_slot_minutes", "INTEGER"],
    ["appointment_end_time", "TIME"],
    ["reschedule_count", "INTEGER NOT NULL DEFAULT 0"],
    ["reschedule_history", "JSONB NOT NULL DEFAULT '[]'::jsonb"],
    ["patient_type", "TEXT NOT NULL DEFAULT 'scheduled'"],
    ["transferred_from_doctor", "TEXT"],
    ["transferred_to_doctor", "TEXT"],
    ["transferred_by_name", "TEXT"],
    ["transferred_by_username", "TEXT"],
    ["transferred_at", "TIMESTAMPTZ"],
    ["cancelled_by_role", "TEXT"],
    ["cancelled_by_name", "TEXT"],
    ["cancelled_by_username", "TEXT"],
    ["cancelled_reason", "TEXT"],
    ["cancelled_at", "TIMESTAMPTZ"],
    ["check_in_time", "TIMESTAMPTZ"],
    ["appointment_number", "INTEGER"],
    ["appointment_id_display", "TEXT"],
    ["queue_id", "TEXT"],
    ["has_attendant", "BOOLEAN NOT NULL DEFAULT FALSE"],
    ["attendant_name", "TEXT"],
    ["attendant_phone", "TEXT"],
    ["attendant_gender", "TEXT"],
    ["attendant_relation", "TEXT"],
    ["doctor_id", "BIGINT"],
    ["consultation_type", "TEXT NOT NULL DEFAULT 'General Consultation'"],
    ["consultation_fee", "NUMERIC(12, 2)"],
    ["fee_master_id", "BIGINT"],
    ["consultation_started_at", "TIMESTAMPTZ"],
    ["consultation_ended_at", "TIMESTAMPTZ"],
  ];

  const alterClauses = columns
    .map(
      ([column, type]) =>
        `ADD COLUMN IF NOT EXISTS ${quoteIdentifier(column)} ${type}`,
    )
    .join(",\n      ");
  await pool.query(`ALTER TABLE ${APPOINTMENTS}\n      ${alterClauses}`);

  const slotIdxRes = await pool.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'appointments_unique_slot_idx' LIMIT 1`,
  );
  const existingIdxDef = slotIdxRes.rows[0]?.indexdef ?? "";
  if (
    !existingIdxDef ||
    !existingIdxDef.includes("Vitals") ||
    !existingIdxDef.includes("Completed")
  ) {
    await pool.query(`DROP INDEX IF EXISTS appointments_unique_slot_idx`);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS appointments_unique_slot_idx
      ON ${APPOINTMENTS} (appointment_date, department, doctor, appointment_time)
      WHERE status IN ('Scheduled', 'Rescheduled', 'Checked In', 'Vitals', 'Conslt', 'Lab', 'Pharmacy', 'Completed')
    `);
  }

  await Promise.all([
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${TRANSFER_TABLE} (
        id BIGSERIAL PRIMARY KEY,
        appointment_id BIGINT NOT NULL,
        patient_id TEXT,
        patient_name TEXT,
        patient_phone TEXT,
        department TEXT,
        old_doctor TEXT NOT NULL,
        new_doctor TEXT NOT NULL,
        appointment_date DATE NOT NULL,
        old_start_time TIME,
        old_end_time TIME,
        new_start_time TIME,
        new_end_time TIME,
        transferred_by_name TEXT,
        transferred_by_username TEXT,
        transferred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${NOTIFICATION_TABLE} (
        id BIGSERIAL PRIMARY KEY,
        patient_id TEXT,
        patient_phone TEXT,
        appointment_id BIGINT,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${AUDIT_TABLE} (
        id BIGSERIAL PRIMARY KEY,
        appointment_id BIGINT,
        patient_id TEXT,
        patient_name TEXT,
        patient_phone TEXT,
        action TEXT NOT NULL,
        old_doctor TEXT,
        new_doctor TEXT,
        appointment_date DATE,
        old_start_time TIME,
        old_end_time TIME,
        new_start_time TIME,
        new_end_time TIME,
        performed_by_role TEXT,
        performed_by_name TEXT,
        performed_by_username TEXT,
        remarks TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
  ]);

  await Promise.all([
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_appointments_date_doctor_status ON ${APPOINTMENTS} (appointment_date, doctor, status)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_appointments_patient_id ON ${APPOINTMENTS} (patient_id)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_appointments_patient_phone ON ${APPOINTMENTS} (patient_phone)`,
    ),
    pool
      .query(
        `CREATE INDEX IF NOT EXISTS idx_appointments_id_text ON ${APPOINTMENTS} ((id::text))`,
      )
      .catch(() => {}),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_appt_transfer_appt_id ON ${TRANSFER_TABLE} (appointment_id, transferred_at DESC)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_appt_audit_appt_id ON ${AUDIT_TABLE} (appointment_id, created_at DESC)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_patient_notifications_pid ON ${NOTIFICATION_TABLE} (patient_id, created_at DESC)`,
    ),
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${DOCTOR_STATUS_OVERRIDES} (
        id BIGSERIAL PRIMARY KEY,
        doctor_name TEXT NOT NULL,
        doctor_code TEXT,
        status TEXT NOT NULL,
        reason TEXT,
        effective_date DATE NOT NULL,
        updated_by_username TEXT,
        updated_by_name TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (doctor_name, effective_date)
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${DOCTOR_STATUS_AUDIT} (
        id BIGSERIAL PRIMARY KEY,
        doctor_name TEXT NOT NULL,
        old_status TEXT,
        new_status TEXT NOT NULL,
        reason TEXT,
        effective_date DATE NOT NULL,
        changed_by_username TEXT,
        changed_by_name TEXT,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
  ]);

  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_doctor_status_audit_date ON ${DOCTOR_STATUS_AUDIT} (effective_date, changed_at DESC)`,
  );
}

import type { Pool } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const VITALS = quoteIdentifier("vitals");
const APPOINTMENTS = quoteIdentifier("appointments");
const DOCTOR_PROFILE = quoteIdentifier("doctor_profile");
const CARE_PLAN_EXEC = quoteIdentifier("patient_care_plan_execution");
const CONSULTATION = quoteIdentifier("doctor_consultation_entry");

export async function ensureClinicalSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${VITALS} (
      id BIGSERIAL PRIMARY KEY,
      appointment_id BIGINT,
      patient_id TEXT NOT NULL,
      patient_name TEXT NOT NULL,
      dob DATE,
      age NUMERIC,
      gender TEXT,
      height_cm NUMERIC,
      weight_kg NUMERIC,
      registration_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      temperature NUMERIC,
      pulse_rate INTEGER,
      respiratory_rate INTEGER,
      systolic_bp INTEGER,
      diastolic_bp INTEGER,
      spo2 INTEGER,
      blood_sugar NUMERIC,
      bmi NUMERIC,
      remarks TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS appointment_id BIGINT`);
  try {
    await pool.query(`ALTER TABLE ${VITALS} DROP CONSTRAINT IF EXISTS vitals_patient_id_key`);
  } catch {
    // Ignore
  }
  try {
    await pool.query(`ALTER TABLE ${VITALS} DROP CONSTRAINT IF EXISTS vitals_patient_id_unique`);
  } catch {
    // Ignore
  }
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS dob DATE`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS age NUMERIC`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS gender TEXT`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS height_cm NUMERIC`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS weight_kg NUMERIC`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS registration_date TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS temperature NUMERIC`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS pulse_rate INTEGER`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS respiratory_rate INTEGER`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS systolic_bp INTEGER`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS diastolic_bp INTEGER`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS spo2 INTEGER`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS blood_sugar NUMERIC`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS bmi NUMERIC`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS remarks TEXT`);
  await pool.query(`ALTER TABLE ${VITALS} ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Active'`);

  try {
    await pool.query(`
      UPDATE ${VITALS} v
      SET appointment_id = sub.aid
      FROM (
        SELECT a.id AS aid, v2.id AS vid
        FROM ${VITALS} v2
        JOIN LATERAL (
          SELECT id FROM ${APPOINTMENTS}
          WHERE (patient_id = v2.patient_id OR patient_name = v2.patient_name)
            AND created_at <= v2.created_at + INTERVAL '1 hour'
          ORDER BY created_at DESC
          LIMIT 1
        ) a ON true
        WHERE v2.appointment_id IS NULL
      ) sub
      WHERE v.id = sub.vid AND v.appointment_id IS NULL
    `);
  } catch {
    // Ignore if appointments table does not exist yet
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${DOCTOR_PROFILE} (
      id BIGSERIAL PRIMARY KEY,
      doctor_id TEXT,
      doctor_code TEXT,
      first_name TEXT,
      last_name TEXT,
      gender TEXT,
      date_of_birth DATE,
      blood_group TEXT,
      marital_status TEXT,
      nationality TEXT,
      profile_photo TEXT,
      mobile_number TEXT,
      alternate_mobile_number TEXT,
      email_id TEXT,
      personal_email TEXT,
      address TEXT,
      country TEXT,
      state TEXT,
      city TEXT,
      pincode TEXT,
      registration_number TEXT,
      medical_council_name TEXT,
      registration_date DATE,
      license_expiry_date DATE,
      mbbs_college_name TEXT,
      mbbs_university TEXT,
      mbbs_graduation_year TEXT,
      higher_qualification TEXT,
      higher_qualification_institution TEXT,
      higher_qualification_completion_year TEXT,
      specialization TEXT,
      department TEXT,
      designation TEXT,
      license_number TEXT,
      experience_years TEXT,
      employee_type TEXT,
      shift TEXT,
      bank_name TEXT,
      account_holder_name TEXT,
      account_number TEXT,
      ifsc_code TEXT,
      pan_number TEXT,
      aadhaar_number TEXT,
      documents TEXT,
      document_name TEXT,
      document_attachment TEXT,
      emergency_contacts TEXT,
      work_experiences TEXT,
      certifications TEXT,
      username TEXT UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${CARE_PLAN_EXEC} (
      id BIGSERIAL PRIMARY KEY,
      patient_id TEXT NOT NULL,
      patient_name TEXT,
      consultation_id BIGINT,
      care_plan_id TEXT,
      executed_at TIMESTAMPTZ DEFAULT NOW(),
      executed_by TEXT,
      remarks TEXT,
      height_cm NUMERIC,
      weight_kg NUMERIC,
      temperature NUMERIC,
      pulse_rate INTEGER,
      respiratory_rate INTEGER,
      systolic_bp INTEGER,
      diastolic_bp INTEGER,
      spo2 INTEGER,
      blood_sugar NUMERIC,
      bmi NUMERIC
    )
  `);

  try {
    await pool.query(`ALTER TABLE ${CONSULTATION} ADD COLUMN IF NOT EXISTS rno TEXT`);
    await pool.query(`ALTER TABLE ${CONSULTATION} ADD COLUMN IF NOT EXISTS care_plans JSONB`);
    await pool.query(`ALTER TABLE ${CONSULTATION} ADD COLUMN IF NOT EXISTS billing_status TEXT DEFAULT 'Unbilled'`);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_consultation_token_number ON ${CONSULTATION} (token_number)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_consultation_status_billing ON ${CONSULTATION} (status, billing_status)`,
    );
  } catch {
    // Ignore if doctor_consultation_entry has not been created yet by dynamic forms
  }

  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_doctor_profile_code ON ${DOCTOR_PROFILE} (doctor_code)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_vitals_appointment_id ON ${VITALS} (appointment_id)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_vitals_patient_created ON ${VITALS} (patient_id, created_at DESC)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_care_plan_exec_patient ON ${CARE_PLAN_EXEC} (patient_id, consultation_id)`,
  );
}

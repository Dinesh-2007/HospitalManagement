import type { Pool } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const INVOICE = quoteIdentifier("billing_invoice");
const DISPENSING = quoteIdentifier("pharmacy_dispensing");
const CONSULTATION = quoteIdentifier("doctor_consultation_entry");

export async function ensureBillingSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${INVOICE} (
      id BIGSERIAL PRIMARY KEY,
      invoice_number TEXT UNIQUE NOT NULL,
      patient_name TEXT NOT NULL,
      patient_phone TEXT,
      token_number TEXT NOT NULL,
      billing_type TEXT NOT NULL,
      subtotal NUMERIC NOT NULL,
      registration_fee NUMERIC DEFAULT 0,
      tax_amount NUMERIC DEFAULT 0,
      discount_amount NUMERIC DEFAULT 0,
      payable_amount NUMERIC NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'Pending',
      payment_method TEXT,
      transaction_id TEXT,
      doctor_name TEXT,
      details TEXT,
      remarks TEXT,
      patient_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`ALTER TABLE ${INVOICE} ADD COLUMN IF NOT EXISTS registration_fee NUMERIC DEFAULT 0`);
  await pool.query(`ALTER TABLE ${INVOICE} ADD COLUMN IF NOT EXISTS remarks TEXT`);
  await pool.query(`ALTER TABLE ${INVOICE} ADD COLUMN IF NOT EXISTS patient_id TEXT`);
  await pool.query(`CREATE SEQUENCE IF NOT EXISTS billing_invoice_seq START 1`);

  try {
    await pool.query(`ALTER TABLE ${DISPENSING} ADD COLUMN IF NOT EXISTS patient_phone TEXT`);
  } catch {
    // Ignore if pharmacy_dispensing does not exist yet
  }

  try {
    await pool.query(`ALTER TABLE ${CONSULTATION} ADD COLUMN IF NOT EXISTS billing_status TEXT DEFAULT 'Unbilled'`);
  } catch {
    // Ignore if doctor_consultation_entry does not exist yet
  }

  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_billing_invoice_created ON ${INVOICE} (created_at DESC)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_billing_invoice_phone ON ${INVOICE} (patient_phone)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_billing_invoice_token ON ${INVOICE} (token_number)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_billing_invoice_patient_id ON ${INVOICE} (patient_id)`,
  );
}

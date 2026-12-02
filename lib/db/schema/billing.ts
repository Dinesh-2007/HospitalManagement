import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const INVOICE = quoteIdentifier("billing_invoice");
const DISPENSING = quoteIdentifier("pharmacy_dispensing");
const CONSULTATION = quoteIdentifier("doctor_consultation_entry");
const PAYMENT_TXN = quoteIdentifier("billing_payment_transactions");

export async function ensureBillingSchema(pool: Pool | PoolClient): Promise<void> {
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

  await pool.query(`
    ALTER TABLE ${INVOICE}
      ADD COLUMN IF NOT EXISTS registration_fee NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS remarks TEXT,
      ADD COLUMN IF NOT EXISTS patient_id TEXT,
      ADD COLUMN IF NOT EXISTS consultation_type TEXT,
      ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(12, 2),
      ADD COLUMN IF NOT EXISTS fee_master_id BIGINT,
      ADD COLUMN IF NOT EXISTS consultation_date DATE
  `);

  await Promise.all([
    pool.query(`CREATE SEQUENCE IF NOT EXISTS billing_invoice_seq START 1`),
    pool
      .query(`ALTER TABLE ${DISPENSING} ADD COLUMN IF NOT EXISTS patient_phone TEXT`)
      .catch(() => {}),
    pool
      .query(
        `ALTER TABLE ${CONSULTATION}
           ADD COLUMN IF NOT EXISTS billing_status TEXT DEFAULT 'Unbilled',
           ADD COLUMN IF NOT EXISTS consultation_type TEXT,
           ADD COLUMN IF NOT EXISTS consultation_amount TEXT,
           ADD COLUMN IF NOT EXISTS fee_master_id BIGINT`,
      )
      .catch(() => {}),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_invoice_created ON ${INVOICE} (created_at DESC)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_invoice_phone ON ${INVOICE} (patient_phone)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_invoice_token ON ${INVOICE} (token_number)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_invoice_patient_id ON ${INVOICE} (patient_id)`,
    ),
    pool.query(`
      CREATE TABLE IF NOT EXISTS ${PAYMENT_TXN} (
        id BIGSERIAL PRIMARY KEY,
        invoice_id BIGINT NOT NULL,
        invoice_number TEXT NOT NULL,
        transaction_type TEXT NOT NULL DEFAULT 'Payment',
        amount NUMERIC(12, 2) NOT NULL,
        payment_method TEXT,
        transaction_ref TEXT,
        notes TEXT,
        recorded_by TEXT,
        transacted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `),
  ]);

  await Promise.all([
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_payment_txn_at ON ${PAYMENT_TXN} (transacted_at DESC)`,
    ),
    pool.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_payment_txn_inv ON ${PAYMENT_TXN} (invoice_id)`,
    ),
  ]);
}

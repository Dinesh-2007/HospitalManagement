import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

const DISPENSING = quoteIdentifier("pharmacy_dispensing");
const STOCK_BATCHES = quoteIdentifier("stock_batches");
const STOCK_LEDGER = quoteIdentifier("stock_ledger");
const PHARMACY_RETURNS = quoteIdentifier("pharmacy_returns");
const PRICING = quoteIdentifier("pricing");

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
      dispense_status TEXT DEFAULT 'Dispensed',
      subtotal_amount NUMERIC DEFAULT 0,
      tax_amount NUMERIC DEFAULT 0,
      returned_amount NUMERIC DEFAULT 0,
      warehouse_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE ${DISPENSING}
      ADD COLUMN IF NOT EXISTS pharmacy_only TEXT,
      ADD COLUMN IF NOT EXISTS patient_phone TEXT,
      ADD COLUMN IF NOT EXISTS patient_dob TEXT,
      ADD COLUMN IF NOT EXISTS dispense_status TEXT DEFAULT 'Dispensed',
      ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS tax_amount NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS returned_amount NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS warehouse_name TEXT
  `);

  await pool.query(`CREATE SEQUENCE IF NOT EXISTS pharmacy_token_seq START 1`);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pharmacy_dispensing_token ON ${DISPENSING} (token_number)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pharmacy_dispensing_phone ON ${DISPENSING} (patient_phone)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pharmacy_dispensing_created ON ${DISPENSING} (created_at DESC)`,
  );

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${STOCK_BATCHES} (
      id BIGSERIAL PRIMARY KEY,
      item_code TEXT NOT NULL,
      item_name TEXT NOT NULL,
      generic_name TEXT,
      manufacturer TEXT,
      warehouse_name TEXT NOT NULL DEFAULT 'Main Pharmacy',
      vendor_name TEXT,
      invoice_number TEXT,
      batch_no TEXT NOT NULL,
      expiry_date DATE,
      purchase_uom TEXT,
      sale_uom TEXT,
      conversion_factor NUMERIC NOT NULL DEFAULT 1,
      purchase_qty NUMERIC NOT NULL DEFAULT 0,
      qty_received NUMERIC NOT NULL DEFAULT 0,
      qty_available NUMERIC NOT NULL DEFAULT 0,
      purchase_cost NUMERIC NOT NULL DEFAULT 0,
      mrp NUMERIC NOT NULL DEFAULT 0,
      tax_percent NUMERIC NOT NULL DEFAULT 0,
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_stock_batches_item_expiry ON ${STOCK_BATCHES} (item_code, expiry_date ASC NULLS LAST)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_stock_batches_warehouse_item ON ${STOCK_BATCHES} (warehouse_name, item_code)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_stock_batches_expiry ON ${STOCK_BATCHES} (expiry_date)`,
  );

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${STOCK_LEDGER} (
      id BIGSERIAL PRIMARY KEY,
      batch_id BIGINT REFERENCES ${STOCK_BATCHES}(id) ON DELETE SET NULL,
      item_code TEXT NOT NULL,
      item_name TEXT NOT NULL,
      warehouse_name TEXT NOT NULL DEFAULT 'Main Pharmacy',
      batch_no TEXT,
      movement_type TEXT NOT NULL,
      qty_change NUMERIC NOT NULL,
      balance_after NUMERIC,
      unit_cost NUMERIC DEFAULT 0,
      reference_type TEXT,
      reference_id TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_stock_ledger_item_created ON ${STOCK_LEDGER} (item_code, created_at DESC)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_stock_ledger_batch ON ${STOCK_LEDGER} (batch_id)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_stock_ledger_created ON ${STOCK_LEDGER} (created_at DESC)`,
  );

  await pool.query(`CREATE SEQUENCE IF NOT EXISTS pharmacy_return_seq START 1`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${PHARMACY_RETURNS} (
      id BIGSERIAL PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      dispensing_id BIGINT REFERENCES ${DISPENSING}(id) ON DELETE SET NULL,
      token_number TEXT,
      invoice_number TEXT,
      patient_name TEXT NOT NULL,
      patient_phone TEXT,
      return_items JSONB NOT NULL DEFAULT '[]'::jsonb,
      refund_amount NUMERIC NOT NULL DEFAULT 0,
      reason TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pharmacy_returns_dispensing ON ${PHARMACY_RETURNS} (dispensing_id)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pharmacy_returns_token ON ${PHARMACY_RETURNS} (token_number)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pharmacy_returns_created ON ${PHARMACY_RETURNS} (created_at DESC)`,
  );

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${PRICING} (
      id BIGSERIAL PRIMARY KEY,
      product_code TEXT,
      product_name TEXT,
      product_type TEXT,
      generic_name TEXT,
      manufacturer TEXT,
      strength TEXT,
      sale_uom TEXT,
      pricing_mode TEXT DEFAULT 'cost_plus',
      base_cost NUMERIC DEFAULT 0,
      mrp NUMERIC DEFAULT 0,
      margin_type TEXT DEFAULT 'percentage',
      margin_value NUMERIC DEFAULT 0,
      tax_percent NUMERIC DEFAULT 0,
      tax_inclusive BOOLEAN DEFAULT FALSE,
      margin_amount NUMERIC DEFAULT 0,
      tax_amount NUMERIC DEFAULT 0,
      unit_price NUMERIC DEFAULT 0,
      landed_price NUMERIC DEFAULT 0,
      selling_price NUMERIC DEFAULT 0,
      effective_date DATE,
      expires_at DATE,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE ${PRICING}
      ADD COLUMN IF NOT EXISTS product_code TEXT,
      ADD COLUMN IF NOT EXISTS product_name TEXT,
      ADD COLUMN IF NOT EXISTS product_type TEXT,
      ADD COLUMN IF NOT EXISTS generic_name TEXT,
      ADD COLUMN IF NOT EXISTS manufacturer TEXT,
      ADD COLUMN IF NOT EXISTS strength TEXT,
      ADD COLUMN IF NOT EXISTS sale_uom TEXT,
      ADD COLUMN IF NOT EXISTS pricing_mode TEXT DEFAULT 'cost_plus',
      ADD COLUMN IF NOT EXISTS base_cost NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS mrp NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS margin_type TEXT DEFAULT 'percentage',
      ADD COLUMN IF NOT EXISTS margin_value NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS tax_percent NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS margin_amount NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS tax_amount NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS unit_price NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS landed_price NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS selling_price NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS effective_date DATE,
      ADD COLUMN IF NOT EXISTS expires_at DATE,
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_pricing_code_active ON ${PRICING} (product_code, is_active, effective_date DESC)`,
  );
}

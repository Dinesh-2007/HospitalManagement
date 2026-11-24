import type { Pool } from "pg";

export async function ensureMainSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hospitals (
      id SERIAL PRIMARY KEY,
      hospital_name VARCHAR(255) NOT NULL,
      admin_mail VARCHAR(255) NOT NULL,
      creator_name VARCHAR(255) NOT NULL,
      site_name VARCHAR(255) UNIQUE NOT NULL,
      phone_number VARCHAR(100) NOT NULL,
      country VARCHAR(255),
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      currency_code VARCHAR(10) NOT NULL DEFAULT 'INR',
      currency_name VARCHAR(255) NOT NULL DEFAULT 'Indian Rupee',
      currency_symbol VARCHAR(10) NOT NULL DEFAULT '₹',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS country VARCHAR(255)`);
  await pool.query(`ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata'`);
  await pool.query(`ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'INR'`);
  await pool.query(`ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS currency_name VARCHAR(255) NOT NULL DEFAULT 'Indian Rupee'`);
  await pool.query(`ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS currency_symbol VARCHAR(10) NOT NULL DEFAULT '₹'`);
}

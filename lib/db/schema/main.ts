import type { Pool, PoolClient } from "pg";

export async function ensureMainSchema(pool: Pool | PoolClient): Promise<void> {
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

  await pool.query(`
    ALTER TABLE hospitals
      ADD COLUMN IF NOT EXISTS country VARCHAR(255),
      ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'INR',
      ADD COLUMN IF NOT EXISTS currency_name VARCHAR(255) NOT NULL DEFAULT 'Indian Rupee',
      ADD COLUMN IF NOT EXISTS currency_symbol VARCHAR(10) NOT NULL DEFAULT '₹'
  `);

  await Promise.all([
    pool.query(`
      CREATE TABLE IF NOT EXISTS super_admins (
        id SERIAL PRIMARY KEY,
        username VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS tenant_settings (
        site_name VARCHAR(255) PRIMARY KEY REFERENCES hospitals(site_name) ON DELETE CASCADE,
        is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        max_users INTEGER,
        notes TEXT,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS tenant_feature_gates (
        id SERIAL PRIMARY KEY,
        site_name VARCHAR(255) NOT NULL REFERENCES hospitals(site_name) ON DELETE CASCADE,
        page_key VARCHAR(500) NOT NULL,
        UNIQUE(site_name, page_key)
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS page_groups (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        description TEXT,
        page_keys TEXT[] NOT NULL DEFAULT '{}',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        actor VARCHAR(255) NOT NULL,
        actor_type VARCHAR(50) NOT NULL DEFAULT 'super_admin',
        action VARCHAR(100) NOT NULL,
        target_type VARCHAR(100),
        target_id VARCHAR(255),
        details JSONB,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `),
  ]);

  await Promise.all([
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_tenant_feature_gates_site_name
        ON tenant_feature_gates(site_name)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
        ON audit_logs(created_at DESC)
    `),
  ]);
}

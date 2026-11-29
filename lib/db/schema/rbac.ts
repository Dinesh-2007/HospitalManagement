import type { Pool, PoolClient } from "pg";

export async function ensureRbacSchema(pool: Pool | PoolClient): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS roles (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) UNIQUE NOT NULL,
      description TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await Promise.all([
    pool.query(`
      CREATE TABLE IF NOT EXISTS role_page_permissions (
        id SERIAL PRIMARY KEY,
        role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        page_key VARCHAR(500) NOT NULL,
        UNIQUE(role_id, page_key)
      )
    `),
    pool.query(`
      CREATE TABLE IF NOT EXISTS user_page_overrides (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        page_key VARCHAR(500) NOT NULL,
        effect VARCHAR(10) NOT NULL DEFAULT 'allow',
        UNIQUE(user_id, page_key)
      )
    `),
    pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL
    `),
  ]);

  await pool.query(`
    ALTER TABLE user_page_overrides
    ADD COLUMN IF NOT EXISTS effect VARCHAR(10) NOT NULL DEFAULT 'allow'
  `);

  await Promise.all([
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_role_page_permissions_role_id
        ON role_page_permissions(role_id)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_user_page_overrides_user_id
        ON user_page_overrides(user_id)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_users_role_id
        ON users(role_id)
    `),
  ]);
}

import type { Pool, PoolClient } from "pg";

export async function tableExists(
  pool: Pool | PoolClient,
  tableName: string,
): Promise<boolean> {
  const result = await pool.query<{ exists: boolean }>(
    `
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = $1
      ) AS exists
    `,
    [tableName],
  );
  return Boolean(result.rows[0]?.exists);
}

export async function columnExists(
  pool: Pool | PoolClient,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const result = await pool.query<{ exists: boolean }>(
    `
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
      ) AS exists
    `,
    [tableName, columnName],
  );
  return Boolean(result.rows[0]?.exists);
}

export async function isColumnGenerated(
  pool: Pool | PoolClient,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const result = await pool.query<{ is_generated: string }>(
    `
      SELECT is_generated
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
      LIMIT 1
    `,
    [tableName, columnName],
  );
  return result.rows[0]?.is_generated === "ALWAYS";
}

import type { Pool, PoolClient } from "pg";

type HelperCacheEntry = { value: boolean; expiresAt: number };

const TRUE_TTL_MS = 5 * 60_000;
const FALSE_TTL_MS = 60_000;

const helperCache = new WeakMap<Pool | PoolClient, Map<string, HelperCacheEntry>>();

function getPoolCache(pool: Pool | PoolClient): Map<string, HelperCacheEntry> {
  let map = helperCache.get(pool);
  if (!map) {
    map = new Map<string, HelperCacheEntry>();
    helperCache.set(pool, map);
  }
  return map;
}

export function invalidateSchemaHelperCache(pool: Pool | PoolClient): void {
  helperCache.delete(pool);
}

export async function tableExists(
  pool: Pool | PoolClient,
  tableName: string,
): Promise<boolean> {
  const cache = getPoolCache(pool);
  const key = `table:${tableName}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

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
  const exists = Boolean(result.rows[0]?.exists);
  cache.set(key, {
    value: exists,
    expiresAt: Date.now() + (exists ? TRUE_TTL_MS : FALSE_TTL_MS),
  });
  return exists;
}

export async function columnExists(
  pool: Pool | PoolClient,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const cache = getPoolCache(pool);
  const key = `col:${tableName}:${columnName}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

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
  const exists = Boolean(result.rows[0]?.exists);
  cache.set(key, {
    value: exists,
    expiresAt: Date.now() + (exists ? TRUE_TTL_MS : FALSE_TTL_MS),
  });
  return exists;
}

export async function isColumnGenerated(
  pool: Pool | PoolClient,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const cache = getPoolCache(pool);
  const key = `gen:${tableName}:${columnName}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const result = await pool.query<{ is_generated: string }>(
    `
      SELECT is_generated
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
      LIMIT 1
    `,
    [tableName, columnName],
  );
  const isGen = result.rows[0]?.is_generated === "ALWAYS";
  cache.set(key, {
    value: isGen,
    expiresAt: Date.now() + TRUE_TTL_MS,
  });
  return isGen;
}

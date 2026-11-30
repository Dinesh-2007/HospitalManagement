import dns from "node:dns";
import net from "node:net";
import {
  Pool,
  type PoolClient,
  type QueryResult,
  type QueryResultRow,
  types,
} from "pg";

// Force DATE (oid 1082) to be returned as YYYY-MM-DD strings instead of Date objects
// to prevent timezone shifting in JSON serialization.
types.setTypeParser(1082, (val) => val);

// Remote PostgreSQL hosts (e.g. AWS RDS/Neon) return both A and AAAA records and
// often have ~200-250ms TCP RTT. Node.js 20+ Happy Eyeballs defaults to a 250ms
// per-address timeout, which aborts IPv4 attempts and fails with AggregateError
// (ETIMEDOUT + ENETUNREACH) on IPv4-only hosts. Prefer IPv4 and raise the attempt
// timeout while keeping IPv6 fallback intact.
dns.setDefaultResultOrder("ipv4first");
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function") {
  net.setDefaultAutoSelectFamilyAttemptTimeout(5_000);
}

declare global {
  var __hsmsPool: Pool | undefined;
  var __tenantPools: Record<string, Pool> | undefined;
}

function attachPoolErrorHandler(p: Pool, label: string): Pool {
  p.on("error", (err) => {
    console.error("[pg pool error]", label, err.message);
  });
  return p;
}

function createPoolConfig(database?: string) {
  return {
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: database ?? process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
    ssl: process.env.SSL === "true",
    max: database ? 6 : 8,
    idleTimeoutMillis: 10 * 60_000,
    connectionTimeoutMillis: 25_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  };
}

const pool =
  globalThis.__hsmsPool ??
  attachPoolErrorHandler(new Pool(createPoolConfig()), "main");
const tenantPools: Record<string, Pool> = globalThis.__tenantPools ?? {};

globalThis.__hsmsPool = pool;
globalThis.__tenantPools = tenantPools;

export function getSafeDbName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
}

export async function createTenantDbIfNotExists(
  hospitalName: string,
): Promise<string> {
  const safeDbName = getSafeDbName(hospitalName);

  const res = await pool.query(
    `SELECT datname FROM pg_catalog.pg_database WHERE datname = $1`,
    [safeDbName],
  );

  if (res.rowCount === 0) {
    await pool.query(`CREATE DATABASE "${safeDbName}"`);
  }

  return safeDbName;
}

export async function getTenantDB(hospitalName: string): Promise<Pool> {
  const safeDbName = getSafeDbName(hospitalName);

  if (tenantPools[safeDbName]) {
    return tenantPools[safeDbName];
  }

  const newPool = attachPoolErrorHandler(
    new Pool(createPoolConfig(safeDbName)),
    safeDbName,
  );
  tenantPools[safeDbName] = newPool;
  return newPool;
}

export function warmTenantPool(hospitalName: string): void {
  const safeDbName = getSafeDbName(hospitalName);
  if (!safeDbName || tenantPools[safeDbName]) return;
  void (async () => {
    try {
      const targetPool = await getTenantDB(hospitalName);
      const { ensureTenantSchema } = await import("@/lib/db/schema");
      await ensureTenantSchema(targetPool, hospitalName);
    } catch {
      // Background warmup only
    }
  })();
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(
  targetPool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await targetPool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors after an already-failed statement
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function closeTenantPool(hospitalName: string): Promise<void> {
  const safeDbName = getSafeDbName(hospitalName);
  const poolToClose = tenantPools[safeDbName];
  if (!poolToClose) return;
  delete tenantPools[safeDbName];
  await poolToClose.end().catch(() => {});
}

export async function closeAllPools(): Promise<void> {
  await Promise.allSettled([
    pool.end(),
    ...Object.values(tenantPools).map((p) => p.end()),
  ]);
}

export default pool;

import pool from "@/lib/db";
import { ensureMainSchema } from "@/lib/db/schema";

export type HospitalCurrencyConfig = {
  code: string;
  name: string;
  symbol: string;
};

export type HospitalConfig = {
  exists: boolean;
  timezone: string;
  country: string;
  currency: HospitalCurrencyConfig;
};

const DEFAULT_CONFIG: HospitalConfig = {
  exists: false,
  timezone: "Asia/Kolkata",
  country: "India",
  currency: {
    code: "INR",
    name: "Indian Rupee",
    symbol: "₹",
  },
};

const CACHE_TTL_MS = 5 * 60 * 1000;

type CacheEntry = { value: HospitalConfig; expiresAt: number };

declare global {
  var __hsmsHospitalConfigCache: Map<string, CacheEntry> | undefined;
  var __hsmsHospitalConfigInflight: Map<string, Promise<HospitalConfig>> | undefined;
}

const configCache =
  globalThis.__hsmsHospitalConfigCache ?? new Map<string, CacheEntry>();
const configInflight =
  globalThis.__hsmsHospitalConfigInflight ?? new Map<string, Promise<HospitalConfig>>();

globalThis.__hsmsHospitalConfigCache = configCache;
globalThis.__hsmsHospitalConfigInflight = configInflight;

/**
 * Fetches timezone, country, and currency for a hospital in one single-flight cached query.
 */
export async function getHospitalConfig(hname: string): Promise<HospitalConfig> {
  const key = hname.trim().toLowerCase();
  if (!key) return DEFAULT_CONFIG;

  const cached = configCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const inflight = configInflight.get(key);
  if (inflight) {
    return inflight;
  }

  const promise = (async (): Promise<HospitalConfig> => {
    try {
      await ensureMainSchema(pool);
      const result = await pool.query<{
        timezone: string | null;
        country: string | null;
        currency_code: string | null;
        currency_name: string | null;
        currency_symbol: string | null;
      }>(
        `SELECT timezone, country, currency_code, currency_name, currency_symbol
         FROM hospitals
         WHERE LOWER(site_name) = LOWER($1)
         LIMIT 1`,
        [hname.trim()],
      );

      const row = result.rows[0];
      const data: HospitalConfig = row
        ? {
            exists: true,
            timezone: row.timezone || DEFAULT_CONFIG.timezone,
            country: row.country || DEFAULT_CONFIG.country,
            currency: {
              code: row.currency_code || DEFAULT_CONFIG.currency.code,
              name: row.currency_name || DEFAULT_CONFIG.currency.name,
              symbol: row.currency_symbol || DEFAULT_CONFIG.currency.symbol,
            },
          }
        : DEFAULT_CONFIG;

      if (row) {
        configCache.set(key, { value: data, expiresAt: Date.now() + CACHE_TTL_MS });
      }
      return data;
    } catch {
      return DEFAULT_CONFIG;
    } finally {
      configInflight.delete(key);
    }
  })();

  configInflight.set(key, promise);
  return promise;
}

/**
 * Clears the cached hospital configuration for a tenant.
 */
export function clearHospitalConfigCache(hname: string): void {
  const key = hname.trim().toLowerCase();
  configCache.delete(key);
}

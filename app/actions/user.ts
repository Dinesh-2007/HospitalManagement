"use server";

import { getTenantDB } from "@/lib/db";
import { getStaffSession } from "@/lib/auth/session";

export async function getCurrentUser(hname: string) {
  const session = await getStaffSession(hname);
  return session?.username ?? null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientDbError(error: unknown) {
  if (!(error instanceof Error)) return false;

  const msg = error.message || "";
  const name = error.name;

  return (
    msg.includes("ETIMEDOUT") ||
    msg.includes("ENETUNREACH") ||
    name === "AggregateError" ||
    msg.includes("connect")
  );
}

export async function getCurrentUserRole(hname: string) {
  const username = await getCurrentUser(hname);

  if (!username) {
    return null;
  }

  const pool = await getTenantDB(hname);

  const queryOnce = async () => {
    const result = await pool.query<{ role: string | null }>(
      "SELECT role FROM users WHERE username = $1 LIMIT 1",
      [username],
    );
    return result.rows[0]?.role ?? null;
  };

  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await queryOnce();
    } catch (error) {
      lastError = error;

      if (!isTransientDbError(error) || attempt === maxAttempts) {
        throw error;
      }

      const backoffMs = attempt === 1 ? 200 : 500;
      await sleep(backoffMs);
    }
  }

  throw lastError;
}

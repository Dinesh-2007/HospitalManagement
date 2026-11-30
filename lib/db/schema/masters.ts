import type { Pool } from "pg";
import { invalidateSchemaHelperCache } from "@/lib/db/helpers";
import { columnNameFromFieldId, quoteIdentifier } from "@/lib/master-form-table";

export type DynamicFormField = {
  id: string;
  type:
    | "text"
    | "number"
    | "select"
    | "multiselect"
    | "checkbox"
    | "display"
    | "datetime-local"
    | "date"
    | "time"
    | "textarea"
    | "phone";
};

function getColumnType(fieldType: DynamicFormField["type"]): string {
  switch (fieldType) {
    case "number":
      return "NUMERIC";
    case "date":
      return "DATE";
    case "time":
      return "TIME";
    case "datetime-local":
      return "TIMESTAMP";
    case "multiselect":
    case "checkbox":
      return "JSONB";
    default:
      return "TEXT";
  }
}

declare global {
  var __hsmsMasterTableCache: Map<string, Promise<void>> | undefined;
}

const masterTableCache =
  globalThis.__hsmsMasterTableCache ?? new Map<string, Promise<void>>();
globalThis.__hsmsMasterTableCache = masterTableCache;

export async function ensureDynamicMasterTable(
  pool: Pool,
  tenantKey: string,
  tableName: string,
  fields: DynamicFormField[],
): Promise<void> {
  const fieldSignature = fields
    .map((f) => `${columnNameFromFieldId(f.id)}:${getColumnType(f.type)}`)
    .sort()
    .join(",");
  const cacheKey = `${tenantKey}:${tableName}:${fieldSignature}`;

  const existing = masterTableCache.get(cacheKey);
  if (existing) {
    return existing;
  }

  const run = (async () => {
    const quotedTable = quoteIdentifier(tableName);
    let createSql = `
      CREATE TABLE IF NOT EXISTS ${quotedTable} (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    if (tableName === "item_category_master") {
      createSql = `
        CREATE TABLE IF NOT EXISTS item_category_master (
          id BIGSERIAL PRIMARY KEY,
          group_code TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    } else if (tableName === "manufacturer_master") {
      createSql = `
        CREATE TABLE IF NOT EXISTS manufacturer_master (
          id BIGSERIAL PRIMARY KEY,
          manufacturer_code TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    } else if (tableName === "uom_master") {
      createSql = `
        CREATE TABLE IF NOT EXISTS uom_master (
          id BIGSERIAL PRIMARY KEY,
          uom_code TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    } else if (tableName === "generic_master") {
      createSql = `
        CREATE TABLE IF NOT EXISTS generic_master (
          id BIGSERIAL PRIMARY KEY,
          generic_code TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    } else if (tableName === "vendor_master") {
      createSql = `
        CREATE TABLE IF NOT EXISTS vendor_master (
          id BIGSERIAL PRIMARY KEY,
          vendor_code TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    } else if (tableName === "tax_master") {
      createSql = `
        CREATE TABLE IF NOT EXISTS tax_master (
          id BIGSERIAL PRIMARY KEY,
          tax_code TEXT UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    }

    await pool.query(createSql);

    const existingColumnsResult = await pool.query<{ column_name: string }>(
      `
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
      `,
      [tableName],
    );

    const existingColumns = new Set(
      existingColumnsResult.rows.map((row) => row.column_name),
    );
    const hadTableColumns = existingColumns.size > 0;

    const missingClauses: string[] = [];
    const seenCols = new Set<string>();
    for (const field of fields) {
      const columnName = columnNameFromFieldId(field.id);
      if (existingColumns.has(columnName) || seenCols.has(columnName)) continue;
      seenCols.add(columnName);
      missingClauses.push(
        `ADD COLUMN IF NOT EXISTS ${quoteIdentifier(columnName)} ${getColumnType(field.type)}`,
      );
    }

    if (
      tableName === "doctor_consultation_entry" &&
      !existingColumns.has("rno") &&
      !seenCols.has("rno")
    ) {
      missingClauses.push(`ADD COLUMN IF NOT EXISTS rno TEXT`);
    }

    if (missingClauses.length > 0) {
      await pool.query(
        `ALTER TABLE ${quotedTable}\n        ${missingClauses.join(",\n        ")}`,
      );
    }

    if (!hadTableColumns || missingClauses.length > 0) {
      invalidateSchemaHelperCache(pool, tableName);
    }
  })().catch((err) => {
    masterTableCache.delete(cacheKey);
    throw err;
  });

  masterTableCache.set(cacheKey, run);
  return run;
}

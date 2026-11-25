# Database Guide

PostgreSQL access is centralized in `lib/db/` (`lib/db.ts` re-exports `lib/db/pool.ts` and `lib/db/helpers.ts`).

## 1. Connection Pools & Helpers

### `lib/db/pool.ts`
- **DATE OID 1082 Override**: Registers `types.setTypeParser(1082, (val) => val)` so PostgreSQL `DATE` values remain `"YYYY-MM-DD"` strings instead of shifting across timezones when converted to JS `Date` objects.
- **Pool Config**: Reads `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT` (default `5432`), and `SSL === "true"`. Caps each pool at `max: 20`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 10_000`.
- **Exports**:
  - `pool` (default export) & `query(text, params)` — queries the main directory database.
  - `getSafeDbName(name)` — lowercases and replaces non-`[a-z0-9_]` characters with `_`.
  - `createTenantDbIfNotExists(hospitalName)` — creates the tenant DB if absent in `pg_catalog.pg_database`.
  - `getTenantDB(hospitalName)` — returns cached `Pool` for a tenant DB.
  - `withTransaction(pool, async (client) => ...)` — acquires a dedicated `PoolClient`, wraps execution in `BEGIN` / `COMMIT` / `ROLLBACK`, and always releases the client in `finally`. Never run `pool.query("BEGIN")` directly on a pool.
  - `closeTenantPool(hospitalName)` — closes and evicts a single tenant pool (used on tenant deletion).
  - `closeAllPools()` — gracefully closes main and tenant pools.

### `lib/db/helpers.ts`
- `tableExists(pool, tableName)` — checks `information_schema.tables` (cached per pool via `WeakMap`: 5-minute TTL when true, 1-minute TTL when false).
- `columnExists(pool, tableName, columnName)` — checks `information_schema.columns` (cached per pool via `WeakMap`).
- `isColumnGenerated(pool, tableName, columnName)` — detects `is_generated = 'ALWAYS'` or `generation_expression IS NOT NULL` (cached per pool via `WeakMap`, used by `patients.service.ts` so `patient_registration` writes work whether legacy tenant DBs have `patient_name` as a generated column or plain `TEXT`).
- `invalidateSchemaHelperCache(pool)` — clears cached introspection results for a pool.

---

## 2. Schema Orchestration (`lib/db/schema/index.ts`)

| Function | Purpose |
| --- | --- |
| `ensureMainSchema(pool)` | Initializes Main DB (`hospitals`, `super_admins`, `tenant_settings`, `tenant_feature_gates`, `page_groups`, `audit_logs`). Cached on `globalThis.__hsmsMainSchemaPromise`. |
| `ensureTenantSchema(pool, hospitalName)` | Initializes all static tenant schemas (`users`, `rbac`, `patients`, `appointments`, `clinical`, `pharmacy`, `billing`, `infrastructure`) once per process per tenant key. |
| `ensureDynamicMasterTable(pool, tenantKey, tableName, fields)` | Creates/evolves dynamic master & entry tables from field schemas, cached by `${tenantKey}:${tableName}:${fieldSignature}`. |

---

## 3. Main Database Schema (`lib/db/schema/main.ts`)

- **`hospitals`**: `id`, `hospital_name`, `admin_mail`, `creator_name`, `site_name` (`UNIQUE`), `phone_number`, `country`, `timezone` (default `'Asia/Kolkata'`), `currency_code` (default `'INR'`), `currency_name` (default `'Indian Rupee'`), `currency_symbol` (default `'₹'`), `created_at`.
- **`super_admins`**: `id`, `username` (`UNIQUE`), `password_hash`, `created_at`.
- **`tenant_settings`**: `site_name` (`PRIMARY KEY REFERENCES hospitals(site_name) ON DELETE CASCADE`), `is_enabled` (default `TRUE`), `max_users`, `notes`, `updated_at`.
- **`tenant_feature_gates`**: `id`, `site_name` (`REFERENCES hospitals(site_name) ON DELETE CASCADE`), `page_key` (`UNIQUE(site_name, page_key)`), indexed on `idx_tenant_feature_gates_site_name`.
- **`page_groups`**: `id`, `name` (`UNIQUE`), `description`, `page_keys` (`TEXT[]`), `created_at`.
- **`audit_logs`**: `id`, `actor`, `actor_type` (default `'super_admin'`), `action`, `target_type`, `target_id`, `details` (`JSONB`), `created_at`, indexed on `idx_audit_logs_created_at`.

---

## 4. Tenant Database Schemas

| Schema Module | Tables / Sequences | Key Notes |
| --- | --- | --- |
| `lib/db/schema/users.ts` | `users` (`id`, `username` UNIQUE, `password` bcrypt hash, `role`, `created_at`) | Default admin seeded during tenant creation |
| `lib/db/schema/rbac.ts` | `roles`, `role_page_permissions`, `user_page_overrides`, `users.role_id` | Stores custom tenant roles, per-role page keys, and per-user allow/deny overrides (`effect` `'allow'` / `'deny'`); indexes on `role_id` and `user_id` |
| `lib/db/schema/patients.ts` | `patient_registration` (`patient_id` UNIQUE, `first_name`, `last_name`, `patient_name`, `dob`, `gender`, `mobile` UNIQUE, `mobile_country_code`, `linked_patient_id`, `relationship_ship_linked_patient`, demographics, visit counters) | `linked_patient_id` links dependent family members |
| `lib/db/schema/appointments.ts` | `appointments`, `appointment_transfer_history`, `patient_notifications`, `appointment_audit_logs` | Partial unique index `appointments_unique_slot_idx` on `(appointment_date, department, doctor, appointment_time)` for active statuses (`Scheduled`, `Rescheduled`, `Checked In`, `Vitals`, `Conslt`, `Lab`, `Pharmacy`, `Completed`) |
| `lib/db/schema/clinical.ts` | `vitals`, `doctor_profile`, `patient_care_plan_execution`, `doctor_consultation_entry` (extra columns `rno`, `care_plans`, `billing_status` when created) | Drops legacy unique constraint on `vitals.patient_id` so patients have per-visit vitals |
| `lib/db/schema/pharmacy.ts` | `pharmacy_dispensing` (`token_number`, `patient_name`, `payment_status`, `billing_amount`, `medicine_lines`, `pharmacy_only`, `patient_phone`, `patient_dob`) + sequence `pharmacy_token_seq` | Supports both prescription dispensing and walk-in pharmacy-only bills with collision-free sequential tokens (`PH-YYYYMMDD-XXXX`) |
| `lib/db/schema/billing.ts` | `billing_invoice` + sequence `billing_invoice_seq` | Sequence guarantees collision-free sequential invoice numbers (`INV-YYYY-XXXX`) inside `withTransaction` |
| `lib/db/schema/infrastructure.ts` | Dynamic names via `TABLE_NAMES` (`lib/infrastructure.ts`) + `bed_billing_line` (`Rate/day`, `start_at`, `end_at`, `days_count`, `total_amount`, `status`) | Covers buildings, floors, floor-departments, ward instances, rooms, room purposes, beds, bed allocations, transfer history, bed status audits, and bed billing lines |
| `lib/db/schema/masters.ts` | Any form/master table resolved by `tableNameFromCardTitle` / `ensureSafeIdentifier` | Special unique key tables: `item_category_master` (`group_code`), `manufacturer_master` (`manufacturer_code`), `uom_master` (`uom_code`); field types map to `NUMERIC`, `DATE`, `TIME`, `TIMESTAMP`, `JSONB`, or `TEXT` |

### Secondary Indexes
Each static tenant schema module defines `CREATE INDEX IF NOT EXISTS` statements on high-frequency lookup and join columns:
- `patients`: `(mobile)`, `(linked_patient_id)`, `(LOWER(patient_name))`
- `appointments` & audit tables: `(appointment_date, doctor, status)`, `(patient_id)`, `(patient_phone)`, `appointment_transfer_history(appointment_id, transferred_at DESC)`, `appointment_audit_logs(appointment_id, created_at DESC)`, `patient_notifications(patient_id, created_at DESC)`
- `clinical`: `vitals(appointment_id)`, `vitals(patient_id, created_at DESC)`, `care_plan_exec(patient_id, consultation_id)`, `doctor_profile(doctor_code)`, `doctor_consultation_entry(token_number)`, `doctor_consultation_entry(status, billing_status)`
- `pharmacy`: `pharmacy_dispensing(token_number)`, `pharmacy_dispensing(patient_phone)`, `pharmacy_dispensing(created_at DESC)`
- `billing`: `billing_invoice(created_at DESC)`, `(patient_phone)`, `(token_number)`, `(patient_id)`
- `infrastructure`: `floor(building_id)`, `room(ward_instance_id)`, `bed(room_id)`, `bed(status)`, `bed(patient_id)`, `bed_allocation(bed_id, status)`, `bed_allocation(patient_id, status)`, `bed_billing_line(patient_id, status)`, `bed_transfer_history(patient_id, transferred_at DESC)`, `bed_status_audit(bed_id, changed_at DESC)`, `housekeeping_task(status, bed_id)`

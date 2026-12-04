# Database Guide

PostgreSQL access is centralized in `lib/db/` (`lib/db.ts` re-exports `lib/db/pool.ts` and `lib/db/helpers.ts`).

## 1. Connection Pools & Helpers

### `lib/db/pool.ts`
- **Happy Eyeballs / IPv4-First Network Tuning**: Sets `dns.setDefaultResultOrder("ipv4first")` and `net.setDefaultAutoSelectFamilyAttemptTimeout(5_000)` at module load. Remote PostgreSQL hosts (e.g., AWS RDS) publish both A and AAAA records with ~200–250ms RTT, which causes Node.js 20+'s default 250ms Happy Eyeballs per-address timeout to abort IPv4 attempts and throw `AggregateError` (`ETIMEDOUT` + `ENETUNREACH`) on IPv4-only machines. Raising the attempt timeout while preferring IPv4 resolves the issue and preserves IPv6 fallback.
- **DATE OID 1082 Override**: Registers `types.setTypeParser(1082, (val) => val)` so PostgreSQL `DATE` values remain `"YYYY-MM-DD"` strings instead of shifting across timezones when converted to JS `Date` objects.
- **Pool Config**: Reads `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT` (default `5432`), and `SSL === "true"`. Caps each pool at `max: 8` (Main) / `max: 6` (per tenant) so remote TLS handshakes do not saturate connections, with `idleTimeoutMillis: 600_000` (10 minutes), `connectionTimeoutMillis: 25_000`, `keepAlive: true`, `keepAliveInitialDelayMillis: 10_000`, and attached `pool.on("error")` listeners. Main and tenant pool maps persist on `globalThis.__hsmsPool` and `globalThis.__tenantPools` across all environments so Next.js Server Actions and Route Handlers share warm pools.
- **Exports**:
  - `pool` (default export) & `query(text, params)` — queries the main directory database.
  - `getSafeDbName(name)` — lowercases and replaces non-`[a-z0-9_]` characters with `_`.
  - `createTenantDbIfNotExists(hospitalName)` — creates the tenant DB if absent in `pg_catalog.pg_database`.
  - `getTenantDB(hospitalName)` — returns cached `Pool` for a tenant DB.
  - `warmTenantPool(hospitalName)` — non-blocking background pool + `_hsms_schema_meta` warmup invoked from `app/[Hname]/layout.tsx` when the tenant exists.
  - `withTransaction(pool, async (client) => ...)` — acquires a dedicated `PoolClient`, wraps execution in `BEGIN` / `COMMIT` / `ROLLBACK`, and always releases the client in `finally`. Never run `pool.query("BEGIN")` directly on a pool.
  - `closeTenantPool(hospitalName)` — closes and evicts a single tenant pool (used on tenant deletion).
  - `closeAllPools()` — gracefully closes main and tenant pools.

### `lib/db/helpers.ts`
- `tableExists(pool, tableName)` — checks `information_schema.tables` (cached per pool via `WeakMap`: 5-minute TTL when true, 1-minute TTL when false).
- `getPublicTables(pool)` — caches `SELECT tablename FROM pg_tables WHERE schemaname = 'public'` per pool (5-minute TTL) for fast multi-table batch queries.
- `columnExists(pool, tableName, columnName)` — checks `information_schema.columns` (cached per pool via `WeakMap`).
- `isColumnGenerated(pool, tableName, columnName)` — detects `is_generated = 'ALWAYS'` or `generation_expression IS NOT NULL` (cached per pool via `WeakMap`, used by `patients.service.ts` so `patient_registration` writes work whether legacy tenant DBs have `patient_name` as a generated column or plain `TEXT`).
- `invalidateSchemaHelperCache(pool, tableName?)` — clears cached introspection results (and `getPublicTables` when missing or omitted) for a specific table (`table:${tableName}`, `col:${tableName}:*`, `gen:${tableName}:*`) or for the entire pool when `tableName` is omitted.

---

## 2. Schema Orchestration & Versioning (`lib/db/schema/index.ts`)

Both the Main DB and each Tenant DB store a single version stamp row `(id = 1, version = N)` in `_hsms_schema_meta`. Warm workers resolve via `globalThis` promise caches (`0` DB queries), while cold workers run **one `SELECT version FROM _hsms_schema_meta WHERE id = 1` check** instead of re-running 130+ DDL statements. When initialization or a version upgrade actually needs to run, `ensureMainSchema` / `ensureTenantSchema` acquires **1 dedicated `PoolClient`** and executes schema modules sequentially on that single connection so remote TLS handshakes never spike. Full DDL only executes for new DBs, when `CURRENT_MAIN_SCHEMA_VERSION` / `CURRENT_TENANT_SCHEMA_VERSION` increases, or when `POST /api/[Hname]/init` is invoked (`force: true`).

| Function | Purpose |
| --- | --- |
| `ensureMainSchema(pool, options?)` | Initializes Main DB (`hospitals`, `super_admins`, `tenant_settings`, `tenant_feature_gates`, `page_groups`, `audit_logs`) once per version. Cached on `globalThis.__hsmsMainSchemaPromise`. |
| `ensureTenantSchema(pool, hospitalName, options?)` | Initializes all static tenant schemas (`users`, `rbac`, `patients`, `appointments`, `clinical`, `pharmacy`, `billing`, `infrastructure`, `consultation_fee_master`, `resource_management`, `inpatient_meal_plan`, `hospital_meal_schedule_template`) in parallel dependency groups once per `CURRENT_TENANT_SCHEMA_VERSION` (`5`). Cached by versioned key on `globalThis.__hsmsTenantSchemaPromises`. |
| `getTenantSchemaStatus(pool)` | Returns `{ initialized, currentVersion, targetVersion }` from `_hsms_schema_meta`. |
| `ensureDynamicMasterTable(pool, tenantKey, tableName, fields)` | Creates/evolves dynamic master & entry tables from field schemas using batched `ALTER TABLE` and scoped `invalidateSchemaHelperCache(pool, tableName)` only when DDL changes occur; cached on `globalThis.__hsmsMasterTableCache`. |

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
| `lib/db/schema/patients.ts` | `patient_registration` (`patient_id` UNIQUE, `first_name`, `last_name`, `patient_name`, `dob`, `gender`, `mobile` with primary-only partial unique index `patient_registration_primary_mobile_uidx`, `mobile_country_code`, `linked_patient_id`, `relationship_ship_linked_patient`, demographics, visit counters) | `linked_patient_id` links dependent family members who may share the primary patient's mobile number |
| `lib/db/schema/appointments.ts` | `appointments` (includes `doctor_id`, `consultation_type`, `consultation_fee`, `fee_master_id`, `consultation_started_at`, `consultation_ended_at`), `appointment_transfer_history`, `patient_notifications`, `appointment_audit_logs`, `doctor_status_overrides`, `doctor_status_audit_logs` | Partial unique index `appointments_unique_slot_idx` on `(appointment_date, department, doctor, appointment_time)` for active statuses (`Scheduled`, `Rescheduled`, `Checked In`, `Vitals`, `Conslt`, `Lab`, `Pharmacy`, `Completed`); Tenant Schema v4 adds live consultation timestamps and doctor status override/audit tables |
| `lib/db/schema/clinical.ts` | `vitals`, `doctor_profile`, `patient_care_plan_execution`, `doctor_consultation_entry` (extra columns `rno`, `care_plans`, `billing_status`, `consultation_type`, `fee_master_id` when created) | Drops legacy unique constraint on `vitals.patient_id` so patients have per-visit vitals |
| `lib/db/schema/consultation-fee.ts` | `consultation_fee_master` (`id`, `doctor_id` FK -> `consultant_doctor_master(id)`, `consultation_type`, `consultation_fee`, `active_from`, `inactive_from`, `status`, `remarks`, `created_by`, `created_at`, `updated_at`) | Half-open date range pricing (`active_from <= date < inactive_from`); enforces `consultation_fee > 0` and `inactive_from IS NULL OR inactive_from > active_from` |
| `lib/db/schema/meal-plan.ts` | `inpatient_meal_plan` (`patient_id`, `admission_number`, `ward_name`, `room_name`, `bed_name`, `doctor_name`, `diet_type`, `start_date`, `end_date`, `food_allergies`, `special_instructions`, `prescribed_by`, `daily_schedule`, `status`), `hospital_meal_schedule_template` | Stores verified inpatient meal & diet care plans (`end_date >= start_date`) and hospital-configurable Daily Food Schedule defaults (`07:00 AM` Early Morning through `09:00 PM` Bedtime) |
| `lib/db/schema/pharmacy.ts` | `pharmacy_dispensing` (+ `dispense_status`, `subtotal_amount`, `tax_amount`, `returned_amount`, `warehouse_name`), `stock_batches`, `stock_ledger`, `pharmacy_returns` (+ sequence `pharmacy_return_seq`), `pricing` (+ `pricing_mode`, `mrp`, `tax_inclusive`, `is_active`, `generic_name`, `manufacturer`, `strength`, `sale_uom`) | Tenant Schema v2. Supports GRN batch receipts, FEFO stock deduction, generic brand substitution, versioned single-source-of-truth pricing (`cost_plus` & `mrp_inclusive`), atomic dispense transactions, and returns (`RET-YYYYMMDD-XXXX`) |
| `lib/db/schema/billing.ts` | `billing_invoice` (includes immutable `consultation_type`, `consultation_fee`, `fee_master_id`, `consultation_date` snapshot columns), `billing_payment_transactions` + sequence `billing_invoice_seq` | Sequence guarantees collision-free sequential invoice numbers (`INV-YYYY-XXXX`) inside `withTransaction`; `billing_payment_transactions` tracks timestamped payment/refund transactions |
| `lib/db/schema/infrastructure.ts` | Dynamic names via `TABLE_NAMES` (`lib/infrastructure.ts`) + `bed_billing_line` (`Rate/day`, `start_at`, `end_at`, `days_count`, `total_amount`, `status`) | Covers buildings, floors, floor-departments, ward instances, rooms, room purposes, beds, bed allocations, transfer history, bed status audits, and bed billing lines |
| `lib/db/schema/resource-management.ts` | `staff_category_master`, `staff_master` (`consultant_doctor_id` UNIQUE FK -> `consultant_doctor_master`, `linked_user_id` UNIQUE FK -> `users`, `primary_department_id`, `eligible_department_ids`), `resource_shift_master` (`shift_uid`, `shift_code` UNIQUE, `is_overnight`, `break_minutes`, `duration_minutes`), `department_staffing_requirements` (`effective_from..effective_to`), `resource_roster_periods`, `resource_duty_assignments` (immutable shift snapshots + `start_at_utc`/`end_at_utc` + optimistic `version`), `resource_leave_types`, `resource_leave_entries`, `resource_policy_settings`, `resource_audit_logs` + sequences `staff_master_code_seq`, `resource_shift_uid_seq` | Tenant Schema v5. Maps doctors without duplication, supports overnight midnight-crossing UTC overlap checks, historical roster snapshots, manual leaves, replacement tracking, and audit logs |
| `lib/db/schema/masters.ts` | Any form/master table resolved by `tableNameFromCardTitle` / `ensureSafeIdentifier` | Special unique key tables: `item_category_master` (`group_code`), `manufacturer_master` (`manufacturer_code`), `uom_master` (`uom_code`), `generic_master` (`generic_code`), `vendor_master` (`vendor_code`), `tax_master` (`tax_code`); field types map to `NUMERIC`, `DATE`, `TIME`, `TIMESTAMP`, `JSONB`, or `TEXT` |

### Secondary Indexes
Each static tenant schema module defines `CREATE INDEX IF NOT EXISTS` statements on high-frequency lookup and join columns:
- `patients`: `(mobile)`, `(linked_patient_id)`, `(LOWER(patient_name))`, normalized digit functional index `idx_patient_registration_mobile_digits`, and `idx_patient_registration_full_name_lower`
- `appointments` & audit tables: `(appointment_date, doctor, status)`, `(patient_id)`, `(patient_phone)`, `idx_appointments_id_text` on `((id::text))`, `appointment_transfer_history(appointment_id, transferred_at DESC)`, `appointment_audit_logs(appointment_id, created_at DESC)`, `patient_notifications(patient_id, created_at DESC)`
- `clinical`: `vitals(appointment_id)`, `vitals(patient_id, created_at DESC)`, `care_plan_exec(patient_id, consultation_id)`, `doctor_profile(doctor_code)`, `doctor_consultation_entry(token_number)`, `doctor_consultation_entry(status, billing_status)`
- `pharmacy`: `pharmacy_dispensing(token_number)`, `pharmacy_dispensing(patient_phone)`, `pharmacy_dispensing(created_at DESC)`, `stock_batches(item_code, expiry_date ASC NULLS LAST)`, `stock_batches(warehouse_name, item_code)`, `stock_batches(expiry_date)`, `stock_ledger(item_code, created_at DESC)`, `stock_ledger(batch_id)`, `stock_ledger(created_at DESC)`, `pharmacy_returns(dispensing_id)`, `pharmacy_returns(token_number)`, `pharmacy_returns(created_at DESC)`, `pricing(product_code, is_active, effective_date DESC)`
- `billing`: `billing_invoice(created_at DESC)`, `(patient_phone)`, `(token_number)`, `(patient_id)`
- `infrastructure`: `floor(building_id)`, `room(ward_instance_id)`, `bed(room_id)`, `bed(status)`, `bed(patient_id)`, `bed_allocation(bed_id, status)`, `bed_allocation(patient_id, status)`, `bed_billing_line(patient_id, status)`, `bed_transfer_history(patient_id, transferred_at DESC)`, `bed_status_audit(bed_id, changed_at DESC)`, `housekeeping_task(status, bed_id)`

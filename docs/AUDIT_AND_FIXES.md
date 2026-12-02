# Codebase Audit, Fixes Completed & Pre-Production Checklist

This document summarizes the cleanup, security hardening, bug fixes, and architectural separation performed ahead of production launch, along with the remaining pre-launch operational verification steps.

## 1. Completed Fixes & Refactoring

### Architecture & Code Separation
- **Centralized Database Layer**: Replaced ad-hoc `CREATE TABLE` / `ALTER TABLE` statements scattered across route handlers and helpers (`lib/currency.ts`, `lib/timezone.ts`) with declarative schema modules under `lib/db/schema/` (`main.ts`, `users.ts`, `patients.ts`, `appointments.ts`, `clinical.ts`, `pharmacy.ts`, `billing.ts`, `infrastructure.ts`, `masters.ts`, `index.ts`).
- **Clean Pool & Transaction Management (`lib/db/pool.ts`)**: Removed error-swallowing query wrapper hacks; added explicit pool limits (`max: 20`, idle & connection timeouts), shared `withTransaction`, and `closeAllPools`.
- **Service Layer (`lib/services/*`)**: Extracted all SQL and business logic out of `app/api/` route handlers and `app/actions/` into domain services (`appointments`, `billing`, `checkin`, `dispense`, `doctor-profile`, `forms`, `icd`, `infrastructure/*`, `patients`, `tenant`, `users`, `vitals`), eliminating duplicated `consultant_doctor_master` -> `users`/`doctor_profile` sync logic.
- **Typed Frontend API Client (`lib/api/*`)**: Introduced `ApiClientError`, `tenantApiUrl`, and `apiRequest` (with `NEXT_PUBLIC_API_BASE_URL` support and in-flight concurrent `GET` request deduplication), and migrated all UI `/api/` fetches in `app/` and `components/` to use `@/lib/api`.
- **Modular Page Refactoring**: Extracted shared types, formatters, and modal/table subcomponents out of large monolithic pages (`doctor-consultation`, `doctor-schedule`, `pharmacy-dispensing`, `bed-management/infrastructure`).
- **Database Indexes & Server Pagination**: Added `CREATE INDEX IF NOT EXISTS` statements across tenant schema modules (`patients`, `appointments`, `clinical`, `pharmacy`, `billing`, `infrastructure`) and bounded parameterized `LIMIT`/`OFFSET` (`parsePagination`, max 500) + billing date filters on list endpoints.
- **Runtime Input Validation (`zod`)**: Added Zod v4 schemas (`lib/validation/schemas.ts`, `lib/validation/parse.ts`) to validate all mutating request bodies (`POST`/`PUT`/`PATCH`/`DELETE`) across `app/api/[Hname]/*`.

### Security & Authentication Hardening
- **Signed Session Cookies (`lib/auth/session.ts`)**: Replaced plain/forgeable cookie identity values with HMAC-SHA256 signed tokens (`auth_<hname>` for staff, `patient_auth_<hname>` for patients) bound to the tenant `hname` and verified via Web Crypto in `proxy.ts`, Route Handlers, and Server Actions.
- **API Route Authorization**: Added `requireStaffAuth`, `requireStaffOrPatientAuth`, `isTenantAdmin`, and the `PUBLIC_READONLY_MASTER_TABLES` allowlist across `app/api/[Hname]/*` endpoints.
- **Removed Unauthenticated Destructive Endpoint**: Deleted `app/api/[Hname]/drop-type/route.ts`.
- **Safe SQL & Response Handling**: Standardized typed errors (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`) and `handleApiError` (`lib/api/response.ts`) to return proper HTTP codes without leaking stack traces or raw SQL errors.

### Bug Fixes
- **Transaction Safety in Bed Management**: Fixed broken `pool.query("BEGIN")` / `"COMMIT"` across random pool connections in `infrastructure` operations by using a pinned `PoolClient` via `withTransaction`.
- **SQL Table Name Bug in `execute_care_plan`**: Fixed query referencing non-existent table `patient` to query `patient_registration`.
- **Collision-Safe Invoice & Pharmacy Token Numbering**: Added PostgreSQL sequences `billing_invoice_seq` (`billing.service.ts`, `infrastructure/operations.service.ts`) and `pharmacy_token_seq` (`dispense.service.ts`), using hospital timezone instead of raw UTC/server clock.
- **Patient Ownership & Clinical Query Optimizations**: Added `assertPatientCanAccessRecord` (`patients.service.ts`) and `assertPatientOwnsAppointment` (`appointments.service.ts`) to prevent cross-patient IDOR, status tampering, and bulk-cancellation via `patient-auth` and `appointments` APIs; cached `tableExists`/`columnExists`/`isColumnGenerated` per pool in `lib/db/helpers.ts`; fixed `searchPatients` empty-digit `LIKE '%%'` full-table match bug; parallelized `getPendingBillings` (replacing correlated discharge subqueries with grouped `LEFT JOIN`s) and `getPatientRecords`; collapsed up to 8 sequential queries in `getDoctorProfile` into at most 2 priority-ordered queries; bounded unfiltered `getVitalsData` queries (`LIMIT 500`); added hot-path clinical indexes; and cleared timezone/currency caches on tenant metadata updates.
- **Legacy Generated Column Compatibility**: Added `isColumnGenerated` (`lib/db/helpers.ts`) so `patient_registration` writes handle legacy tenant DBs where `patient_name` is `GENERATED ALWAYS` as well as newer schemas.
- **Navigation & Dead Routes**: Fixed broken links in `lib/navigation.ts` and removed 12 duplicate stub non-`[Hname]` app route trees, unused components/SVGs (`PageBreadCrumb.tsx`, `patient-profile-menu.tsx`, `lib/db.js`), root scratch files, and a bogus `"tsc": "^2.0.4"` package dependency that shadowed TypeScript's `tsc`.
- **Next.js 16 & React 19 Compliance**: Migrated deprecated `middleware.ts` to `proxy.ts`, ensured async `params` handling, and fixed all TypeScript (`tsc --noEmit`) and ESLint (`react-hooks/set-state-in-effect`, `static-components`, `immutability`, `refs`, `no-explicit-any`) errors across the codebase.
- **Merged Feature Adaptation (`1e3036b`)**: Preserved the custom `consultant-doctor-schedule` CRUD UI (date-range day auto-detection, time-window & slot-per-day summary calculations, schedule table/edit/delete) while adapting all data calls to `@/lib/api` (`fetchFormRows`, `createFormRow`, `updateFormRow`, `deleteFormRow`), fixing tenant-scoped navigation links and React 19 hook rules.
- **Access Control & SuperAdmin SaaS (`Access_control` branch adaptation & hardening)**: Ported role-based access control (`roles`, `role_page_permissions`, `user_page_overrides` with `allow`/`deny` effects, `users.role_id`, `/{Hname}/settings`, `/{Hname}/manage-users` overrides, `/{Hname}/access-denied`, `RBACContext`) and SuperAdmin SaaS tenant/feature gating (`/SuperAdmin/*`, `super_admins`, `tenant_settings`, `tenant_feature_gates`, `page_groups`, `audit_logs`, `/{Hname}/feature-unavailable`) cleanly into the layered architecture (`lib/db/schema/{main,rbac}.ts`, `lib/auth/{crypto,jwt,session,admin,rate-limit}.ts`, `lib/services/{rbac,super-admin,users}.service.ts`, `lib/validation/schemas.ts`, `lib/api/{rbac,super-admin}.ts`, `proxy.ts`). Hardened with discriminated, tenant- and user-bound 7-day/8-hour JWTs (`kind`, `hname`, `sub`), fail-closed `tgates_*` enforcement in `proxy.ts`, 30s-cached live `isTenantEnabled` enforcement across staff, patient, and public tenant APIs, API-level `requireStaffModuleAccess` RBAC/feature-gate enforcement, auth rate limiting (`checkRateLimit`), cookie refresh on `GET /api/[Hname]/my-permissions`, advisory-locked SuperAdmin bootstrap, full SuperAdmin UI for tenant edit/delete/admin-password-reset, multi-SuperAdmin management (`/SuperAdmin/admins`), audit logging (`/SuperAdmin/audit-logs`), all tenant pages registered in `PAGE_REGISTRY`, and fixed landing page link (`app/page.tsx`).
- **SuperAdmin Theme Harmonization**: Replaced dark neon violet / radiant gradient theme in `/SuperAdmin/*` (`SuperAdminShell`, `tenants`, `page-groups`, `admins`, `audit-logs`, `login`) with the unified Hospital Suite admin theme (white sidebar, brand blue `#2563eb` highlights, clean stat cards, search bar with shortcut, theme switcher, and clean responsive tables/modals).
- **Patient Portal Booked Appointments & History Matching**:
  - `lib/services/appointments.service.ts`: Rewrote `queryAppointments` to support 10-digit phone suffix matching (`RIGHT(cleanPhone, 10)`), country-code agnostic lookup, subquery matching on `patient_registration` to resolve appointments booked by registration ID or mobile, and flexible name matching so salutation/name differences or family appointments booked under the account are not strictly disqualified.
  - `components/profile/page.tsx` & `lib/services/forms.service.ts`: Added phone/patient_id fallback to `/forms/patient_registration` search when queried by string ID/phone rather than serial primary key; added full status mapping in `buildHistory` for `Completed`, `Checked In`, and `Vitals Recorded` appointments alongside `Scheduled` and `Cancelled`.
- **Doctor Consultation Upcoming Queue & Completed Patient History**:
  - `app/[Hname]/doctor-consultation/page.tsx`: Fixed upcoming queue filter so patients who have arrived or scheduled for consultation are displayed even when vitals are pending, added vitals status indicators (`Vitals Ready` vs `Scheduled`), decoupled appointment consultation checking so returning patients with previous visits are not falsely filtered out by past consultations, added `doctorMatches` helper for case-insensitive and "Dr." prefix-tolerant doctor matching across `upcomingRows`, `draftRows`, and `completedRows`.
  - `lib/services/vitals.service.ts`: Updated SQL doctor filter to match doctors case-insensitively with regex prefix stripping (`dr.` / `dr. `).
  - `app/[Hname]/doctor-consultation/page.tsx`: Enhanced `loadHistory` to resolve patient history using `rawPid`, `pPhone`, or `pName` and preserved full patient metadata on consultation row selection so completed patients display their history accurately in the History detail tab.
- **Medicine Price & Amount Resolution from Item Master (`pharmacy-dispensing`)**:
  - `app/[Hname]/pharmacy-dispensing/utils.ts` & `page.tsx`: In Pharmacy Dispensing, `loadPricing()` fetches both `pricing` and `item_master_medicine`, indexing prices by item name, item code, and combination. Per-unit price and total medicine amounts (`receivedQty * perUnitPrice` or `prescribedQty * perUnitPrice`) are automatically populated from `sales_price` / `salesPrice` / `last_purchase_price` when prescriptions are loaded or medicines are added via item master search.
- **Doctor Consultation Completed Patient "Seen Access" (Read-Only Locking)**:
  - `app/[Hname]/doctor-consultation/page.tsx`: Added computed `isConsultationCompleted` guard (detecting `queueTab === "Completed"`, record status `"Completed"` / `"conslt"`, or appointment status `"Completed"`). Disabled and locked all 7 consultation sections (Patient Info, Chief Complaints / Treatment Notes, Vitals, ICD-11 Diagnosis, Advice/Referral/Signatures, Care Plan, and Prescriptions). Replaced editing/draft/complete buttons with a green "Consultation Finalized (Seen / View Only)" banner, a "Completed Consultation (Seen Access)" badge, and a "Back to Queue" button. Guarded `saveForm` against saving completed records.
  - `_components/multi-select-dropdown.tsx`, `_components/screening-imaging-table.tsx`, `_components/doctor-treatment-note-group.tsx`, `_components/care-plan-table.tsx`, `prescription-table.tsx`: Added `disabled` and `readOnly` prop support, disabling row add/remove, file upload, text inputs, schedule selectors, and dropdown interactions when consultation is finalized.
- **Doctor Consultation ICD-11 Prescription Addition Fix**:
  - `app/[Hname]/doctor-consultation/prescription-table.tsx`: Replaced flawed internal prescription synchronization logic with a robust `prevValueRef` pattern to prevent React state clobbering when external diagnosis/patient data updates.
  - Set default dosage schedule to morning + night (1-0-1) for new medicines so `totalQty` auto-computes (e.g., 10 units for 5 days), eliminating empty quantity blockers.
  - Added `onMouseDown` with `e.preventDefault()` on autocomplete items in ICD-11 search and medicine search dropdowns to prevent input blur collisions from unmounting dropdowns before selection.
  - Supported both Item Master medicine selection (with sales/purchase price resolution) and custom typed medicine input with Enter key submission.
- **Prescription Modal Strict Pharmacy Inventory Masters Integration & Unwanted Defaults Removal**:
  - `app/[Hname]/doctor-consultation/prescription-table.tsx`:
    - **Strict Master-Only Dropdowns**: Removed all hardcoded dummy fallback arrays (`FALLBACK_MEDICINE_TYPE_OPTIONS`, `FALLBACK_UOM_OPTIONS`, and `FOOD_TIMING_OPTIONS`). Dropdowns now exclusively render records configured in the tenant's Pharmacy Inventory Masters:
      - **Medicine Type**: Fetched strictly from `item_category_master` (`group_name`) and categories in `item_master_medicine`.
      - **UOM (Unit) \***: Fetched strictly from `uom_master` (`uom_code` & `uom_description` formatted as `${code} - ${description}`) and UOMs in `item_master_medicine`.
      - **Food Timing**: Fetched strictly from `medicine_usage` (`medicine_usage_method`).
    - **Dosage Timing (Schedule) Linked to Medicine Usage Master**: Added `parseScheduleFromUsage` parser for `medicine_usage` master records (`to_be_taken_at` / `toBeTakenAt`). When a Food Timing / Medicine Usage is selected, the Dosage Timing (Schedule) checkboxes (Morning, Afternoon, Night) automatically toggle according to the master record (and auto-calculates `totalQty`).
    - **Clean Initial State & Unwanted Defaults Removed**:
      - Autocomplete suggestions only appear when the user types starting letters (no 20 unwanted items listed by default when search input is empty).
      - Clicking "Add Medicine" resets the modal form cleanly: Morning, Afternoon, and Night start unchecked; Number of Days and Total Quantity start empty; Select dropdowns display clean placeholders ("Select Medicine Type", "Select UOM", "Select Food Timing / Usage").
      - Selecting a medicine from Item Master auto-fills Medicine Type, UOM, Strength, and Generic Name directly from the master record.
  - `app/[Hname]/masters/pharmacy-inventory-masters/item-master/page.tsx`:
    - Added explicit `strength` field (`Strength`, e.g. `500mg / 10ml`) to Item Master so strength is stored directly in `item_master_medicine` and fetched into prescriptions.
    - Removed `pattern: "[a-zA-Z\\s]*"` from `itemName` and `medicineCombination` so dosage numbers/units (e.g. `Paracetamol 500mg Tablet`) are not stripped when saving Item Master records.
- **Doctor Consultation Fee Management – Dynamic Pricing Module**:
  - Created `consultation_fee_master` schema (`lib/db/schema/consultation-fee.ts`) with FK to `consultant_doctor_master(id)`, `CHECK (consultation_fee > 0)`, `CHECK (inactive_from IS NULL OR inactive_from > active_from)`, and bumped `CURRENT_TENANT_SCHEMA_VERSION` to `2`.
  - Implemented `lib/services/consultation-fee.service.ts` with transactional overlap/consecutive-range validation, open-ended schedule superseding (`supersedeOpenEnded`), hospital-timezone automatic status derivation (`Active`, `Scheduled`, `Expired`, `Inactive`), and date-based resolution (`active_from <= consultation_date < inactive_from`).
  - Integrated automatic fee resolution across appointment booking (`/book-appointment/calendar` & `appointments.service.ts`), walk-in/scheduled check-in (`checkin.service.ts` & `/checkin`), doctor consultation (`/doctor-consultation`), patient appointments (`/patient-appointments`), and consultation billing (`billing.service.ts` & `consultation-billing-dashboard.tsx`, preserving immutable invoice snapshots and preventing duplicate consultation invoices).
  - Built `/[Hname]/masters/consultant-doctor-management/consultation-fee-management` UI (`components/consultation-fee-management-page.tsx`) with effective-date fee simulator, 12-column pricing table, filters, sorting, pagination, view modal, and deactivation confirmation.
- **Doctor Consultation Upcoming Queue Fix (Vitals Completed Visibility)**:
  - Fixed `app/[Hname]/doctor-consultation/page.tsx` `upcomingRows` filter (`hasConsultationRecord`) so returning patients with prior consultation entries (`Completed` / `Draft` / `Conslt`) are no longer falsely excluded from `Upcoming` by patient name/ID when `token_number` belongs to an earlier appointment.
  - Updated `lib/services/vitals.service.ts` (`getVitalsData` / `saveVitals`) to use a safe `LEFT JOIN LATERAL ... LIMIT 1` matching appointment IDs (`a.id::text` / `a.appointment_id_display`) rather than falling back to `a.patient_id`, and added `includePendingVitals=true` support so unconsulted `'Vitals'` / `'Checked In'` patients across recent dates remain visible in the consultation queue.
  - Version-scoped `tenantSchemaPromises` keys in `lib/db/schema/index.ts` so HMR reloads during `npm run dev` always apply schema version bumps, and rendered `errorMessage` visibly outside the Consultation Form tab.

---

## 2. Pre-Production Launch Checklist

Static checks (`npm run typecheck`, `npm run lint`, `npm run build`) pass with zero errors, **but live PostgreSQL was not running in this verification environment**. Before opening production traffic, verify every item below:

1. **Set `AUTH_SECRET` in Production**:
   - Generate a strong random secret (e.g., `openssl rand -hex 32`) and set `AUTH_SECRET` in all web instances.
   - Without `AUTH_SECRET`, production generates an ephemeral per-process secret on startup, invalidating user sessions across restarts or multiple workers.
2. **PostgreSQL Production Configuration**:
   - Set `SSL=true` when connecting over non-local networks.
   - Ensure the DB role has `CREATE DATABASE` privilege (required for `createTenantDbIfNotExists` when creating new hospital tenants) OR pre-provision tenant DBs via ops scripts.
   - Configure automated PostgreSQL backups covering both `DB_NAME` (main DB) and every tenant database.
3. **Rate Limiting & Abuse Protection**:
   - Add edge/reverse-proxy rate limiting (e.g., Nginx, Cloudflare, or Upstash) in front of unauthenticated public endpoints: `POST /api/[Hname]/patient-auth`, `POST /api/[Hname]/appointments`, and `loginAction`.
4. **Live Database Smoke Test**:
   - Run the app against a live PostgreSQL instance and verify end-to-end flows:
     1. `/create-account` -> provisions tenant DB + seeds admin -> `/{Hname}` staff login.
     2. Check-in (scheduled + walk-in) -> vitals -> doctor consultation (ICD-11 search, prescription) -> pharmacy dispensing -> billing invoice creation & payment.
     3. Bed infrastructure setup -> bed allocation -> care plan execution -> inpatient discharge billing.
     4. Public booking flow (`/{Hname}/book-appointment`) -> patient login -> `/{Hname}/patient-appointments` / `/{Hname}/manage-family`.

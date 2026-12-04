# API & Server Action Reference

All backend HTTP endpoints live under `app/api/`, delegate business logic to `lib/services/`, normalize errors through `handleApiError` (`lib/api/response.ts`), and have typed frontend wrappers under `lib/api/` (barrel export: `@/lib/api`).

## 1. Tenant Route Handlers (`app/api/[Hname]/*`)

| Endpoint | Methods | Auth Guard | Service Module | Frontend Client (`lib/api/*`) |
| --- | --- | --- | --- | --- |
| `/api/[Hname]/appointments` | `GET`, `POST`, `PATCH`, `PUT`, `DELETE` | `GET`/`POST`: public (for public booking page); `PATCH`: `requireStaffAuth`; `PUT`/`DELETE`: `requireStaffOrPatientAuth` | `lib/services/appointments.service.ts` | `lib/api/appointments.ts` (`fetchAppointments`, `createAppointment`, `updateAppointment`, `transferAppointment`, `cancelAppointment`) |
| `/api/[Hname]/billing` | `GET` (`history`, `check-followup` with optional `excludeId`/`excludeToken`, `check-discount`, `pending`, list with optional `billingType`/`status`/`fromDate`/`toDate`/`search`), `POST`, `PUT` (`Paid`, `Pending`, `Cancelled`) | `requireStaffModuleAccess` (`/billing`, `/pharmacy-dispensing`, `/bed-management/discharge`, plus `/records` on `GET`) | `lib/services/billing.service.ts` | `lib/api/billing.ts` (`fetchPendingBillings`, `fetchBillingHistory`, `fetchInvoices`, `checkFollowUp`, `checkVisitDiscount`, `createInvoice`, `updateInvoicePayment`) |
| `/api/[Hname]/care-plan` | `GET` (`init`, `check-inpatient`), `POST` (create meal plan or `save_template`), `PUT`, `PATCH` | `requireStaffModuleAccess` (`/bed-management/care-plan`, `/bed-management`) | `lib/services/meal-plan.service.ts` | `lib/api/care-plan.ts` (`fetchMealPlanInitApi`, `checkInpatientEligibilityApi`, `createMealPlanApi`, `updateMealPlanApi`, `saveMealScheduleTemplateApi`, `updateMealPlanStatusApi`) |
| `/api/[Hname]/check-in` | `POST` | `requireStaffModuleAccess` (`/checkin`, `/queue-management/out-patient`) | `lib/services/checkin.service.ts` | `lib/api/clinical.ts` (`performCheckIn`) |
| `/api/[Hname]/check-in/availability` | `GET` | `requireStaffModuleAccess` (`/checkin`, `/queue-management/out-patient`) | `lib/services/checkin.service.ts` (`getDepartmentDoctorAvailability`) | `lib/api/clinical.ts` (`fetchCheckInAvailability`) |
| `/api/[Hname]/check-in/dashboard` | `GET` | `requireStaffModuleAccess` (`/checkin`, `/queue-management/out-patient`) | `lib/services/reception-dashboard.service.ts` (`getReceptionDashboardData`) | `lib/api/reception.ts` (`fetchReceptionDashboard`) |
| `/api/[Hname]/check-in/doctor-status` | `POST` | `requireStaffModuleAccess` (`/checkin`, `/queue-management/out-patient`, `/settings`) | `lib/services/reception-dashboard.service.ts` (`updateDoctorOperationalStatus`) | `lib/api/reception.ts` (`updateDoctorOperationalStatusApi`) |
| `/api/[Hname]/check-in/daily-report` | `GET` | `requireStaffModuleAccess` (`/billing/consultation-billing`, `/bed-management/reports`, `/settings`) | `lib/services/reception-dashboard.service.ts` (`getDailyClosingReport`) | `lib/api/reception.ts` (`fetchDailyClosingReport`) |
| `/api/[Hname]/consultation-fees` | `GET` (`action=resolve`, `action=doctors`, list), `POST`, `PUT`, `PATCH` | `GET ?action=resolve`: `requireTenantEnabled`; list/`doctors`/`POST`/`PUT`/`PATCH`: `requireStaffModuleAccess` (`/masters/consultant-doctor-management/consultation-fee-management`, `/masters/consultant-doctor-management`) | `lib/services/consultation-fee.service.ts` | `lib/api/consultation-fees.ts` (`fetchConsultationFees`, `fetchConsultationFeeDoctors`, `resolveConsultationFeeApi`, `createConsultationFeeApi`, `updateConsultationFeeApi`, `toggleConsultationFeeStatusApi`) |
| `/api/[Hname]/currency` | `GET` | Public (`Cache-Control: public, max-age=300`) | `lib/currency.ts` | `lib/api/settings.ts` (`fetchHospitalCurrency`) |
| `/api/[Hname]/dashboard` | `GET` | `requireTenantAdminAuth` (`requireStaffAuth` + `isTenantAdmin`, 403 otherwise) | `lib/services/dashboard.service.ts` (`getAdminDashboardData`) | `lib/api/dashboard.ts` (`fetchAdminDashboard`) |
| `/api/[Hname]/timezone` | `GET` | Public (`Cache-Control: public, max-age=300`) | `lib/timezone.ts` | `lib/api/settings.ts` (`fetchHospitalTimezone`) |
| `/api/[Hname]/dispense` | `GET`, `POST` | `requireStaffModuleAccess` (`/pharmacy-dispensing`, plus `/billing/pharmacy-billing` & `/records` on `GET`) | `lib/services/dispense.service.ts` (consultation + walk-in modes, FEFO batch deduction, stock sync) | `lib/api/pharmacy.ts` (`lookupDispensePatient`, `createDispenseRecord`) |
| `/api/[Hname]/dispense/returns` | `GET`, `POST` | `requireStaffModuleAccess` (`/pharmacy-dispensing`, `/billing/pharmacy-billing`, plus `/records` on `GET`) | `lib/services/dispense.service.ts` (`listPharmacyReturns`, `createPharmacyReturn` with atomic batch restoration) | `lib/api/pharmacy.ts` (`fetchPharmacyReturns`, `createPharmacyReturnApi`) |
| `/api/[Hname]/inventory` | `GET` (`overview`, `fefo`, `ledger`), `POST` (`grn`, `adjust`) | `GET`: `requireStaffModuleAccess` (`/pharmacy-inventory`, `/pharmacy-dispensing`, `/pricing`, `/doctor-consultation`, `/billing/pharmacy-billing`); `POST`: `/pharmacy-inventory` | `lib/services/inventory.service.ts` | `lib/api/inventory.ts` (`fetchInventoryOverview`, `fetchInventoryFefo`, `fetchStockLedger`, `submitStockGRN`, `submitStockAdjustment`) |
| `/api/[Hname]/pricing` | `GET` (`catalog`, `active`), `POST`, `PATCH` (deactivate) | `GET`: `requireStaffModuleAccess` (`/pricing`, `/pharmacy-dispensing`, `/doctor-consultation`, `/billing/pharmacy-billing`, `/pharmacy-inventory`); `POST`/`PATCH`: `/pricing` | `lib/services/pricing.service.ts` + `lib/pricing-math.ts` | `lib/api/pricing.ts` (`fetchPricingCatalog`, `fetchActivePricing`, `savePricingRulesApi`, `deactivatePricingRuleApi`) |
| `/api/[Hname]/doctor-profile` | `GET`, `POST` | `GET`: `requireTenantEnabled`; `POST`: `requireStaffModuleAccess` (`/doctor-consultation`, `/doctor-schedule`, `/masters/consultant-doctor-management`) | `lib/services/doctor-profile.service.ts` | `lib/api/clinical.ts` (`fetchDoctorProfile`, `saveDoctorProfile`) |
| `/api/[Hname]/events` | `GET` (`?since=<seq>`) | `requireStaffAuth` | `lib/realtime/event-bus.ts` (in-memory ring buffer & pub/sub, zero DB polling) | `lib/realtime/client.ts` & `lib/hooks/use-live-refresh.ts` |
| `/api/[Hname]/forms` | `GET` (`?tables=t1,t2,...&limit=500`) | All public readonly -> `requireTenantEnabled`; otherwise `requireStaffAuth` | `lib/services/forms.service.ts` (`listFormRowsBatch`) | `lib/api/forms.ts` (`fetchFormRowsBatch`) — 1-query multi-table read |
| `/api/[Hname]/forms/[table]` | `GET`, `POST`, `PUT`, `DELETE` | `GET`: allowlisted `PUBLIC_READONLY_MASTER_TABLES` enforce `requireTenantEnabled`; `patient_registration` uses `requireStaffOrPatientAuth`; all other tables & mutations use `requireStaffAuth` | `lib/services/forms.service.ts` | `lib/api/forms.ts` (`fetchFormRows`, `createFormRow`, `updateFormRow`, `deleteFormRow`) |
| `/api/[Hname]/infrastructure` | `GET`, `POST` | `requireStaffModuleAccess` (`/bed-management`, `/housekeeping`, `/queue-management/in-patient`) | `lib/services/infrastructure.service.ts` (`queries`, `builder`, `operations`, `shared`) | `lib/api/infrastructure.ts` (`fetchInfrastructure`, `postInfrastructureAction`) |
| `/api/[Hname]/init` | `GET`, `POST` | SuperAdmin OR Tenant Admin (`401`/`403` otherwise) | `lib/db/schema/index.ts` (`getTenantSchemaStatus`, `ensureTenantSchema`, `ensureMainSchema` with `{ force: true }`) | Admin/CLI trigger for explicit schema status & forced initialization |
| `/api/[Hname]/manage-users` | `GET`, `POST`, `PUT`, `DELETE` | `requireTenantAdminAuth` (`requireStaffAuth` + `isTenantAdmin`, 403 otherwise) | `lib/services/users.service.ts` (`updateUserById` atomic updates) | `lib/api/users.ts` (`fetchUsersApi`, `createUserApi`, `updateUserApi`, `deleteUserApi`) |
| `/api/[Hname]/my-permissions` | `GET` | `requireStaffAuth` (also refreshes `perms_*` & `tgates_*` cookies) | `lib/services/rbac.service.ts` + `lib/services/super-admin.service.ts` | `lib/api/rbac.ts` (`fetchMyPermissions`) |
| `/api/[Hname]/roles` | `GET`, `POST`, `PUT`, `DELETE` | `requireTenantAdminAuth` | `lib/services/rbac.service.ts` | `lib/api/rbac.ts` (`fetchRolesApi`, `createRoleApi`, `updateRoleApi`, `deleteRoleApi`) |
| `/api/[Hname]/roles/[roleId]/permissions` | `GET`, `PUT` | `requireTenantAdminAuth` | `lib/services/rbac.service.ts` | `lib/api/rbac.ts` (`fetchRolePermissionsApi`, `saveRolePermissionsApi`) |
| `/api/[Hname]/user-overrides` | `GET`, `PUT` | `requireTenantAdminAuth` (returns/accepts `allowKeys` & `denyKeys`) | `lib/services/rbac.service.ts` | `lib/api/rbac.ts` (`fetchUserOverrideEffectsApi`, `saveUserOverrideEffectsApi`, `fetchUserOverridesApi`, `saveUserOverridesApi`) |
| `/api/[Hname]/patient-auth` | `POST` (`signin` / `signup` / `add_family_member`), `GET`, `PUT`, `DELETE` | `POST` (`signin`/`signup`): `requireTenantEnabled` + rate-limited; `add_family_member`/`GET`/`PUT`/`DELETE`: `requireStaffOrPatientAuth` | `lib/services/patients.service.ts` | `lib/api/patients.ts` (`patientSignIn`, `patientSignUp`, `addFamilyMemberApi`, `fetchFamilyMembers`, `updatePatient`, `deletePatient`) |
| `/api/[Hname]/patient-records` | `GET` | `requireStaffModuleAccess` (`/records`, `/doctor-consultation`, `/doctor-schedule`, `/patient-history`) | `lib/services/patients.service.ts` | `lib/api/patients.ts` (`fetchPatientRecords`) |
| `/api/[Hname]/patient-search` | `GET` | `requireStaffModuleAccess` (clinical, registration, billing, pharmacy, bed, records modules) | `lib/services/patients.service.ts` | `lib/api/patients.ts` (`searchPatients`) |
| `/api/[Hname]/global-search` | `GET` | `requireStaffAuth` + per-module RBAC & SuperAdmin feature-gate checks | `lib/services/global-search.service.ts` | `lib/api/global-search.ts` (`fetchGlobalSearch`) |
| `/api/[Hname]/resources/staff` | `GET` (`?id=`, `?sync=true`), `POST`, `PUT` | `requireStaffModuleAccess` + granular RBAC (`/resource-management/actions/staff-*`) | `lib/services/resource/masters.service.ts` (`listStaffMasterData`, `getStaffResourceById`, `getStaffDeactivationImpact`, `upsertStaffResource`, `upsertStaffCategory`) | `lib/api/resources.ts` (`fetchStaffMasterApi`, `fetchStaffByIdApi`, `saveStaffResourceApi`, `saveStaffCategoryApi`) |
| `/api/[Hname]/resources/shifts` | `GET` (`?id=`), `POST`, `PUT` | `requireStaffModuleAccess` + granular RBAC (`/resource-management/actions/shift-*`) | `lib/services/resource/masters.service.ts` (`listShifts`, `getShiftById`, `getShiftImpactSummary`, `upsertShift`, `initializeStandardShifts`) | `lib/api/resources.ts` (`fetchShiftsApi`, `fetchShiftByIdApi`, `saveShiftApi`, `initializeDefaultShiftsApi`) |
| `/api/[Hname]/resources/requirements` | `GET`, `POST`, `DELETE` | `requireStaffModuleAccess` (`/resource-management/actions/staffing-requirements` on write) | `lib/services/resource/masters.service.ts` (`listStaffingRequirements`, `upsertStaffingRequirement`, `copyStaffingRequirements`, `deleteStaffingRequirement`) | `lib/api/resources.ts` (`fetchStaffingRequirementsApi`, `saveStaffingRequirementApi`, `copyStaffingRequirementsApi`, `deleteStaffingRequirementApi`) |
| `/api/[Hname]/resources/dashboard` | `GET` | `requireStaffModuleAccess` (`/resource-management/dashboard`, `/bed-management/care-plan`, `/bed-management/allocation`, `/checkin`) | `lib/services/resource/dashboard-reports.service.ts` (`getResourceDashboardData`) | `lib/api/resources.ts` (`fetchResourceDashboardApi`) |
| `/api/[Hname]/resources/roster` | `GET`, `POST`, `DELETE` | `requireStaffModuleAccess` (granular `/resource-management/actions/*` for `upsert`, `bulk`, `copy_week`, `publish`, `policy`, `remove`) | `lib/services/resource/roster.service.ts` | `lib/api/resources.ts` (`fetchDutyRosterApi`, `saveDutyAssignmentApi`, `removeDutyAssignmentApi`, `bulkAssignDutiesApi`, `copyPreviousWeekRosterApi`, `validateAndPublishRosterApi`, `savePolicySettingsApi`) |
| `/api/[Hname]/resources/leave` | `GET`, `POST`, `DELETE` | `requireStaffModuleAccess` (granular `record-leave`, `manage-leave`, `assign-replacement`) | `lib/services/resource/leave.service.ts` | `lib/api/resources.ts` (`fetchLeaveDataApi`, `createLeaveEntryApi`, `cancelLeaveEntryApi`, `fetchEligibleReplacementsApi`, `assignReplacementStaffApi`, `saveLeaveTypeApi`) |
| `/api/[Hname]/resources/reports` | `GET` | `requireStaffModuleAccess` (`/resource-management/reports`) | `lib/services/resource/dashboard-reports.service.ts` (`getResourceReportData`) | `lib/api/resources.ts` (`fetchResourceReportApi`) |
| `/api/[Hname]/vitals` | `GET`, `POST` | `requireStaffModuleAccess` (`/patient-vitals`, `/doctor-consultation`, `/bed-management/care-plan`, plus `/records` on `GET`) | `lib/services/vitals.service.ts` | `lib/api/clinical.ts` (`fetchVitals`, `saveVitals`) |

### SuperAdmin Endpoints (`app/api/super-admin/*`)
| Endpoint | Methods | Auth Guard | Service Module | Frontend Client (`lib/api/*`) |
| --- | --- | --- | --- | --- |
| `/api/super-admin/auth` | `GET`, `POST`, `DELETE` | `POST`: rate-limited credential check (advisory-locked first SuperAdmin bootstrap with 8+ char password, sets `super_admin_session` cookie); `DELETE`: clears cookie; `GET`: session & `firstTime` status | `lib/services/super-admin.service.ts` | `lib/api/super-admin.ts` (`superAdminLoginApi`, `fetchSuperAdminAuthStatusApi`, `superAdminLogoutApi`) |
| `/api/super-admin/tenants` | `GET`, `POST` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` | `lib/api/super-admin.ts` (`fetchSuperAdminTenantsApi`, `createSuperAdminTenantApi`) |
| `/api/super-admin/tenants/[siteName]` | `PATCH`, `DELETE` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` (`updateTenantDetails`, `deleteTenant`) | `lib/api/super-admin.ts` (`updateTenantDetailsApi`, `deleteTenantApi`) |
| `/api/super-admin/tenants/[siteName]/reset-admin-password` | `POST` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` (`resetTenantAdminPassword`) | `lib/api/super-admin.ts` (`resetTenantAdminPasswordApi`) |
| `/api/super-admin/tenants/[siteName]/features` | `GET`, `PUT` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` | `lib/api/super-admin.ts` (`fetchTenantFeaturesApi`, `saveTenantFeaturesApi`) |
| `/api/super-admin/tenants/[siteName]/settings` | `GET`, `PUT` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` | `lib/api/super-admin.ts` (`saveTenantSettingsApi`) |
| `/api/super-admin/page-groups` | `GET`, `POST`, `PUT`, `DELETE` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` | `lib/api/super-admin.ts` (`fetchPageGroupsApi`, `createPageGroupApi`, `updatePageGroupApi`, `deletePageGroupApi`) |
| `/api/super-admin/admins` | `GET`, `POST`, `PUT`, `DELETE` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` (`listSuperAdmins`, `createSuperAdmin`, `changeSuperAdminPassword`, `deleteSuperAdmin`) | `lib/api/super-admin.ts` (`fetchSuperAdminsApi`, `createSuperAdminApi`, `changeSuperAdminPasswordApi`, `deleteSuperAdminApi`) |
| `/api/super-admin/audit-logs` | `GET` | `requireSuperAdminAuth` | `lib/services/super-admin.service.ts` (`listAuditLogs`) | `lib/api/super-admin.ts` (`fetchAuditLogsApi`) |

### `PUBLIC_READONLY_MASTER_TABLES` (`lib/services/forms.service.ts`)
Unauthenticated `GET /api/[Hname]/forms/[table]` is only allowed for:
- `department_master`
- `consultant_doctor_master`
- `consultant_doctor_schedule`
- `relationship`
- `service_master`
- `holiday_master`
- `holiday_type`

All other table names return `401 Unauthorized` unless authenticated.

---

## 2. Global Endpoints (`app/api/geo`, `app/api/icd-*`)

| Endpoint | Methods | Purpose | Service Module | Frontend Client (`lib/api/*`) |
| --- | --- | --- | --- | --- |
| `/api/geo` | `GET` | Server-only `country-state-city` lookup (`?country=XX`, `?country=XX&state=YY`, `Cache-Control: public, max-age=86400, immutable`) | Inline cached lookup in route | `lib/api/geo.ts` (`fetchGeoCountries`, `fetchGeoStates`, `fetchGeoCities`) + `lib/hooks/use-geo-locations.ts` |
| `/api/icd-token` | `GET` | Fetches and caches OAuth2 bearer token from WHO ICD-11 API (10s timeout, single-flight cache) | `lib/services/icd.service.ts` (`getIcdAccessToken`) | Server-side only |
| `/api/icd-proxy/[...path]` | `GET` | Proxies authenticated ICD-11 search & `codeinfo` requests server-side (10s timeout) | `lib/services/icd.service.ts` (`proxyIcdRequest`) | `lib/api/icd.ts` (`searchIcd11`, `lookupIcdCode`, `fetchIcdEntity`) |

---

## 3. Next.js Server Actions (`app/actions/*`)

| File | Exported Actions | Auth / Purpose |
| --- | --- | --- |
| `app/actions/auth.ts` | `loginAction(formData)`, `logoutAction(hname)`, `refreshPermissionsAction(hname)` | Authenticates staff credentials via `authenticateStaffUser`, sets signed `auth_<hname>`, `perms_<hname>`, and `tgates_<hname>` cookies, redirects to the first accessible landing page; `refreshPermissionsAction` re-syncs permission & gate cookies for the authenticated session |
| `app/actions/tenant.ts` | `createAccountAction(formData)` | Creates hospital record in Main DB, provisions tenant DB + schemas + default Admin user via `createHospitalTenant`, redirects to `/{siteName}` |
| `app/actions/user.ts` | `getCurrentUser(hname)`, `getCurrentUserRole(hname)` | Verifies `auth_<hname>` token via `getStaffSession` and queries tenant `users.role` with transient DB retry |
| `app/actions/user-settings.ts` | `changePasswordAction(hname, formData)` | Verifies `getStaffSession` and updates current user password via `changeOwnPassword` |
| `app/actions/manage-users.ts` | `checkIsAdmin`, `fetchUsers`, `addUser`, `removeUser`, `changeUserPassword`, `updateUserRole` | Admin-only wrappers verifying `getStaffSession` + `isTenantAdmin` before calling `lib/services/users.service.ts` |

---

## 4. Runtime Validation, Pagination & Client Deduplication

- **Zod Request Validation (`lib/validation/schemas.ts`, `lib/validation/parse.ts`)**: All mutating API handlers (`POST`, `PUT`, `PATCH`, `DELETE`) under `app/api/[Hname]/*` parse payloads through `parseBody(schema, raw)`, throwing `ValidationError` (`400`) on malformed inputs.
- **Server Pagination Bounds (`parsePagination`)**: List endpoints (`forms/[table]`, `billing`, `appointments`) accept bounded `limit`/`offset`/`page`/`pageSize` parameters (`defaultLimit: 100` or `200`, capped at `maxLimit: 500`), and `/billing` accepts `fromDate`/`toDate` (`YYYY-MM-DD`) filters.
- **Frontend API Client (`lib/api/client.ts`)**: `apiRequest()` deduplicates concurrent identical `GET` requests (automatically clearing in-flight entries when settled) and supports `NEXT_PUBLIC_API_BASE_URL`.

## 5. Standardized Error Classes (`lib/api/response.ts`)

Services throw typed errors caught by `handleApiError(error, logContext, fallbackMessage, defaultStatus?)`:
- `ValidationError` -> HTTP `400`
- `UnauthorizedError` -> HTTP `401`
- `ForbiddenError` -> HTTP `403`
- `NotFoundError` -> HTTP `404`
- `ConflictError` -> HTTP `409`
- PostgreSQL unique violations (`code === "23505"`) -> sanitized message rather than leaking raw SQL details.

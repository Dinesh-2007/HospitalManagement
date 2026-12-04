# Routes, Pages & Frontend Modules

## 1. Root App Routes (`app/`)

| Route | File | Purpose |
| --- | --- | --- |
| `/` | `app/page.tsx` | Platform landing page |
| `/create-account` | `app/create-account/page.tsx` | Provision new hospital tenant (`components/create-account-form.tsx` + `createAccountAction`) |
| `/SuperAdmin` | `app/SuperAdmin/page.tsx` | Redirects to `/SuperAdmin/tenants` (`app/SuperAdmin/layout.tsx`) |
| `/SuperAdmin/login` | `app/SuperAdmin/login/page.tsx` | SuperAdmin sign-in (checks session/first-time status via `GET /api/super-admin/auth`, auto-provisions initial account when `super_admins` is empty) |
| `/SuperAdmin/tenants` | `app/SuperAdmin/tenants/page.tsx` | Tenant SaaS directory, create/edit/delete tenant modals, enable/disable toggle, admin password reset, max user limits & feature gate checklist (`components/super-admin/SuperAdminShell.tsx`) |
| `/SuperAdmin/page-groups` | `app/SuperAdmin/page-groups/page.tsx` | Create/edit reusable page-permission bundles for fast tenant assignment |
| `/SuperAdmin/admins` | `app/SuperAdmin/admins/page.tsx` | Super Admin account management (create/delete admins, rotate own password) |
| `/SuperAdmin/audit-logs` | `app/SuperAdmin/audit-logs/page.tsx` | Filterable, paginated Super Admin audit trail |
| `/{Hname}` | `app/[Hname]/page.tsx` | Tenant staff login page (shows `session_expired` / `suspended` notices) |

Global shell wrapper: `app/layout.tsx` provides `ThemeProvider` -> `SidebarProvider` -> `DashboardShell` (`components/dashboard-shell.tsx`).

---

## 2. Tenant Page Routes (`app/[Hname]/`)

### Clinical & Operations (Staff Cookie Required via `proxy.ts`)
| Route | File(s) | Purpose |
| --- | --- | --- |
| `/dashboard` | `app/[Hname]/dashboard/page.tsx`, `components/admin-dashboard-page.tsx` | Admin-only live daily operations dashboard (appointments, walk-ins, available doctors + shift ranges, OP, IP, exits, pharmacy, revenue) with click-to-drill-down detail tables |
| `/checkin` | `app/[Hname]/checkin/` (`page.tsx`, `_components/overview-tab.tsx`, `_components/department-availability-tab.tsx`, `_components/doctor-live-status-tab.tsx`, `_components/patient-queue-tab.tsx`, `_components/daily-closing-report-tab.tsx`, `_components/shared-badges.tsx`) | 5-tab Reception Operations & Daily Closing Dashboard (overview KPIs, department availability cards, live doctor status & manual overrides, patient check-in/queue drawer, walk-in department/doctor dashboard, and doctor-wise daily closing PDF/Excel/Print reports) |
| `/patient-registration` | `app/[Hname]/patient-registration/page.tsx` | Staff registration of patients and family links |
| `/patient-vitals` | `app/[Hname]/patient-vitals/page.tsx` | Record & update patient vitals (BP, temperature, SpO2, BMI, sugar) |
| `/doctor-consultation` | `app/[Hname]/doctor-consultation/` (`page.tsx`, `types.ts`, `prescription-table.tsx`, `_components/multi-select-dropdown.tsx`, `_components/screening-imaging-table.tsx`, `_components/doctor-treatment-note-group.tsx`, `_components/care-plan-table.tsx`) | Doctor consultation queue (Upcoming/Draft/Completed), ICD-11 diagnosis search, imaging, care plan & prescription entry |
| `/doctor-schedule` | `app/[Hname]/doctor-schedule/page.tsx`, `utils.ts` | Doctor appointment calendar, transfer doctor, cancel/reschedule & records |
| `/pharmacy-inventory` | `app/[Hname]/pharmacy-inventory/page.tsx`, `components/pharmacy-inventory-page.tsx` | Warehouse stock overview, GRN batch receiving, expiry tracking, batch adjustments & movement ledger |
| `/pharmacy-dispensing` | `app/[Hname]/pharmacy-dispensing/page.tsx`, `utils.ts`, `_components/medicine-picker-modal.tsx` | Consultation & walk-in dispensing with FEFO batch selection, generic brand substitution, active pricing & returns |
| `/records` | `app/[Hname]/records/page.tsx` | Consolidated patient & visit history browser (vitals, consultations, pharmacy, billing) |
| `/housekeeping` | `app/[Hname]/housekeeping/page.tsx` | Room & bed housekeeping cleaning status management |
| `/manage-users` | `app/[Hname]/manage-users/page.tsx` | Legacy direct route rendering `components/manage-users-panel.tsx` (also merged into `/settings` Users tab) |
| `/settings` | `app/[Hname]/settings/page.tsx` | Admin Settings hub with Users (`components/manage-users-panel.tsx`), Roles, and Role Permissions tabs |
| `/access-denied` | `app/[Hname]/access-denied/page.tsx` | Shown when user lacks RBAC access to a route |
| `/feature-unavailable` | `app/[Hname]/feature-unavailable/page.tsx` | Shown when a module is restricted by SuperAdmin tenant feature gates |
| `/pricing` | `app/[Hname]/pricing/page.tsx` | Versioned per-Sale-UOM medicine pricing (`cost_plus` & `mrp_inclusive`, `components/pricing-management-page.tsx`) |
| `/discount-schema` | `app/[Hname]/discount-schema/page.tsx` | Discount schema rules (`components/discount-schema-page.tsx`) |
| `/patient-history` | `app/[Hname]/patient-history/page.tsx` | Legacy/patient history route |

### Queue Management (`app/[Hname]/queue-management/`)
- `/queue-management/out-patient` (`out-patient/page.tsx`) — Live outpatient token queue & status progression.
- `/queue-management/in-patient` (`in-patient/page.tsx`) — Inpatient admission queue.

### Billing (`app/[Hname]/billing/`)
- `/billing/consultation-billing` -> renders `components/consultation-billing-dashboard.tsx`
- `/billing/pharmacy-billing` -> renders `components/pharmacy-billing-dashboard.tsx`
- `/billing/discharge-billing` -> renders `components/discharge-billing-dashboard.tsx`

### Bed Management (`app/[Hname]/bed-management/`)
- `layout.tsx` — shared layout for bed management section
- `/bed-management/infrastructure` (`infrastructure/page.tsx`, `types.ts`, `_components/hierarchy-tab.tsx`, `infrastructure/delete-building/`) — Multi-step building/floor/department/ward/room/bed wizard & hierarchy editor
- `/bed-management/allocation` (`allocation/page.tsx`) — Step-by-step bed allocation, inpatient queue assignment & bed transfers
- `/bed-management/care-plan` (`care-plan/page.tsx`, `components/inpatient-meal-care-plan.tsx`) — Added under **Bed & Facility Management** sidebar menu; verifies In-Patient eligibility via Mobile Number or Patient ID, manages Inpatient Meal Plans (Diet Types, Dates, Dynamic Food Allergies, Doctor prescription, hospital-configurable Daily Food Schedule), and includes the Daily Nursing Care & Vitals Board tab.
- `/bed-management/discharge` (`discharge/page.tsx`) — Bed discharge workflow & automated bed-billing invoice generation
- `/bed-management/reports` (`reports/page.tsx`) — Bed occupancy, transfer audit & revenue reports

### Resource Management (`app/[Hname]/resource-management/`)
- `/resource-management/dashboard` (`dashboard/page.tsx`) — Database-driven manpower availability KPIs, expandable department breakdown, shift coverage health badges, and actionable operational alerts
- `/resource-management/duty-roster` (`duty-roster/page.tsx`, `_components/roster-modals.tsx`, `_components/staffing-requirements-panel.tsx`) — Weekly & dynamic Leap-Year-aware Monthly timetable grids, single-cell & bulk assignment with conflict validation, copy previous week, shift-wise department view, effective-dated staffing requirements, policy guardrails, and Draft → Validated → Published workflow
- `/resource-management/leave-management` (`leave-management/page.tsx`) — Manual staff leave recording (full/partial day), configurable leave types, duty conflict detection without silent deletion, and conflict-free replacement allocation
- `/resource-management/reports` (`reports/page.tsx`, `lib/resource-export.ts`) — 7 operational reports (Daily Duty, Weekly Roster, Monthly Roster, Dept Coverage, Staff Availability, Leave, Scheduled Duty Hours) with native PDF (`jspdf`), `.xlsx` (`exceljs`), and Print exports

### Dynamic Masters (`app/[Hname]/masters/`)
Most master screens are driven by `lib/navigation.ts` (`mastersData`) and rendered via `components/masters-form-page.tsx` (ascending default order, instant post-save refresh, and Filter/Sort controls), while `consultant-doctor-schedule` uses a custom schedule CRUD page:
- `app/[Hname]/masters/page.tsx` & `[subgroup]/page.tsx` — Category/subgroup index cards.
- **Accounts & Finance**: `account-type`, `bank-master`, `credit-card-type-master`, `currency`, `ledger-master`, `ledger-type`, `pay-mode`, `payment-terms`, `reason`, `sub-ledger-master`, `tax-master`, `service` (under `/masters/pharmacy-inventory-masters/service`).
- **Administrative & General**: `holiday-master`, `holiday-type`, `medical-certificate`, `reason`, `relationship`, `staff-master` (`components/staff-master-page.tsx`, dedicated full-page `staff-master/new` & `staff-master/[id]` via `components/staff-master-form-page.tsx`), `shift-master` (`components/shift-master-page.tsx`, dedicated full-page `shift-master/new` & `shift-master/[id]` via `components/shift-master-form-page.tsx`).
- **Clinical**: `allergy`, `disease`, `medicine-usage`, `patient-details`, `patient-type`, `symptoms`.
- **Consultant & Doctor Management**: `consultant-doctor`, `consultant-doctor-schedule` (custom schedule CRUD page with date-range day auto-detection, time window/slot calculation, and live schedule summary backed by `@/lib/api` form helpers for `consultant_doctor_schedule` and `consultant_doctor_master`), `department-master`.
- **Lab & Hospital Facility**: `assets` (under `/masters/pharmacy-inventory-masters/assets`), `bed`, `bed-type`, `building-master`, `equipment-master`, `floor-master`, `lab`, `medicine-usage`, `operation-theater`, `room-master`, `room-purpose`, `room-type`, `ward`.
- **Pharmacy & Inventory**: `generic-master`, `hospital-master`, `item-category`, `item-master` (SKU catalog with `genericName`, `strength`, `dosageForm`, `hsnCode`, `taxPercent`, `conversionFactor`), `item-uom`, `manufacturer`, `medical-certificate`, `medicine-usage`, `vendor-master`, `warehouse-master`.
- **Active/Inactive Lifecycle Fields**: Only `ledger-master`, `sub-ledger-master`, `consultant-doctor`, and `consultant-doctor-schedule` retain `activeFrom`, `inactiveFrom`, and `inactiveReason` form fields; all other masters omit them from the UI (existing DB columns remain intact for backward compatibility).

### Patient Self-Service Portal
- **Public (`PUBLIC_TENANT_ROUTES`)**: `/book-appointment`, `/book-appointment/calendar`, `/patient-login`, `/patient-dashboard`, `/patient-book-appointment`.
- **Authenticated (`PATIENT_PORTAL_ROUTES`, requires patient or staff cookie)**: `/patient-appointments`, `/patient-profile`, `/manage-family`.

---

## 3. Shared UI Components (`components/`) & Utilities (`lib/`)

### Shared Components & Contexts
- `components/context/`: `HospitalCurrencyContext.tsx`, `HospitalTimezoneContext.tsx`, `RBACContext.tsx`, `SidebarContext.tsx`, `ThemeContext.tsx`.
- `components/super-admin/`: `SuperAdminShell.tsx`.
- `components/header/`: `header.tsx`, `header-user-dropdown.tsx` (user menu, password change modal, sign out), `components/global-search.tsx` (`GlobalSearch` Ctrl+K / Cmd+K command palette).
- `components/sidebar.tsx` + `components/left-sidebar.css`: RBAC-filtered navigation sidebar built from `lib/navigation.ts`.
- `components/page-layout.tsx`, `components/backdrop.tsx`, `components/dropdown.tsx`, `components/dropdown-item.tsx`, `components/date-picker.tsx`, `components/patient-profile-layout.tsx`.
- `components/super-admin/`: `SuperAdminShell.tsx` (fluid `w-full lg:flex` SuperAdmin layout shell).
- `components/dashboard-shell.tsx`: Fluid `w-full lg:flex` tenant dashboard shell with `w-full min-w-0` content container.
- `components/header/`: `header.tsx`, `header-user-dropdown.tsx` (user menu, password change modal, sign out), `components/global-search.tsx` (`GlobalSearch` portal-rendered `Ctrl+K` / `Cmd+K` command palette with fuzzy/alias matching, recent pages, quick actions, and debounced `/api/[Hname]/global-search` record lookup).
- `components/sidebar.tsx` + `components/left-sidebar.css`: RBAC-filtered navigation sidebar built from `lib/navigation.ts`, separating expanded state from active route state (`hasActiveDescendant`) and auto-expanding active ancestors.
- `components/page-layout.tsx` (fluid `w-full min-w-0` card container with `←` back-to-masters header link), `components/backdrop.tsx`, `components/dropdown.tsx`, `components/dropdown-item.tsx`, `components/date-picker.tsx`, `components/patient-profile-layout.tsx`.
- `components/ui/`: `asset-multi-select.tsx`, `button.tsx`, `formatted-date-time.tsx`, `input-field.tsx`, `label.tsx`, `live-hospital-clock.tsx` (isolated 1s interval clock), `multi-select.tsx`, `page-breadcrumb.tsx`, `phone-input.tsx`.
- `components/icons/`: React SVG icon components exported via `components/icons/index.tsx` (includes `SettingsIcon`).
- `components/profile/page.tsx`: Doctor personal & professional profile editor.

### Core Utilities (`lib/`)
- `lib/navigation.ts`: Sidebar & masters route definitions.
- `lib/page-registry.ts`: Canonical RBAC/SuperAdmin page key registry (`PAGE_REGISTRY`, `VALID_ASSIGNABLE_PAGE_KEYS`, `sanitizeAssignablePageKeys`, `PAGE_GROUPS`, `getAssignablePages`, `findPageByPath`).
- `lib/master-form-table.ts`: `ensureSafeIdentifier`, `quoteIdentifier`, `tableNameFromCardTitle`, `columnNameFromFieldId`.
- `lib/infrastructure.ts`: `TABLE_NAMES`, status helpers, room/bed ID generators.
- `lib/hospital-config.ts`, `lib/currency.ts` & `lib/timezone.ts`: Single-flight cached server-side hospital settings lookup from Main DB (`hospitals`), hydrated at `app/[Hname]/layout.tsx`.
- `lib/hooks/use-geo-locations.ts` (`useGeoLocations`, `useGeoLocationsByName`) & `lib/api/geo.ts`: Lazy cached client hooks backed by `/api/geo` instead of client-bundled `country-state-city`.
- `lib/realtime/event-bus.ts`, `lib/realtime/client.ts` & `lib/hooks/use-live-refresh.ts`: Staff-only in-memory tenant SSE event bus, shared `EventSource` manager with hidden-tab pause + delta reconnect, and debounced silent `useLiveRefresh` hook.
- `lib/phone.ts`: `splitPhoneNumber` and phone normalization helpers.
- `lib/salutation.ts`: `withSalutation` helper for display names.
- `lib/date-format.ts`: Client-safe centralized date/time formatting (`formatDateOnly`, `formatDateTime`, `splitDateTimeParts`, `formatTimeOnly`) using each hospital's configured IANA timezone.
- `lib/date-validation.ts`: DOB & date string validators.

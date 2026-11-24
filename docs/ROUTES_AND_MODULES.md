# Routes, Pages & Frontend Modules

## 1. Root App Routes (`app/`)

| Route | File | Purpose |
| --- | --- | --- |
| `/` | `app/page.tsx` | Platform landing page |
| `/create-account` | `app/create-account/page.tsx` | Provision new hospital tenant (`components/create-account-form.tsx` + `createAccountAction`) |
| `/{Hname}` | `app/[Hname]/page.tsx` | Tenant staff login page |

Global shell wrapper: `app/layout.tsx` provides `ThemeProvider` -> `SidebarProvider` -> `DashboardShell` (`components/dashboard-shell.tsx`).

---

## 2. Tenant Page Routes (`app/[Hname]/`)

### Clinical & Operations (Staff Cookie Required via `proxy.ts`)
| Route | File(s) | Purpose |
| --- | --- | --- |
| `/checkin` | `app/[Hname]/checkin/page.tsx` | Patient check-in (scheduled appointments + walk-in registration, attendant capture, QR tokens) |
| `/patient-registration` | `app/[Hname]/patient-registration/page.tsx` | Staff registration of patients and family links |
| `/patient-vitals` | `app/[Hname]/patient-vitals/page.tsx` | Record & update patient vitals (BP, temperature, SpO2, BMI, sugar) |
| `/doctor-consultation` | `app/[Hname]/doctor-consultation/` (`page.tsx`, `types.ts`, `prescription-table.tsx`, `_components/multi-select-dropdown.tsx`, `_components/screening-imaging-table.tsx`, `_components/doctor-treatment-note-group.tsx`, `_components/care-plan-table.tsx`) | Doctor consultation queue (Upcoming/Draft/Completed), ICD-11 diagnosis search, imaging, care plan & prescription entry |
| `/doctor-schedule` | `app/[Hname]/doctor-schedule/page.tsx`, `utils.ts` | Doctor appointment calendar, transfer doctor, cancel/reschedule & records |
| `/pharmacy-dispensing` | `app/[Hname]/pharmacy-dispensing/page.tsx`, `utils.ts`, `_components/medicine-picker-modal.tsx` | Pharmacy dispensing from prescriptions + standalone walk-in pharmacy billing |
| `/records` | `app/[Hname]/records/page.tsx` | Consolidated patient & visit history browser (vitals, consultations, pharmacy, billing) |
| `/housekeeping` | `app/[Hname]/housekeeping/page.tsx` | Room & bed housekeeping cleaning status management |
| `/manage-users` | `app/[Hname]/manage-users/page.tsx` | Admin staff user management & role assignment |
| `/pricing` | `app/[Hname]/pricing/page.tsx` | Hospital pricing & item/service rate management (`components/pricing-management-page.tsx`) |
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
- `/bed-management/care-plan` (`care-plan/page.tsx`) — Execute inpatient care plan schedules & capture vitals
- `/bed-management/discharge` (`discharge/page.tsx`) — Bed discharge workflow & automated bed-billing invoice generation
- `/bed-management/reports` (`reports/page.tsx`) — Bed occupancy, transfer audit & revenue reports

### Dynamic Masters (`app/[Hname]/masters/`)
Most master screens are driven by `lib/navigation.ts` (`mastersData`) and rendered via `components/masters-form-page.tsx`, while `consultant-doctor-schedule` uses a custom schedule CRUD page:
- `app/[Hname]/masters/page.tsx` & `[subgroup]/page.tsx` — Category/subgroup index cards.
- **Accounts & Finance**: `account-type`, `bank-master`, `credit-card-type-master`, `currency`, `ledger-master`, `ledger-type`, `pay-mode`, `payment-terms`, `reason`, `sub-ledger-master`.
- **Administrative & General**: `holiday-master`, `holiday-type`, `medical-certificate`, `reason`, `relationship`.
- **Clinical**: `allergy`, `disease`, `medicine-usage`, `patient-details`, `patient-type`, `symptoms`.
- **Consultant & Doctor Management**: `consultant-doctor`, `consultant-doctor-schedule` (custom schedule CRUD page with date-range day auto-detection, time window/slot calculation, and live schedule summary backed by `@/lib/api` form helpers for `consultant_doctor_schedule` and `consultant_doctor_master`), `department-master`.
- **Lab & Hospital Facility**: `bed`, `bed-type`, `building-master`, `equipment-master`, `floor-master`, `lab`, `medicine-usage`, `operation-theater`, `room-master`, `room-purpose`, `room-type`, `ward`.
- **Pharmacy & Inventory**: `assets`, `hospital-master`, `item-category`, `item-master`, `item-uom`, `manufacturer`, `medical-certificate`, `medicine-usage`, `service`, `warehouse-master`.

### Patient Self-Service Portal
- **Public (`PUBLIC_TENANT_ROUTES`)**: `/book-appointment`, `/book-appointment/calendar`, `/patient-login`, `/patient-dashboard`, `/patient-book-appointment`.
- **Authenticated (`PATIENT_PORTAL_ROUTES`, requires patient or staff cookie)**: `/patient-appointments`, `/patient-profile`, `/manage-family`.

---

## 3. Shared UI Components (`components/`) & Utilities (`lib/`)

### Shared Components & Contexts
- `components/context/`: `HospitalCurrencyContext.tsx`, `HospitalTimezoneContext.tsx`, `SidebarContext.tsx`, `ThemeContext.tsx`.
- `components/header/`: `header.tsx`, `header-user-dropdown.tsx` (user menu, password change modal, sign out).
- `components/sidebar.tsx` + `components/left-sidebar.css`: Navigation sidebar built from `lib/navigation.ts`.
- `components/page-layout.tsx`, `components/backdrop.tsx`, `components/dropdown.tsx`, `components/dropdown-item.tsx`, `components/date-picker.tsx`, `components/patient-profile-layout.tsx`.
- `components/ui/`: `asset-multi-select.tsx`, `button.tsx`, `input-field.tsx`, `label.tsx`, `page-breadcrumb.tsx`, `phone-input.tsx`.
- `components/icons/`: React SVG icon components exported via `components/icons/index.tsx`.
- `components/profile/page.tsx`: Doctor personal & professional profile editor.

### Core Utilities (`lib/`)
- `lib/navigation.ts`: Sidebar & masters route definitions.
- `lib/master-form-table.ts`: `ensureSafeIdentifier`, `quoteIdentifier`, `tableNameFromCardTitle`, `columnNameFromFieldId`.
- `lib/infrastructure.ts`: `TABLE_NAMES`, status helpers, room/bed ID generators.
- `lib/currency.ts` & `lib/timezone.ts`: Server-side hospital settings lookup from Main DB (`hospitals`).
- `lib/phone.ts`: `splitPhoneNumber` and phone normalization helpers.
- `lib/salutation.ts`: `withSalutation` helper for display names.
- `lib/date-validation.ts`: DOB & date string validators.

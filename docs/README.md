# HSMS Documentation Index

Multi-tenant Hospital Management System built with **Next.js 16.2.6 (App Router + Turbopack)**, **React 19.2.4**, **TypeScript 5.9.3**, and **PostgreSQL (`pg`)**.

Each hospital tenant runs under its own URL prefix `/{Hname}` and connects to an isolated PostgreSQL database while sharing one Next.js runtime and main directory database (`hospitals` table).

## Documentation Map

| Document | Purpose | Read this when you need to... |
| --- | --- | --- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System layers, multi-tenancy, auth & Next.js 16 rules | Understand how UI, API clients, routes, services, DB, and `proxy.ts` fit together |
| [DATABASE.md](./DATABASE.md) | Pools, transactions, Main DB & Tenant DB schemas | Add/alter tables or columns, inspect table schemas, or debug DB queries |
| [API_REFERENCE.md](./API_REFERENCE.md) | All `app/api/` endpoints, Server Actions & `lib/api/` wrappers | Add or modify an endpoint, check auth guards, or find its service module |
| [ROUTES_AND_MODULES.md](./ROUTES_AND_MODULES.md) | Page routes, components, contexts & `lib/` helpers | Find which React page/component powers a UI screen or master form |
| [AUDIT_AND_FIXES.md](./AUDIT_AND_FIXES.md) | Summary of refactoring fixes & pre-production checklist | Review security/architecture fixes and remaining launch tasks |

---

## "Where is X? How do I modify Y?"

| Task | Primary Files to Touch |
| --- | --- |
| Change route protection, RBAC, or SuperAdmin gates | `proxy.ts`, `lib/auth/session.ts`, `lib/auth/jwt.ts`, `lib/page-registry.ts` |
| Change staff login, permission JWTs, or session cookies | `app/actions/auth.ts`, `lib/services/users.service.ts`, `lib/services/rbac.service.ts`, `lib/auth/session.ts`, `lib/auth/jwt.ts` |
| Manage SuperAdmin SaaS tenants, feature gates & page groups | `app/SuperAdmin/*`, `app/api/super-admin/*`, `lib/services/super-admin.service.ts`, `lib/api/super-admin.ts` |
| Add or alter a PostgreSQL table/column | `lib/db/schema/*.ts`, exported via `lib/db/schema/index.ts` |
| Change DB connection pool or transaction handling | `lib/db/pool.ts` (re-exported by `lib/db.ts`) |
| Add/change backend business logic (appointments, billing, check-in, etc.) | `lib/services/<domain>.service.ts` |
| Expose a new HTTP endpoint or change HTTP status/validation | `app/api/**`, `lib/validation/schemas.ts`, `lib/api/response.ts` |
| Change frontend `fetch` base URL or client API calls | `lib/api/client.ts` (`NEXT_PUBLIC_API_BASE_URL`) & `lib/api/<domain>.ts` |
| Add a new dynamic master form or change sidebar navigation | `lib/navigation.ts`, `lib/page-registry.ts`, `lib/master-form-table.ts`, `components/masters-form-page.tsx` |
| Change hospital currency or timezone formatting | `lib/currency.ts`, `lib/timezone.ts`, `components/context/HospitalCurrencyContext.tsx`, `components/context/HospitalTimezoneContext.tsx` |
| Modify bed/ward hierarchy or inpatient allocation/discharge | `lib/infrastructure.ts`, `lib/services/infrastructure/*.ts`, `app/[Hname]/bed-management/*` |

---

## Package Scripts (`package.json`)

| Script | Command | Notes |
| --- | --- | --- |
| Development server | `npm run dev` | Runs `next dev` |
| Production build | `npm run build` | Runs `next build` (Turbopack) |
| Production server | `npm run start` | Runs `next start` |
| Linter | `npm run lint` | Runs `eslint` (ESLint 9 + `eslint-config-next` 16.2.6) |
| Type checker | `npm run typecheck` | Runs `tsc --noEmit` |

---

## Environment Variables

Configure these in `.env` (never commit secrets):

| Variable | Required | Default / Behavior | Used In |
| --- | --- | --- | --- |
| `DB_HOST` | Yes | PostgreSQL host | `lib/db/pool.ts` |
| `DB_PORT` | No | `5432` | `lib/db/pool.ts` |
| `DB_USER` | Yes | PostgreSQL username | `lib/db/pool.ts` |
| `DB_PASSWORD` | Yes | PostgreSQL password | `lib/db/pool.ts` |
| `DB_NAME` | Yes | Main directory DB (holds `hospitals` table) | `lib/db/pool.ts` |
| `SSL` | No | `"true"` enables PostgreSQL SSL | `lib/db/pool.ts` |
| `AUTH_SECRET` | **Required in Prod** | HMAC-SHA256 cookie signing secret (falls back to dev string in dev or ephemeral per-process secret in prod with error log) | `lib/auth/session.ts` |
| `ICD_CLIENT_ID` | For ICD-11 search | WHO ICD API OAuth2 client ID | `lib/services/icd.service.ts` |
| `ICD_CLIENT_SECRET` | For ICD-11 search | WHO ICD API OAuth2 client secret | `lib/services/icd.service.ts` |
| `NEXT_PUBLIC_API_BASE_URL` | No | Empty string (`""`, same-origin `/api/...`) unless API backend is hosted separately | `lib/api/client.ts` |

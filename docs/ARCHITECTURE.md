# Architecture Guide

HSMS uses a **layered multi-tenant architecture** designed so the database schema, server business logic, HTTP controllers, and UI clients can evolve independently.

## 1. Layered Code Boundaries

```text
React Pages & Components (app/[Hname]/*, components/*)
        │  calls typed client functions
        ▼
Frontend API Client (lib/api/*.ts)
        │  HTTP JSON via NEXT_PUBLIC_API_BASE_URL or same-origin /api/[Hname]/*
        ▼
Thin Controllers (app/api/**/*.ts, app/actions/*.ts)
        │  enforces auth guard (lib/auth/session.ts) & handleApiError (lib/api/response.ts)
        ▼
Domain Services (lib/services/*.ts, lib/services/infrastructure/*.ts)
        │  business logic, validation, transactions, service-level queries
        ▼
Database Layer (lib/db/pool.ts, lib/db/helpers.ts, lib/db/schema/*.ts, lib/db.ts)
        │  PostgreSQL connection pools & DDL schema definitions
        ▼
PostgreSQL (Main DB + one Tenant DB per hospital)
```

### Rules per Layer
- **`app/[Hname]/**` and `components/**`**: Render UI and manage React state. Never import `pg` or `lib/db`, and prefer `lib/api/*` helpers over raw `fetch()` for backend calls.
- **`lib/api/*.ts`**: Browser/client-safe typed wrappers (`apiRequest`, `tenantApiUrl`, `ApiClientError` in `lib/api/client.ts`).
- **`app/api/**` and `app/actions/*.ts`**: Parse request params/body, run `requireStaffAuth` / `requireStaffOrPatientAuth` / `isTenantAdmin`, delegate to `lib/services/*`, and normalize errors with `handleApiError`. Do not embed SQL queries or DDL here.
- **`lib/services/*.ts`**: Own domain rules, validation (`ValidationError`, `NotFoundError`, `ConflictError`, `UnauthorizedError`, `ForbiddenError`), and multi-step transactions (`withTransaction`). Call `ensureTenantSchema` / `ensureMainSchema` / `ensureDynamicMasterTable` before operating on tables.
- **`lib/db/**`**: Manage pools (`lib/db/pool.ts`), schema introspection (`lib/db/helpers.ts`), and all `CREATE TABLE` / `ALTER TABLE` / `CREATE SEQUENCE` DDL (`lib/db/schema/*.ts`). Zero DDL exists outside `lib/db/schema/`.

---

## 2. Multi-Tenant Isolation Model

1. **Main Directory Database (`process.env.DB_NAME`)**: Stores the `hospitals` registry (`site_name`, `hospital_name`, `admin_mail`, `country`, `timezone`, `currency_code`, `currency_name`, `currency_symbol`).
2. **Tenant Databases (`getSafeDbName(hname)`)**: `createTenantDbIfNotExists(hname)` creates a dedicated PostgreSQL database per hospital during account creation (`createHospitalTenant` in `lib/services/tenant.service.ts`), sanitizing identifiers via `name.toLowerCase().replace(/[^a-z0-9_]/g, "_")`.
3. **Cached Tenant Pools**: `getTenantDB(hname)` caches one `pg.Pool` per sanitized DB name (`max: 20`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 10_000`) and persists it on `globalThis.__tenantPools` in non-production to prevent connection leaks across HMR reloads.
4. **Schema Bootstrapping**: `ensureMainSchema(pool)` and `ensureTenantSchema(pool, hname)` in `lib/db/schema/index.ts` coalesce concurrent initialization calls via in-flight `Promise` caches (evicting on failure so transient outages can recover).

---

## 3. Authentication & Request Interception (`proxy.ts` + `lib/auth/session.ts`)

Next.js 16 replaces `middleware.ts` with **`proxy.ts`** (exporting `export async function proxy(request)`). HSMS uses **Web Crypto (`globalThis.crypto.subtle`) HMAC-SHA256 signed tokens** stored in `HttpOnly`, `SameSite=Lax` cookies (`secure` when `NODE_ENV === "production"`), making tokens verifiable in both Next.js Proxy and Node Route Handlers/Server Actions.

### Cookie Types
- **Staff session cookie**: `auth_<sanitized_hname>` (`kind: "staff"`, payload `{ kind, username, hname, role, exp }`, 7-day TTL). Issued by `loginAction` (`app/actions/auth.ts`).
- **Patient session cookie**: `patient_auth_<sanitized_hname>` (`kind: "patient"`, payload `{ kind, patientId, phone, name, hname, exp }`, 7-day TTL). Issued on sign-in/sign-up by `POST /api/[Hname]/patient-auth`.

### Tenant Scope & Route Protection (`proxy.ts`)
- **Global public routes**: `/`, `/create-account`, `/_next/*`, static files, `/api/*` (API routes perform their own token verification).
- **Public tenant routes (`PUBLIC_TENANT_ROUTES`)**: `/{Hname}/book-appointment`, `/{Hname}/patient-login`, `/{Hname}/patient-dashboard`, `/{Hname}/patient-book-appointment`.
- **Patient portal routes (`PATIENT_PORTAL_ROUTES`)**: `/{Hname}/patient-appointments`, `/{Hname}/patient-profile`, `/{Hname}/manage-family`. Require either a valid **staff** cookie OR a valid **patient** cookie matching `hname`; otherwise redirect to `/{Hname}/patient-login`.
- **All other `/{Hname}/*` routes**: Require a valid HMAC-verified **staff** cookie whose `payload.hname` matches the URL tenant (`hname`), preventing cross-tenant cookie reuse. Unauthenticated or invalid tokens redirect to `/{Hname}`.

---

## 4. Next.js 16 & React 19 Conventions

- **Next.js 16 `proxy.ts`**: Never reintroduce `middleware.ts`. Reference `node_modules/next/dist/docs/` before changing Next.js file conventions.
- **Async Route/Page Params**: Dynamic `params` in Next.js 16 Route Handlers and Server Components are Promises (`{ params }: { params: Promise<{ Hname: string }> }`) and must be `await`ed before accessing `Hname` or `table`.
- **Route Handler Runtime**: Database-backed API routes export `export const runtime = "nodejs";` because `pg` and `bcrypt` require Node.js APIs.
- **React 19 ESLint Compiler Rules**:
  - Do not call `setState` synchronously inside `useEffect` (`react-hooks/set-state-in-effect`); use `useSyncExternalStore` for browser/mount hydration checks, derive values during render, or schedule async work cleanly with cleanup.
  - Do not declare JSX subcomponents inside a parent component's render function (`react-hooks/static-components`).
  - Do not read `ref.current` during render (`react-hooks/refs`).

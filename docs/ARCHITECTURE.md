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
3. **Cached Tenant Pools**: `getTenantDB(hname)` caches one `pg.Pool` per sanitized DB name (`max: 6` per tenant / `8` main, `idleTimeoutMillis: 600_000`, `connectionTimeoutMillis: 25_000`, `keepAliveInitialDelayMillis: 10_000`, attached `error` handlers) on `globalThis.__tenantPools` across all environments. `app/[Hname]/layout.tsx` also triggers non-blocking `warmTenantPool(hname)` when a tenant exists (`config.exists`).
4. **Schema Bootstrapping & Versioning**: `ensureMainSchema(pool)` and `ensureTenantSchema(pool, hname)` in `lib/db/schema/index.ts` store an integer version in `_hsms_schema_meta` so cold workers validate schema state with a single query instead of re-running 130+ DDL statements, while acquiring 1 dedicated `PoolClient` when migrations actually run and coalescing in-flight `Promise` calls on `globalThis`. Explicit re-initialization is exposed at `GET`/`POST /api/[Hname]/init`.

---

## 3. Authentication, RBAC & SuperAdmin Gates (`proxy.ts`, `lib/auth/session.ts`, `lib/auth/jwt.ts`)

Next.js 16 replaces `middleware.ts` with **`proxy.ts`** (exporting `export async function proxy(request)`). HSMS uses **Web Crypto (`globalThis.crypto.subtle`) HMAC-SHA256 signed tokens** stored in `HttpOnly`, `SameSite=Lax` cookies (`secure` when `NODE_ENV === "production"`), verifiable in both Proxy and Node handlers. Signing helpers live in `lib/auth/crypto.ts` (caching imported `CryptoKey` objects on `globalThis.__hsmsHmacKeyCache` and reading `AUTH_SECRET`, with `RBAC_JWT_SECRET` fallback), and `proxy.ts` verifies the 3 staff cookies concurrently via `Promise.all`.

### Cookie Types
- **Staff session cookie**: `auth_<sanitized_hname>` (`kind: "staff"`, payload `{ kind, username, hname, role, exp }`, 7-day TTL). Issued by `loginAction` (`app/actions/auth.ts`).
- **User permissions JWT cookie**: `perms_<sanitized_hname>` (`PermissionPayload`: `{ kind: "perms", sub, hname, pages, iat, exp }`, 7-day TTL, `["*"]` for admins or union of role permissions + user overrides). Bound to both tenant (`hname`) and `username`, and verified in `proxy.ts` via `verifyUserPermissionsJWT`.
- **Tenant feature gates JWT cookie**: `tgates_<sanitized_hname>` (`PermissionPayload`: `{ kind: "tgates", sub, hname, pages, iat, exp }`, 7-day TTL, `pages = ["*"]` for unrestricted tenants, or SuperAdmin-configured allowed page keys). Bound to `hname` and verified in `proxy.ts` via `verifyTenantGatesJWT`.
- **SuperAdmin session cookie**: `super_admin_session` (HMAC JWT with `kind: "super_admin"`, `pages: ["__super_admin__"]`, 8-hour JWT & cookie expiry). Issued by `POST /api/super-admin/auth`.
- **Patient session cookie**: `patient_auth_<sanitized_hname>` (`kind: "patient"`, payload `{ kind, patientId, phone, name, hname, exp }`, 7-day TTL). Issued on sign-in/sign-up by `POST /api/[Hname]/patient-auth`.

### Tenant Scope, Feature Gates & RBAC Enforcement (`proxy.ts` & `lib/auth/session.ts`)
- **Global public routes**: `/`, `/create-account`, `/SuperAdmin/login`, `/_next/*`, static files, `/api/*` (API routes verify auth guards via `lib/auth/session.ts` & `lib/auth/admin.ts`).
- **SuperAdmin routes (`/SuperAdmin/*`)**: Require valid `super_admin_session`; unauthenticated requests redirect to `/SuperAdmin/login`, while authenticated requests to `/SuperAdmin/login` redirect to `/SuperAdmin/tenants`.
- **Public tenant routes (`PUBLIC_TENANT_ROUTES`)**: `/{Hname}/book-appointment`, `/{Hname}/patient-login`, `/{Hname}/patient-dashboard`, `/{Hname}/patient-book-appointment`, `/{Hname}/access-denied`, `/{Hname}/feature-unavailable`.
- **Patient portal routes (`PATIENT_PORTAL_ROUTES`)**: `/{Hname}/patient-appointments`, `/{Hname}/patient-profile`, `/{Hname}/manage-family`. Require either a valid **staff** cookie OR a valid **patient** cookie matching `hname`; otherwise redirect to `/{Hname}/patient-login`.
- **Staff tenant routes (`/{Hname}/*`)**:
  1. Verify `auth_<hname>` (`verifySessionToken`), `perms_<hname>` (`verifyUserPermissionsJWT` bound to `hname` & `username`), and—for non-core-admin routes—`tgates_<hname>` (`verifyTenantGatesJWT` bound to `hname`). Fail-closed: missing, forged, cross-tenant, or expired tokens clear all three cookies and redirect to `/{Hname}?reason=session_expired`.
  2. For non-core-admin routes (everything except `/manage-users` and `/settings`), enforce `tgates_<hname>` (`isPathPermitted`); licensed gaps redirect to `/{Hname}/feature-unavailable?path=...`.
  3. Enforce user-level RBAC: `/manage-users` and `/settings` require `permPayload.pages.includes("*")`; other routes require `isPathPermitted(permPayload, subPath)` or redirect to `/{Hname}/access-denied?path=...`.
- **API Suspension, Module RBAC & Rate Limiting**:
  - `requireStaffAuth(hname)` and `requireStaffOrPatientAuth(hname)` enforce live (5-minute single-flight cached with mutation invalidation) `isTenantEnabled(hname)` returning `403` if suspended; public tenant endpoints (`appointments` `GET`/`POST`, `patient-auth` `POST`, `doctor-profile` `GET`, `forms` public `GET`) check `requireTenantEnabled(hname)`.
  - `requireStaffModuleAccess(hname, allowedPrefixes)` and `requireTenantAdminAuth(hname)` enforce tenant feature gates (5-minute single-flight cache) and user RBAC/admin resolution (`resolveUserPermissions` / `isTenantAdmin`, 60-second `globalThis` single-flight cache invalidated immediately on user/role/override/tenant mutations).
  - `lib/auth/rate-limit.ts` (`checkRateLimit`) throttles authentication attempts on `/api/super-admin/auth`, `loginAction`, and `/api/[Hname]/patient-auth` (`429` with `Retry-After`).
  - `GET /api/[Hname]/my-permissions` re-signs fresh `perms_*` and `tgates_*` cookies so `proxy.ts` immediately reflects SuperAdmin or Tenant Admin changes.

### Client RBAC Filtering (`RBACContext` + `PAGE_REGISTRY`)
- `lib/page-registry.ts` defines the canonical list of tenant page keys (`PAGE_REGISTRY`, `PAGE_GROUPS`, `getAssignablePages`, `findPageByPath`).
- `app/[Hname]/layout.tsx` hydrates `RBACContext` (`getServerRBACSnapshot` + `RBACHydrator`, tracked via `hydratedHnameRef` to avoid duplicate `/api/[Hname]/my-permissions` client fetches after login) along with `HospitalTimezoneProvider` and `HospitalCurrencyProvider` from `getHospitalConfig(hname)` (`lib/hospital-config.ts`).
- `components/context/RBACContext.tsx` exposes `canAccess(pageKey)` to `components/sidebar.tsx` (filtering navigation entries), `app/[Hname]/settings/page.tsx`, and `app/[Hname]/manage-users/page.tsx`, and refreshes from `/api/[Hname]/my-permissions` only when needed.

---

## 4. Staff Real-Time Event Bus & SSE (`lib/realtime/*`, `lib/hooks/use-live-refresh.ts`)

- **In-Memory Pub/Sub + Ring Buffer (`lib/realtime/event-bus.ts`)**: Stores a monotonic `seq` counter, 100-event ring buffer (`MAX_HISTORY = 100`), and subscriber set per tenant on `globalThis.__hsmsRealtimeBus`. Mutation services publish topic arrays (`appointments`, `vitals`, `consultations`, `pharmacy`, `billing`, `infrastructure`, `housekeeping`, `care_plans`) in RAM with zero database queries or polling timers.
- **Staff-Only SSE Stream (`app/api/[Hname]/events/route.ts`)**: Protected by `requireStaffAuth(hname)`. Sends `ready` with `seq`, replays any missed topic delta from the ring buffer when `?since=<seq>` is passed (or flags `overflow: true`), pushes live `change` frames on mutations, and emits 25s `: ping` heartbeats.
- **Hidden-Tab Pause & Shared Connection (`lib/realtime/client.ts`, `lib/hooks/use-live-refresh.ts`)**: Maintains 1 shared `EventSource` per tenant per tab. When `document.hidden === true` for 5 seconds, closes `EventSource` while keeping `lastSeq`; on `visibilitychange` (visible) or `window` `focus`, reconnects with `?since=lastSeq` so views only refetch if relevant topics actually changed while hidden.
- **Scope & Scaling Caveat**: Attached strictly to the 14 live operational staff views (with `paused` guards for open modals/forms and zero spinner flashes); patient portal views and static masters/reports do not subscribe. Because the event bus is in-memory per Node.js process, multi-instance horizontal deployments should replace `event-bus.ts` internals with Redis Pub/Sub or PostgreSQL `LISTEN`/`NOTIFY`.

---

## 5. Next.js 16 & React 19 Conventions

- **Next.js 16 `proxy.ts`**: Never reintroduce `middleware.ts`. Reference `node_modules/next/dist/docs/` before changing Next.js file conventions.
- **Async Route/Page Params**: Dynamic `params` in Next.js 16 Route Handlers and Server Components are Promises (`{ params }: { params: Promise<{ Hname: string }> }`) and must be `await`ed before accessing `Hname` or `table`.
- **Route Handler Runtime**: Database-backed API routes export `export const runtime = "nodejs";` because `pg` and `bcrypt` require Node.js APIs.
- **React 19 ESLint Compiler Rules**:
  - Do not call `setState` synchronously inside `useEffect` (`react-hooks/set-state-in-effect`); use `useSyncExternalStore` for browser/mount hydration checks, derive values during render, or schedule async work cleanly with cleanup.
  - Do not declare JSX subcomponents inside a parent component's render function (`react-hooks/static-components`).
  - Do not read `ref.current` during render (`react-hooks/refs`).

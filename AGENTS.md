<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->
# Coding Agent Instructions

Before making changes, read [`docs/README.md`](./docs/README.md) for the codebase map and conventions.

## Architecture & Modification Rules

1. **Strict Layer Separation**:
   - **UI (`app/[Hname]/**`, `components/**`)**: Keep UI free of SQL, `pg`, or business rules. Use typed helpers from `lib/api/` (`@/lib/api`) for backend API calls.
   - **API Routes & Server Actions (`app/api/**`, `app/actions/**`)**: Keep controllers thin. Enforce authentication (`requireStaffAuth`, `requireStaffOrPatientAuth`, `isTenantAdmin` in `lib/auth/session.ts`), delegate logic to `lib/services/*`, and return errors via `handleApiError` (`lib/api/response.ts`).
   - **Services (`lib/services/**`)**: Put domain logic, validation (`ValidationError`, `NotFoundError`, etc.), and multi-step transactions (`withTransaction`) here.
   - **Database (`lib/db/**`)**: All connection pools live in `lib/db/pool.ts`, introspection helpers in `lib/db/helpers.ts`, and all DDL (`CREATE TABLE`, `ALTER TABLE`, `CREATE SEQUENCE`) exclusively in `lib/db/schema/*.ts`.
2. **Multi-Tenant Safety**:
   - Every hospital tenant uses its own PostgreSQL DB (`getTenantDB(hname)`) while global tenant metadata lives in the main DB (`hospitals` table).
   - Never rename existing database tables/columns or alter API JSON response keys expected by existing tenants/UI without a migration plan.
   - Route handlers receiving `params` in Next.js 16 must `await params` (`Promise<{ Hname: string, ... }>`).
3. **Request Auth & Next.js 16 `proxy.ts`**:
   - Route protection runs in `proxy.ts` (do not recreate `middleware.ts`) using HMAC-SHA256 signed cookies via `lib/auth/session.ts`.
4. **Verification**:
   - After edits, run `npm run typecheck && npm run lint && npm run build` and ensure all three exit `0`.
5. **Docs Updation**:
   - After compliting your tasks dont forget to update the Docs so other agents can refer.

# Foundation checks · 19 December 2026 (Asia/Karachi)

| Check | Result | Evidence and limits |
| --- | --- | --- |
| Node 24.11.1, npm 11.6.2, `npm ci` and `npm ls --depth=0` | Pass | 300 installed packages. AJV 8 resolves the form resolver peer separately from ESLint's AJV 6. |
| `npm audit` | Pass | Zero reported vulnerabilities at test time. |
| `npm run typecheck`, `npm run lint` | Pass | Strict TypeScript and ESLint. |
| `npm test` | 6 passed | Role/site validation, error map, schema inputs, fixture consistency, pending adapters, mode and key validation. |
| `npm run build` | 2 builds and 2 artifact checks passed | Portal and Administration, SPA redirects, security header files and fixture/key marker scan, including a build with mock mode requested. |
| `npm run test:e2e` | 4 passed | Local headless Chrome, 360 px Portal and 768 px Administration, role menus, keyboard selection, unknown and foreign URLs. No real credentials or server sessions. |
| PostgreSQL 15.20 | Pass | Core migration and SQL assertions in an isolated local cluster. All 22 core tables have RLS enabled. Supabase roles, broad default grants and auth.users were simulated. No hosted project was used. |

## Repeat the database check

Use a **disposable local** PostgreSQL 15 database. In a fresh plain Postgres database only, bootstrap the minimal Supabase objects as the local test owner. Skip this bootstrap on a local Supabase stack.

```sql
create schema auth;
create table auth.users (id uuid primary key);
create role anon;
create role authenticated;
create role service_role bypassrls;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
```

Run the following with psql as the local migration owner from the repo root. The test wraps its data writes in a transaction and rolls them back. The migration remains installed in that disposable database.

```sh
psql -h 127.0.0.1 -d carelink_test -v ON_ERROR_STOP=1 -f supabase/migrations/000_core.sql -f supabase/tests/000_core.sql
```

The SQL file checks RLS, timestamps, grants, unscoped duplicates, tenant references, open affiliation uniqueness, emergency time bounds, direct patient reads and audit mutation denial. The original Windows run used a local PostgreSQL client to execute the same two SQL files.

## Resolved during setup

The first lockfile missed optional peer dependencies. Re-resolving and explicitly pinning the AJV peer fixed clean installation. The first artifact check matched Supabase's bare secret-key prefix comparison. The check now requires a value after that prefix. The disposable Windows database launcher required a temporary password file and detached output before the SQL ran successfully.

## Release tests still outstanding

No PRD §7.2 end-to-end security item is signed off by Phase 0. In particular an unavailable preview link cannot establish authorization, and the database duration constraint cannot establish live expiry.

- A and D, tests 1–7, 13–15 and 24. Verify authentication, suspension, lockout, tenant boundaries, approval checks, flags, metadata isolation and the audit chain against real RPCs.
- A, B and C, tests 8–12, 16 and 30. Verify session scope, self-access, privacy, emergency steps and expiry, patient isolation and QR replacement.
- B, tests 17–23. Verify lab lockout, consent, duplicate decisions, purge, storage validation and signed URLs.
- C with A and B, tests 25–29. Verify concurrent slot contention, session closure, allergy override, optional versioning when enabled and review source preservation.

Run the P0 journey in both modes, exercise API requests as each role, and record the date, result and owner for each item before sign-off.

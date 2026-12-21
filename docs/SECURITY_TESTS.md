# Local checks · 21 December 2026 (Asia/Karachi)

## Phase 3.4H | Appointment chart revocation

Verified the code through `7e7993b` on PR #4 against `integration/team` at
`3e8fd01`. Local Windows, Node 24.24.0, Chrome and disposable PostgreSQL 15.20.
The isolated copy used an offline lockfile install with scripts disabled and
the two team integration fixtures. All ten source and test files matched Git.

| Check | Outcome |
| --- | --- |
| Dependencies, strict types, A/C port, ESLint | Passed |
| Vitest with one worker | 264 passed in 37 files including the patient/lab integration case |
| Doctor and booking Node suites | 110 passed |
| Portal and Admin | Both builds passed, 2 isolation tests and 4 offline release checks passed |
| Chrome | 27 mock journeys and 5 intercepted setup cases passed |
| Standalone C SQL | 33 groups passed using the local native launcher, including 500 concurrent slot pairs |
| Combined PostgreSQL | 28 ordered SQL sources, RLS enabled on 41 of 41 public tables, 500 slot races and 500 matching audits, booking and lab acceptance races passed |

Run `npm run test:setup -- --workers=1` with Chrome to reproduce the intercepted
browser case. In `chart-privacy.spec.ts` the open preview must disappear within
950 ms with a simulated Postgres change and again with only a revision change.
Both paths must show zero shared records after revalidation. The tests exercise
the real Portal and client with synthetic HTTP and WebSocket replies.

For a disposable database, follow the Phase 3 ordering in A2_HANDOFF.md and
include 122500 after 122000. Create a local `supabase_realtime` publication
before running migrations to exercise the publication assertion. Use the four C
drafts only in this rehearsal. Run `supabase/tests/a_security.sql` with B's
bridges present. It checks signal visibility for different roles, wrong login,
sharing, quarantine, clinical filtering and denial after appointment closure.
The combined run also passed enrollment, scheduler and repeat seed checks.
Auth, Storage metadata and scheduling infrastructure were simulated.

Before deployment, confirm migration history and verify publication, RLS
delivery and two separate sessions on an approved test Supabase stack. Measure
from the patient privacy commit to removal in the doctor's browser, including
an open detail, slow delivery, lost events and reconnect. Confirm direct chart
and detail denial, pre-existing access expiry and unrelated workplace isolation.
Record latency, request volume and any false lockouts. No hosted sign-off yet.

## Earlier checks · 20 December 2026

## Module A Phase A2

Dependency resolution and npm audit passed with zero reported vulnerabilities. TypeScript, ESLint, 45 Vitest cases, both builds, both artifact checks, Deno checks for four Edge Functions, 13 mock Chrome tests, four intercepted tests and four production bundle checks passed. Both sites loaded the ignored configuration in mock mode. No hosted access was tested.

The combined runner found duplicate migration versions 20261219090000 and 20261219120000, 55 C strict diagnostics, and two failed B integration cases out of 186 Vitest cases. All 107 C Node cases, the emergency port and both builds passed. A separate experiment injected B's private implementation through the factory argument only in an ignored test copy. The full lab acceptance case passed there. That experiment does not change the failed shared result.

Disposable PostgreSQL passed enrollment (expired, unconfirmed, tampered, self-approval, missing D workflow, successful independent registration and replay), protected chart scope, appointments including lock contention, seed repetition, scheduler stubs and audit integrity. The A+C+D run also passed D's SQL assertions. The four-module attempt used the proposed B/D order in memory and simulated storage.buckets and auth.role(). It stopped at B's storage lifecycle migration with SQLSTATE 42P13. B's SQL tests and hosted Storage remain unverified. See [A2 handoff](A2_HANDOFF.md).

## Module A Day 5 · standalone

The dependency tree resolved and npm audit reported zero vulnerabilities. TypeScript, ESLint, 44 Vitest tests, both production builds and both artifact checks passed. Chrome passed 13 mock tests, four intercepted setup and session tests, and four production bundle tests. Deno checked all four function entry points using its own package cache with `--node-modules-dir=none`. The initial invocation looked for Deno packages in the frontend installation.

Run `npm run test:release` with Playwright Chromium or `PLAYWRIGHT_CHANNEL=chrome`. The test builds both sites with missing and synthetic settings under `dist/release-test`, intercepts requests and serves the generated assets and headers in Chrome. It verifies protected deep links, wrong-site rejection, disabled mock controls, the login guard request and generic rejection. All four initial runs detected blocked inline fonts. Vite now emits separate asset files and the policy explicitly restricts scripts to the site origin. The rerun passed. This emulates the SPA fallback locally and cannot establish actual Netlify routing.

The standalone disposable database run below passed with RLS on 22 public tables, including the audit integrity and tamper checks. The test scheduler and fictional seed both passed two installation passes followed by their assertions. No hosted job or user was created.

## Module A Day 4 · local

With Node 24 and Chrome, `npm ls --depth=0` and `npm run check` passed, including 44 Vitest tests and two build artifact checks. Set `PLAYWRIGHT_CHANNEL=chrome` for both browser suites.

- `npm run test:e2e -- --workers=2` passed 13 mock tests. Recovery and the idle dialog were exercised at 320 × 568. Focus follows the recovery step, the code field starts empty, and Escape cannot dismiss the expiry warning.
- `npm run test:setup -- --workers=1` passed four tests on both sites with intercepted HTTP. Two tabs share synthetic login storage. A same-user token update keeps the screen, while removal or replacement with another user returns the protected tab to sign-in. The storage listener only clears state. It cannot issue a session.

Repeat with real test accounts against hosted Auth before release. Verify server revocation separately. The intercepted tests do not establish hosted behavior.

## Module A Day 2 · local

The dependency tree resolved and npm audit reported zero vulnerabilities in the earlier Day 2 run. Deno checked all four function entry points. Strict TypeScript, ESLint, 40 Vitest tests, both production builds and both artifact checks passed after the account setup changes. The 13 Chrome tests passed against local mock servers with `CARELINK_REUSE_SERVERS=1` and `PLAYWRIGHT_CHANNEL=chrome`. Edge tests use simulated HTTP responses. No hosted Auth, gateway, scheduler, Realtime or end-to-end clinical data flow was exercised.

Two additional Chrome tests passed with `npm run test:setup -- --workers=1` in Supabase mode using intercepted HTTP calls. They cover portal recovery and admin invitation acceptance without automatic login. A Vite process lock on the already-running preview was addressed with separate test ports and cache directories. Both production scans initially caught the demo domain in the help text. The copy was corrected without changing the scans.

Standalone and C draft SQL runs passed invitation expiry, wrong site, suspended organization, unauthorized approver, duplicate/replay prevention, recovery throttling and previous session invalidation. To repeat the optional scheduler check on plain disposable PostgreSQL, run `supabase/tests/local_job_stubs.sql`, then `supabase/jobs/a_session_reaper.sql` twice, then `supabase/tests/a_jobs.sql`. The test used synthetic Vault, Cron and HTTP objects. No remote job was installed or invoked.

Activity thresholds passed in the standalone and combined C draft runs. Tests cover distinct patients and addresses, repeated and stale samples, failed lab identity checks, unauthorized callers, duplicate flags and absence of raw IP addresses from audit metadata. Hosted address provenance and B’s real identity flow remain unverified.

In both disposable clusters the [seed](../supabase/seed/SEED.md) was applied twice. The initial missing clinic application payload was corrected. Both passes produced 17 profiles, two closed sessions and six audit entries. The follow-up SQL verified all five roles, privilege checks, affiliations, emergency relationships and the audit chain.

Emergency follow-up passed both standalone and with the C draft. SQL tests cover incorrect doctor and login, missing and expired proof, a single allowed category, rejection of generic private access, closure, one-time notes and repeated deadline scans. Guard tests verify the caller and temporary session IDs, category restrictions and cleanup of temporary tokens. Only synthetic identities and simulated Auth sessions were used.

PostgreSQL 15.20 passed the migration sequence below. The local bootstrap simulates Auth users, sessions, JWT claims and default grants. Tests exercise real PostgreSQL roles and RLS, lockout, unbound sessions, administrative isolation, licence and organization review, QR rotation, replay, emergency expansion and expiry, fourth-use flags, inbox isolation, consent and audit tampering. All 22 core tables have RLS enabled.

Use a **fresh disposable plain PostgreSQL cluster only** as its owner. Do not run the bootstrap against any Supabase project. The foundation assertions must run before the later migrations grant limited reads.

```sh
psql -h 127.0.0.1 -d carelink_test -v ON_ERROR_STOP=1 -f supabase/tests/local_bootstrap.sql -f supabase/migrations/000_core.sql -f supabase/tests/000_core.sql -f supabase/migrations/20261219010000_a_auth.sql -f supabase/migrations/20261219020000_a_access.sql -f supabase/migrations/20261219030000_a_verification.sql -f supabase/migrations/20261219040000_a_accounts.sql -f supabase/migrations/20261219050000_a_booking_access.sql -f supabase/migrations/20261219060000_a_emergency_followup.sql -f supabase/migrations/20261219070000_a_activity_flags.sql -f supabase/migrations/20261219080000_a_account_setup.sql -f supabase/migrations/20261219090000_a_clinical_access.sql -f supabase/migrations/20261219121000_a_team_access.sql -f supabase/tests/a_enrollment.sql -f supabase/tests/a_security.sql
```

Account checks passed on a fresh cluster after qualifying an ambiguous email column. Cases include cross-role denial, unconfirmed identity, suspended lab, duplicate assignment, hospital and lab scope, proof requirement, wrong target, replay denial and old session rejection after reactivation. Deno checked the updated login guard. Supabase Auth identity fields are simulated in this suite.

### Optional C draft integration test

On a second fresh PostgreSQL 15.20 cluster with btree_gist available, follow the standalone command through A clinical access. For D coverage, load D's admin SQL from 2fd5fb7 before A team access, then run A team access. Before a_enrollment.sql and a_security.sql, load these files in order. Read the C drafts using git show at a0487df.

1. supabase/tests/a_booking_fixture.sql (provider permissions only)
2. src/areas/doctor/backend/c_doctor_registration.sql (C)
3. src/areas/booking/backend/c_appointments.sql (C)
4. supabase/tests/a_clinical_fixture.sql (synthetic B interfaces)
5. src/areas/doctor/backend/c_clinical.sql (C)
6. src/areas/doctor/backend/c_patient_read.sql (C)
7. supabase/tests/d_admin.sql from D if loaded

A2 passed standalone (22 public tables), with C (29) and with C and D (30), all with RLS. The clinical fixture returns empty authorized detail arrays. It cannot demonstrate live B data or storage. The provider directory uses the actual A privilege function.

After a_security.sql, apply the [fictional seed](../supabase/seed/SEED.md) twice and run supabase/tests/a_seed.sql. For the race test, call checkBookingRace from supabase/tests/a_booking_race.mjs with three independent connected node-postgres clients on this disposable database. The observed second request waited on the first transaction and returned SLOT_TAKEN. One active booking and one audit entry remained. Rescheduling behavior and hosted authorization remain unverified. The local Windows launcher stalled after server startup, so the suite ran directly against the verified empty temporary database. The server was stopped separately and the launcher's duplicate stop returned an error.

## Module A Day 1

| Check | Result | Scope |
| --- | --- | --- |
| `npm ls --depth=0`, TypeScript and ESLint | Pass | Existing lockfile. A missing locale key reference found by TypeScript was fixed and rechecked. |
| `npm test` | 18 passed | Both sites, all five roles, suspended/inactive accounts, audit markers, tab-scoped lockout, expiry, unassigned roles, contexts, OTP limits, reset and foundation checks. |
| `npm run build` | 2 builds and 2 artifact tests passed | Mock mode requested in the environment. Both production outputs exclude the fictional IDs, demo credentials and OTP markers. |
| `npm run test:e2e -- --workers=2` | 13 passed | Chrome, 360–1280 px. Keyboard access, login, refresh, sign-out, foreign routes, 403, switching, validation, mock recovery, idle warning, renewal and expiry. |

No database migrations or live endpoints changed. The SQL suite and network-dependent dependency scan below are the earlier foundation results. These mock tests cannot establish any §7.2 live security guarantee. Browser storage can be edited and lockout or OTP state is local to the demo. No shared Supabase changes, deployed tests or real account access occurred.

## Phase 0 foundation checks

| Check | Result | Evidence and limits |
| --- | --- | --- |
| Node 24.11.1, npm 11.6.2, `npm ci` and `npm ls --depth=0` | Pass | 300 installed packages. AJV 8 resolves the form resolver peer separately from ESLint's AJV 6. |
| `npm audit` | Pass | Zero reported vulnerabilities at test time. |
| `npm run typecheck`, `npm run lint` | Pass | Strict TypeScript and ESLint. |
| `npm test` | 6 passed | Role/site validation, error map, schema inputs, fixture consistency, pending adapters, mode and key validation. |
| `npm run build` | 2 builds and 2 artifact checks passed | Portal and Administration, SPA redirects, security header files and fixture/key marker scan, including a build with mock mode requested. |
| `npm run test:e2e` | 4 passed | Local headless Chrome, 360 px Portal and 768 px Administration, role menus, keyboard selection, unknown and foreign URLs. No real credentials or server sessions. |
| PostgreSQL 15.20 | Pass | Core migration and SQL assertions in an isolated local cluster. All 22 core tables have RLS enabled. Supabase roles, broad default grants and auth.users were simulated. No hosted project was used. |

## Archived foundation-only database check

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

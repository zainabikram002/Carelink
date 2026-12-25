# Controlled patient enrollment release review — 23 December 2026

> Historical review. PR #27 superseded the activation instructions. See [current controlled enrollment requirements](EMAIL_VERIFIED_CONTROLLED_PATIENT_ENROLLMENT.md).

## Scope and provenance

Isolated local candidate `review/release-enrollment-allowlists` prepared from the supplied `CareLink-Release-Inputs.bundle`. Verified bundle refs (not a fresh remote query):

- Approved `integration/team`: `b0234aff92eda0635b6b2d4e22fcf72e9fbba3ba`.
- PR #15 head: `7708dbdf122fac03014faa9bb687788dd271578c` (fast-forward from the approved base).
- A's specific allowlist commit: `513fb5931404baa1404ce7f681119491dcaf2740`, integrated by cherry-pick with provenance at `ba38c17e337d715700a0512b8b808ac856781297`.

The cherry-pick required reconciliation of `docs/PROGRESS_A.md`, the patient enrollment Edge entry point and its unit tests. The older A branch lacked PR #13's displayed-consent-version comparison, stricter field validation and shared seven-argument RPC serialization. The candidate preserves all three, together with the new authenticated UUID allowlist. The two disposable Edge/SQL test fixtures pass explicitly authorized fictional IDs. No unrelated A branch commits, migration changes, dependency changes, or scanner implementation changes were introduced.

Module B's Appointments sidebar now links to `/app/patient/appointments`, matching the dashboard action and protected booking route, rather than the unavailable root-relative `/appointments`. A preview unit regression checks the link and the existing patient booking E2E test now enters the booking flow from the sidebar. No booking workflow changes.

## Local evidence

Node 24.24.0 / npm 11.21.3. Fresh lockfile install: `npm ci --prefer-offline --no-audit --no-fund` (344 packages, exit 0); `npm ls pdfjs-dist --depth=0` shows the required 6.5.438. No workaround or dependency revision.

| Command/check | Actual result |
| --- | --- |
| `npm run typecheck` | Exit 0 |
| `npm run lint` | Exit 1; six existing errors in unchanged scripts (five in `scripts/promote-hosted-migrations.mjs`, one in `scripts/rehearse-phase37.mjs`); left outside this change's scope |
| `git diff --name-only b0234aff -- '*.ts' '*.tsx' '*.mjs' \| xargs ./node_modules/.bin/eslint` | Exit 0; all changed code files |
| `npm test -- --maxWorkers=2 --testTimeout=30000` | Exit 0; 494/494 tests in 70 files, including 11 enrollment Edge tests and appointment sidebar regression |
| `npm run build` | Exit 0; Portal and Admin builds, artifact tests 4/4 |
| `node scripts/check-carelink-sites.mjs` | Exit 0; Portal 34 chunks / 0 foreign modules; Admin 8 chunks / 0 foreign modules |
| `node scripts/rehearse-promoted-migrations.mjs --phase38 --phase39 --phase39-d --promoted-deployment` | Disposable SQL reported 48 deployable files from 55 source inputs; 37 groups passed, 0 failed; RLS 41/41, doctor download gate false; wrapper exit 1 after counts because Windows-only `taskkill` cleanup is absent on Linux |
| `npm run test:e2e -- tests/e2e/module-c.spec.ts -g 'patient books a fixture slot' --workers=1` | Exit 1 at browser launch; test did not execute because Playwright Chromium executable missing |
| `npm run test:release` | Exit 1; 4 reported failures at browser launch for the same missing executable; no release browser assertions verified |
| Deno | Not installed in this environment; no native Deno run |
| `git diff --check b0234aff` | Passed |

An initial SQL invocation omitted the documented `--promoted-deployment` flag and stopped at duplicate relation creation. The corrected, documented invocation exercised the actual promotion ledger without reapplying migrations, including Edge-to-named-SQL registration, rollback, idempotency and policy publication. The Windows cleanup error remains an environment/runner issue, not a passing process exit. No published migration or rehearsal script has been edited.

## Current handoff

Use the [public signup handoff](../PUBLIC_PATIENT_SIGNUP_HANDOFF.md) for current prerequisites. Controlled UUID checks are server-only. Both email and matching phone must be confirmed for new patients. Keep registration closed while SMS is unavailable. The historical test counts above describe the earlier candidate.

# Controlled patient enrollment release review — 23 December 2026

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

## Remaining review and live acceptance

This is a local review candidate, not authorization to deploy. Before approving or promoting:

1. Codex/coordination: fetch current remote refs and PR #15, verify exact baseline and ancestry, confirm no newer changes, rerun the focused Playwright booking test, release checks and native Deno checks. Resolve or explicitly coordinate the existing six lint errors with the shared-script owner. Run the documented disposable SQL command on the supported Windows environment if clean process-exit evidence is required.
2. Zayan: compare the actual deployed patient enrollment Edge source with this candidate. A's reported deployment of the exact `513fb593` source is not identical to the reconciled handler: it predates the displayed consent-version checks and shared wire mapping. Verify the reconciled source, and arrange a separately authorized Edge promotion before enabling enrollment. Do not deploy the older source over the candidate. Verify both gate and allowlist states; no assumptions about hosted state from the bundle.
3. Zainab: privately provide the controlled test email and phone to Zayan, and complete actual email and phone confirmation only via the authorized Auth process. No credentials, OTPs, phone numbers, real identifiers or medical information in Git or handoffs. Do not fabricate verified Auth status or manually create a patient row/role.
4. Fatima/Zayan: after approval, coordinate the matching confirmed Auth UUID in the server `CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST` and frontend `VITE_B_CONTROLLED_PATIENT_ENROLLMENT_USER_ID`, keep `CARELINK_PATIENT_ENROLLMENT_ENABLED` false until an explicitly authorized controlled window. Verify blank/mismatched identities fail closed, current consent versions match, and use fictional clinical data only. Follow the existing controlled enrollment and staging checklist. Scanner provisioning and doctor enrollment remain separately gated.

No shared branch push, PR merge, hosted migration, account creation, hosted configuration change, deployment or gate activation was performed by this review. Existing team refs and user worktrees remain untouched.

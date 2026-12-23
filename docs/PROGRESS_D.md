# Ayesha · Module D · integration review

## Netlify preparation · integration/team 858e28f

Prepared two package-level Netlify configurations, a build guard and offline PDF acceptance test. See [acceptance record and Zayan handoff](NETLIFY_ACCEPTANCE_D.md). Local checks passed. Hosted origins, activation and deployment remain pending.

## Phase 3.9R-D hospital emergency dashboard correction

Isolated feature/phase39r-d-hospital-emergency from 14afe804255791cf4b310a8e3b43752a69c930c0.
Commit a59b68d brings in the exact A adapter from e9488ba09e34359134623fd1aed6a2f64a74d99e
and just its workspace wiring. When integrating with A, retain A's full
workspace exports and take the dashboard and tests from baac413.

Hospital Overview uses hospitalEmergencyUpdates.list and markRead for the
active user and hospital. Pages show only event type, time and read status.
A denial discards pages and stops polling. C booking and numeric controls
are unchanged. No migration or hosted activation. Delivery depends on A's
155600 migration and separate default-off database gate.

Local Admin rehearsal requires VITE_D_LOCAL_EMERGENCY_UPDATES=true and
the development Supabase URL http://127.0.0.1:54321. Run npm run test:setup
with d-emergency-updates.spec.ts and d-schedule.spec.ts. Intercepted Chromium
checks passed 2/2 with the flag on and the schedule check passed with it off.
TypeScript, lint, 397 Vitest tests, both builds, 4 artifact tests and 4 release
tests passed. Hosted authorization and delivery remain unverified.

## Phase 3.9R-D · read-only policy and dashboard safeguards

From 48f316b. Defaults stay unchanged. Added local A settings integration,
masked emergency response validation and role-specific count filtering.
Numeric edits and hospital emergency delivery remain disabled.
See [A handoff and verification](PHASE39R_D.md).

## Phase 3.9R-D follow-up · corrections verified on isolated A+D

D approves 154000. Rechecked A 9a1ccd6 with B's pinned registration fix.
36/36 disposable groups passed including reactivation and flag closure.
The D action type now allows only reviewed operations. Numeric runtime
enforcement and scoped emergency delivery remain pending. See the
[updated handoff and test results](PHASE39R_D.md).

## Phase 3.9R-D · published for review, release blocked

Replaced provisional operations with A challenge confirmation and nested history. Kept unsupported policy changes disabled. See [verification and SQL blockers](PHASE39R_D.md) for results and next steps.

## Phase 3.9D · ready for code review, live actions blocked

See [the A/C handoff](PHASE39_D.md). Evidence preview now supports keyboard
scrolling and enlarged documents and clears stale pages during navigation.
Rehearsal-only controls cover organization status, bounded numeric policies,
investigation history and closure, and scoped hospital booking updates.
Await A's services and C security review before activation.

Local results on feature/phase39-d

- TypeScript and ESLint passed. Vitest 362/362 including 83 focused src/test checks.
- Both production builds passed, 4/4 artifact and 4/4 release checks.
  Strict checker found zero foreign modules across 34 Portal and 7 Admin chunks.
- Chromium passed 11/11 mock admin and 9/9 intercepted setup scenarios.
  Separate fictional PDF checks at 320 and 1280 px covered zoom, paging and Escape.
- Disposable PostgreSQL passed 15/15 Phase 3.8 groups. Separate C snapshot
  passed 16/16 with Phase 3.9C enabled. C+D local tests passed 6/6 plus
  one temporary transport-to-UI acknowledgement and logout rehearsal.
  No hosted authentication, storage, notification delivery or privileged
  writes verified. No migration applied outside disposable databases.

## Phase 3.8R-D · D review ready, shared operations pending

Published reviewed 6a320e9 on feature/phase38-d. Added pending verification counts with direct queue links, a fresh case check before displaying transferred evidence, shorter-session expiry handling and denied-preview keyboard coverage. See PHASE38_D.md for the corrected migration range and outstanding A/C decisions.

Strict TypeScript and ESLint passed. Vitest 317 passed including 71 D also run separately. Local Chromium passed 32 mock, 7 intercepted and one additional intercepted denial test at 320px. Both builds, 4 artifact checks, 4 release checks and both unchanged strict checks passed with zero foreign modules. Local synthetic PDF page 2 rendered under the Admin CSP. Hosted signing, live delivery and live role revocation remain unverified. Tailwind warned about the nested booking SQL test dependencies.

With D source over each isolated A/C snapshot (3f53e5e and a6c3652), both strict checks and 5 focused tests passed per snapshot. Disposable PostgreSQL with the 3f53e5e additions passed 13 checks on 35 inputs, including booking contention, evidence authorization and doctor workplace identifiers. RLS enabled on 41/41 public tables. No merge, new migration, deployment or hosted service change.

## Phase 3.8D · Local review ready, release pending A/C

Branch feature/phase38-d from verified cf5c3f80766ebfcd2735238632df4009ba0bf8a0. Commits 596a3dd and 10a4bed implement doctor evidence viewing, audit and emergency filters, flag and organization directory improvements and mobile navigation. See PHASE38_D.md for the migration reservation, security assumptions and owner requests. No new migration. No hosted verification.

- Node 24, local Chromium. Clean offline dependency install with scripts disabled, strict types, ESLint, 316 Vitest (70 D separately), 32 mock and 7 intercepted browser tests passed. An initial direct import lint failure and an exact-label timeout were corrected and rerun. Use the shared queue adapter and select Verification by accessible combobox role.
- Both production builds, 4 artifact assertions, unchanged strict checks (34 Portal and 7 Admin chunks, zero foreign modules), 4 offline release checks passed. Tailwind warns about scanning nested booking test dependencies. Locally verified page 2 of a synthetic two-page PDF with the production worker and CSP. No live signed document retrieval.
- Disposable PostgreSQL 19 combined rehearsal passed 11 checks with 33 inputs and RLS on 41/41 public tables. Included D investigation note authorization and metadata checks and A evidence restrictions. Standalone C passed 33 groups including 500 slot races. No persistent hospital delivery verified.

## Phase 3.7D · Feature review ready, combined release blocked

Started from c0d8f79. Existing Escape and focus handling passed before changes. Added Main Admin keyboard coverage and Manrope assertions, applied shared heading typography, gated the D shell demo label and improved permission, audit and feed feedback. Reviewed loading, empty, error and denial states. No A auth, shared composition, C booking or checker changes.

Local checks passed strict TypeScript, lint, 264 Vitest (67 D also run separately), 11 mock D browser cases, 2 intercepted D browser cases, both builds, 2 stock artifact checks and 4 offline release checks. Both local production sign-ins showed no demo label or demo credentials. No hosted testing. Both strict gates failed. Portal contains Platform oversight via src/auth/SignIn.tsx and src/i18n/en.json. Admin includes data/supabase/chart-signals.ts via src/data/supabase/index.ts. No flagged D screen modules remain. Zayan to integrate site-specific resources and factories while preserving Portal chart protection.

P0 scheduling is locally verified with mock and intercepted traffic (see ROUTES_D.md). Security flags and investigation notes are wired but require live permission testing. Organization status, case-bound evidence and reauthenticated policy writes need A's approved interfaces. A/C own persistent hospital notifications. Repeat strict checks and browser tests on Zayan's combined candidate.

## Phase 3.6R-D continuation · Local review handoff · BLOCKED

Tested candidate 124eeddd84b99b3a0b8cc03b2dc4daf27818e011 includes the combined bb0cf4f baseline and D's local commits. No newer combined candidate or published A handoff was available. Published A still ends at 95cb1a5. See ROUTES_D.md for the questions to resolve before enabling evidence, policy writes, organization status or durable hospital notifications. The new SQL tests enforce a metadata allow-list in both verification queues. These checks cannot prove authorization for an unavailable file service. No evidence endpoint was assumed or called.

The intercepted scheduling case waited for the automatic refresh without a click, confirmed a doctor outcome removed the cancellation action, verified masking and cancellation, then checked that Hospital Admin cannot enter Main Admin verification. This is a foreground update, not background delivery.

Local Node 24 and Chromium results: strict types, lint, Vitest 264, both builds and 2 existing artifact checks passed. npm run test:team -- --candidate passed 265 Vitest including the extra fixture, 110 Node tests, strict types, A/C port and builds. Mock browser 29, intercepted setup 7 and release 4 passed. Disposable PostgreSQL passed D and A tests, 41/41 RLS and booking contention. No hosted verification.

The original strict checker is byte-identical to 295c2d7. Both gates still fail. The Portal contains Platform oversight. Administration contains data/supabase/chart-signals.ts and both revision and signal markers. Portal retains the complete chart signal implementation. A owns both remaining fixes. Re-run the checks on A's combined candidate before release.

## Phase 3.6R-D · Local only · BLOCKED

Baseline bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6 and previous local commit 295c2d7394fc2bc65b26c198d06b1060f6e9e266 preserved. Published A 95cb1a5 and C 39a44bc did not contain new interface or ownership approvals. Integration questions are in ROUTES_D.md. No shared authentication or data composition edits.

D separated route imports at each app entry (f270dc5), retained existing guards, fixed disappearing review confirmations, added queue retries, directory filtering and a non-editable policy status page (d3389d1). No evidence, policy or organization status mutations were invented. The new remote-outcome test simulates C metadata and verifies refresh feedback, masking and cancellation. A second intercepted case checks verification, failed and successful suspension confirmation, reactivation and laboratory assignment. No persistent delivery or hosted verification claimed.

Local npm run check passed types, ESLint, 264 Vitest tests, independent builds and two existing artifact tests. Chromium mock e2e passed 29 including 10 D cases and the 320px keyboard scenario. Intercepted setup passed 7. Release checks passed 4. No SQL changes or new database run.

Unchanged node scripts/check-carelink-sites.mjs failed both site assertions. Portal has zero flagged modules but shared SignIn still includes Platform oversight. Admin dropped from 41 flagged modules to one, data/supabase/chart-signals.ts. A must separate the shared sign-in resources and chart adapter factory or authorize the scoped edits. Repeat both gates and browser tests after coordination. No merge, push or deployment.

## Phase 3.6D · Local build · BLOCKED

Fast-forwarded clean feature/admin-portals from 2031947 to verified integration/team bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6. No conflicts. Local commits 2c2ec14 and b078af3. No push, deployment, hosted data change, shared auth edit, contract edit or migration change.

- The live and mock hospital routes now use C's hospitalSchedule for verified doctor slots, masked bookings, edits, deletion, cancellation with a required reason, counts and a scoped on-screen refresh notice. See ROUTES_D.md for timing and tenancy. Demo sign-ins do not synchronize between websites.
- Added verification category filtering, organization links, action feedback, directory retry and denial handling. Existing A APIs handle personal suspension with password confirmation, reactivation and staff assignment. Emergency activity remains masked. Improved mobile navigation focus, Escape and table scrolling.
- Strict isolation remains blocked. D's live dashboard and emergency subscription are gated out of Portal. node scripts/check-carelink-sites.mjs failed both builds under the stricter criteria. Portal has zero flagged modules but still includes shared sign-in text “Platform oversight”. Admin has 41 flagged modules plus chart markers and patient UI text. These are compiled code findings. Guard tests and local RLS checks passed. Agree ownership with Zayan before changing mountAccess, auth translations or Supabase composition. Split by build site, retain A's guards and C's hospital adapter. Do not weaken the regression check.
- A/C need an authorized hospital event for background notification and agreement on refresh costs. A needs to provide scoped professional evidence preview with C, organization status operations, settings read and action-bound password reauthentication. The Module D updatePlatformSetting contract is pending. No matching deployed implementation was tested. Do not reuse suspension proof or invent policy keys. Confirm policy enforcement with A and upload limits with B. B should verify patient appointment and lab handoffs. Keep P1/P2 and AI gated.

### Evidence on local code b078af3

Node 24, Linux, Chromium, fictional data. npm ci --offline and npm ls passed. npm run check passed strict TypeScript, ESLint, 264 Vitest tests, both builds and 2 existing artifact tests. Focused src/test plus hospital-schedule and module-c-adapter passed 81 tests, a subset. npm run test:team -- --candidate passed 265 Vitest including the extra patient fixture, 110 Node, A/C port and builds. npm run test:release passed 4 offline cases.

Playwright with local mock Vite servers passed 28 cases including 9 D journeys. npm run test:setup -- --workers=1 passed 6 intercepted cases including schedule cancellation, masking and refreshed counts. Initial development runs found an unused import, lint globals and an ambiguous test time locator. Fixed and reran. Only the two stricter site gates remain red.

Disposable PostgreSQL 16.16 passed 33 C groups including 500 competing schedule pairs. Combined local rehearsal applied 24 ordered migrations and the four C drafts in place. A/D assertions, 41/41 public tables with RLS and booking contention passed. Auth, storage metadata and scheduler were simulated. No hosted Supabase, Realtime latency, Netlify or cross-device delivery sign-off.

## Phase 3.2 — A+D ready for review

Started at d3e06a7c7491812362791f96f975a6eb9d16a81f. Merge a867f74 brought approved integration/team 4a858620ea3cb716d5fff9fad1a8208b044dc6bc into feature/admin-portals. The only conflict was src/data/mock/index.ts. A's composer already passes both D arguments and owns session-bound B and the single C store. Kept it intact. src/data/index.ts combined both export sets automatically. Preserved D's admin-only Supabase adapter, frozen contracts and migration versions.

ad3c80e wires the 13 portal routes into the existing shell. Registration and protected screens have pending states until B and C arrive. A's authentication, session management and RequireRole remain intact. Landing, administration switching, hospital and main admin route restrictions and private metadata were checked with mock browser journeys.

- npm ci and npm ls --depth=0 passed. Strict TypeScript, ESLint, 114 Vitest tests including 66 D tests, 21 Playwright tests, both production builds, two build assertions and four offline release checks passed. Verified both SPA redirects and generated Netlify headers.
- Local PGlite with pgcrypto and btree_gist ran bootstrap and ordered A+D migrations. d_admin, a_enrollment, a_trusted_enrollment, a_security, a_jobs and a_seed completed. Job installation and fictional seed ran twice. Auth, job dispatch and external services were simulated. C-dependent SQL paths remain for the combined candidate.
- A separate snapshot with C e175b62 passed TypeScript and 15 adapter tests including D slot creation. No B/C implementation was copied into this branch.
- A should review route placement and retain trusted enrollment gates. B supplies patient and lab mounts. C supplies doctor, booking, scoped hospital schedules and clinical providers. See [routing handoff](ROUTES_D.md) and [Netlify checklist](DEPLOYMENT_D.md). Repeat integrated checks after the remaining PRs. No deployment or hosted migration.

## Phase 2.6 — ready for Module D review

Started from 0302766 on feature/admin-portals. Fetched A 417651d, B dfcb539 and C b17ef5a. Previous phases below are historical. A has corrected the private enrollment call. No changes to auth, contracts, the shared composer, migrations, hosted data or deployments.

- cdc4324 adds 13 injectable portal routes with role checks and loading feedback. c46a266 connects both admin shells to A's switch and sign-out operations, makes the mobile sidebar scrollable, supports Escape, confines the demo label to mock mode and validates scheduling eligibility and future times.
- Standalone strict TypeScript and ESLint passed. 110 Vitest tests passed including 66 D tests. 20 mock Chromium tests passed including mobile sign-out on role change and clinic approval. Auth tests cover suspended accounts and approved, unapproved and unauthorized workplaces. No live workplace selector was added.
- Both production builds, two build assertions and four offline release tests passed. Verified both generated SPA fallbacks and four security headers against [deployment instructions](DEPLOYMENT_D.md). Hosted settings were not inspected.
- [Routing handoff](ROUTES_D.md) records isolated combined strict TypeScript, 21 Chromium visits and one D/C adapter test. Doctor data used synthetic props. Clinical and emergency checks covered restricted states only. Standalone D does not mount absent B or C modules.
- Disposable PGlite passed D admin and A enrollment SQL tests. C appointments initially lacked btree_gist in the local harness. Enabled the bundled extension there and reran with pgcrypto, A and D migrations, C appointments and both SQL tests successfully. No changes to shared SQL.
- Next review the combined mounts with A, B and C. Remaining work requires trusted registration staging, scoped clinical and workplace providers, B/C integrated screens and masked hospital listing APIs for existing bookings. Keep Phase 3 and deployment on hold.

## Phase 2.5 — ready for Module D review

Started on feature/admin-portals at 6337043. Reviewed A d9e54f7, B dfcb539 and C eb65b10 without merging. No changes to auth, shared contracts, mock composition or hosted services. Phase 2 history below predates the push.

- 585844e adds doctor ID and department to the scoped affiliation queue in the unapplied D migration, keeps enrollment private, and strengthens SQL assertions. Admin changes cover decision context, stale queue and emergency results on errors, account action eligibility, responsive wrapping and review feedback.
- Hospital schedules prepare slot creation using Karachi input and UTC payloads for verified approved affiliates. C's placeholder keeps creation unavailable on this branch. C must supply booking integration and scoped list operations for existing slots, masked bookings, editing, deletion and cancellation.
- Strict TypeScript, ESLint, 93 Vitest tests including 49 D tests, both production builds, two asset/header checks, 18 mock Playwright tests and four offline release checks passed. Slot writes used a local test double. Local PGlite bootstrap, migrations and d_admin.sql passed, including hospital eligibility, queue fields, notification scope and denial of privileges.
- The unmodified A registration rehearsal failed with AFFILIATION_UNAVAILABLE. Repeating with only the two private schema references corrected outside Git passed. A must update both calls, coordinate verification evidence access, and compose the shared adapters. B and C routes await integrated providers. Nine isolated export and path matches passed. No full combined browser run or hosted SQL validation.
- See [route and helper handoff](ROUTES_D.md) and [deployment instructions](DEPLOYMENT_D.md). Keep P1/P2 gated. Next step is team review and combined testing after the initial PRs.

## Phase 2 first pass

The approved integration/team baseline `1e1314d0d537f126305fc4802bdd247843ae03fb` was already in
`feature/admin-portals`. No merge needed. Phase 2 changes are local only. Mock mode remains enabled.
No shared database changes, auth edits, frozen contract edits, or B/C component imports.

- `d14c51b` moves the D migration to 20261219120500 and adds the private pending
  affiliation helper for review. The helper is not wired to registration. A must validate
  the trusted caller, doctor record ID and execution order before integration.
- `bbd3e53` isolates dashboard query state by session context, checks admin scope, removes
  emergency reasons and clinical categories from mock data, gates demo actions and connects
  all eight affiliation and clinic methods to session-aware mock workflows.
- [Route and component handoff](ROUTES_D.md) covers A, B and C. The existing role route
  slots stay reserved until those components reach integration/team. C booking and A's
  trusted registration call remain outstanding. Clinic info resubmission needs agreement.
- Strict TypeScript, ESLint, 90 Vitest tests (including 46 D tests), both production builds
  and two asset/header checks passed. Disposable PGlite with pgcrypto ran the bootstrap,
  the migrations available on this branch and d_admin.sql successfully. This includes
  helper privileges, pending status, duplicate handling, validation, auditing and recipients.
  No combined team database or hosted Supabase validation was performed here.
- All 18 mock browser tests passed, including /signin navigation, both admin route denials
  and masked emergency details. One rerun stopped before tests due to a stale Vite process
  lock. After confirming the old process had exited, both servers were restarted for the
  successful full run. Four offline release guard checks passed.
- Next step is team review of the helper and mock composer. Wait for authorization before
  publishing, applying migrations or starting Phase 3.

## Run the fictional demonstration

Use Node 24 and npm 11. Run `npm ci` and start `npm run dev:portal` and
`npm run dev:admin` in separate terminals. Development defaults to mock mode.
The portal serves the landing page at /, public sign-in at /signin and the development gallery at /ui/gallery.
The separate Administration site starts at staff sign-in. Use demo details only.

1. Sign in as Hospital admin. Review Dr. Noor Aziz under Doctor affiliations and approve.
   Confirm the row changes. Open Schedules and bookings for the fictional calendar.
2. Sign out, select CareLink Admin and sign in. Open Verification queue and approve
   Dr. Adeel Abbas. The licence decision does not grant a hospital affiliation.
3. In Audit and emergency review, open Demo tools. Test Log Integrity affects only the
   sample log. Reset it, simulate an emergency and check the alert and masked identifier.
4. The demo state is local to the loaded page. Reloading resets changes.
   Do not present it as cross-device or live Supabase evidence.

## Implementation

- de44330 adds the landing page, shared styles, controls, masking, formatting and gallery.
- 3fab6d0 adds the eight affiliation and clinic RPCs from PRD page 23, private projections,
  role-scoped queues and directories, investigation notes and a restricted emergency refresh signal.
- 88031d1 integrates both dashboards with the shared session and role guards, adds mock journeys
  and connects separate live screens to the shared API. Shared contracts and A migrations are unchanged.
- Live account suspension calls A's confirmation helper. Organisation provisioning uses A's existing-account RPC.
  The live audit page subscribes to refresh signals and polls every five seconds. Only the authenticated
  metadata API returns masked emergency rows. Demo integrity controls stay out of production.

## Previous checks before Phase 2

- Original standalone harness after npm install, 38 tests passed.
- npm run check passed, including strict TypeScript, ESLint, 84 Vitest tests and both
  builds with two production asset and header checks.
- npm run test:release passed all four offline sign-in guard checks using system Chromium.
- Playwright with system Chromium and both mock Vite sites, 17 passed. Selected pages
  checked for horizontal overflow at 1280, 1024, 768 and 390 pixels.
- Disposable PGlite PostgreSQL with pgcrypto ran supabase/tests/local_bootstrap.sql,
  all migrations in order, then supabase/tests/d_admin.sql. All completed. The test
  uses fictional sessions, checks duplicate requests, hospital isolation, clinic transitions,
  log integrity and signal permissions, then rolls back. Never run the bootstrap on hosted Supabase.

## Review and dependencies before release

- Confirm with A and C that accepting a hospital invitation approves the affiliation.
  Doctor privileges still require separate checks. Clinic applications require payload.name.
  Confirm re-submission after a clinic information request and the approved evidence fields.
- Review D's d_dashboard, d_directory and refresh subscription helpers for inclusion in
  the shared API. DApi in src/data/d-types.ts is a dashboard mock interface only.
- C's booking adapter on this base is pending. The live schedules view and appointment
  totals need the scoped slot listing and management contract. No direct table reads.
- A needs to confirm the secure verification document preview and password re-entry
  contract for policy edits. Organisation suspension and reactivation need an authorised
  organisation API. No client-side substitute is enabled. Deferred items include
  assisted registration, lookups and disputes.
- Before release, verify the migration, notification delivery, Realtime and account changes
  on an approved isolated Supabase project. Test with B and C, rehearse the seeded demo
  and verify both Netlify sites. No hosted credentials were available in this workspace.

## Protected policy publication — PR #12, companion to #11

On feature/admin-policy-publication, implementation 189f1ac uses the approved inputs from da84626. Review #11 first. Main Admin → Policies verifies the text digest before submission and the exact version and digest after confirmation. Use a separate password confirmation for each version. After each operation check policy.version_changed in Audit and emergency review. If interrupted, reload and reconcile audit history before proceeding. Stop on conflicts. Keep enrollment closed.

Local checks passed for TypeScript, changed-file lint, 87 D tests, both production builds, both strict isolation checks, 4 build assertions, 4 release checks and 4 Netlify checks including intercepted Chromium publication. PR #11 disposable PostgreSQL passed 37 groups with Linux cleanup substituted in a temporary copy. Full Vitest passed 480/482. Both failures reproduced on 33862b6 in patient account-export and patient-mock. Full lint has 7 existing migration script errors. No hosted publication. A and B still need staging password, audit and enrollment context checks.

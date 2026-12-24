# Module B progress

## General public patient signup | 2026-12-24

- Isolated work on `feature/public-patient-signup` from `integration/team` at
  `efd1ecaf0451da52966c6ac841b171ff1a6561f4`, then rebased onto Zayan's
  merged PR #22 at `feeb7aa17a6de2a02091192a8dd140e75c7b859b`. Kept
  scanner-only PR #23 separate and preserved the doctor recovery adapter.
- Replaced the one-UUID Portal/Edge admission restriction with a general adult
  Auth signup continuation. The public Edge gate and Portal build gate remain
  default-off. Following Zayan's review, the controlled server gate now admits
  only its explicit UUID allowlist, while a separate default-off public gate
  is required for general identities.
- Added a forward B migration requiring the submitted phone to match a
  confirmed Auth phone within the registration transaction. Existing identical
  request receipts remain retrievable. SQL regression coverage now asserts an
  unconfirmed phone creates no profile, patient or patient role and retries
  return the existing receipt.
- Added email/password signup with a required native email-confirmation link,
  confirmed-phone OTP, current consent capture and the existing atomic B
  enrollment transaction. No patient role is assigned during Auth signup or
  contact verification; password never enters the enrollment payload.
- Updated Edge/adapter/UI regression tests for new confirmed identities,
  wrong/unconfirmed contacts, callbacks, OTP failure, gate-off behavior,
  consent and enrollment handoff.
- Verification on this branch: focused enrollment/continuation/UI tests passed
  42/42; full Vitest passed 510/510; Deno Edge tests passed 6/6; TypeScript,
  changed-file ESLint, `git diff --check`, and both builds passed. The build
  retained the existing Tailwind content-pattern warning.
- Manual hosted acceptance still requires authorized Supabase email/phone
  provider configuration and real delivery tests. See
  `docs/PUBLIC_PATIENT_SIGNUP_HANDOFF.md` for exact settings and scanner
  infrastructure requirements. No hosted settings or deployment changed.
- Zayan was asked in PR #22 to coordinate the shared A enrollment boundary;
  response pending at the time of this progress update.

## Isolated review: obsolete registration overload | 2026-12-24

- On local branch `review/remove-obsolete-registration-overload`, prepared an
  additive migration to drop only
  `public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)`. The active
  seven-argument function is guarded as a prerequisite and is not replaced.
- Proposed migration version `20261224000100` follows the candidate's latest
  migration `20261223100100`. Timestamp coordination with Zayan is still
  pending because no teammate messaging channel is available in this session;
  confirm the version before integrating the migration.
- Catalog preflight in disposable PostgreSQL found the obsolete overload had
  no execute grant for anon, authenticated, or service_role and no `pg_depend`
  dependents. The application Edge caller uses the seven-argument signature;
  remaining four-argument references are historical migration text or
  absence checks. The `DROP FUNCTION` has no `CASCADE`.
- Updated the B enrollment SQL regression to assert the obsolete signature is
  absent and added a post-migration test for the active signature, SECURITY
  DEFINER setting, role grants, and overload count.
- Disposable PostgreSQL 19 rehearsal applied 49 deployable migrations from 55
  inputs; 39 groups passed and 0 failed. It verified the active function's
  `pg_get_functiondef` hash was identical before/after removal, registration
  retries, consent rejection, forced rollback, and all release suites. RLS was
  41/41 and the doctor-download gate stayed off. The exact hosted SQLSTATE
  22P02 lint invocation was not available locally; the reported obsolete
  overload is absent after the correction.
- Enrollment remains disabled. No hosted database, migration, or deployment
  was touched.

## Controlled fictional enrollment frontend preparation | 2026-12-23

- Added a fail-closed Portal UI admission allowlist keyed to one confirmed Auth
  UUID (`VITE_B_CONTROLLED_PATIENT_ENROLLMENT_USER_ID`). It is blank by
  default, requires both email and phone confirmation, and admits no other
  account. The continuation adapter rechecks the same UUID against the
  confirmed Auth identity before invoking the Edge function. This is only a
  client restriction; it does not enable or replace
  A's server-side gate. Do not configure the UUID until Zayan confirms the
  restricted hosted prerequisites. The Edge flag remains disabled.
- A `CONSENT_POLICY_CHANGED` response now clears all three consent selections
  and the stable request UUID, then tells the patient to refresh and review the
  currently published policies. No identity or registration fields are erased.
- Added unit coverage for exact allowlist matching, unconfirmed/wrong identities
  and stale-consent reset. Awaiting Zayan's provisioning confirmation and
  server-side restricted enrollment plan before any hosted activation.
- Verification on the focused activation branch from current integration:
  strict TypeScript passed; changed-file ESLint passed; focused enrollment/gate
  tests passed 22/22; full Vitest passed 490/490; both production builds passed
  with isolation tests 4/4. An earlier concurrent run timed out once in the
  unrelated `patient/ai-preview` test; that file passed 2/2 alone and the final
  full run passed cleanly. The allowlist remains unset and no hosted request or
  server gate change was made.

## Phase 3.9R-B | Consent v3 and final patient test corrections | 2026-12-23

- Reviewed the verified `CareLink-Patient-Handoff.bundle` at
  `da84626827ed352be7e0e3f999e1eedf7c564d0c` against the current
  `integration/team` tip `812c8ed` (PR #11 is merged). It adds the exact Terms v2, Privacy v3
  and Emergency v1 texts, publication hashes, and a disposable Main Admin
  policy publication test. The three document hashes match the manifest. No
  Module B incompatibility was found in that publication package.
- Implemented the coordinated A/B consent-version contract in the isolated
  Module B review branch. `AdultPatientEnrollment` now carries the exact
  `{terms, privacy, emergency}` tuple displayed in the Portal. The adapter
  validates shape and forwards it; A's Edge allowlists the field, reads the
  authoritative policy snapshot, rejects a stale displayed tuple with
  `CONSENT_POLICY_CHANGED`, and forwards only the authoritative matching tuple
  to B SQL. B's existing transaction rechecks the same versions under its
  policy guard, so a publication race after the Edge read still rolls back.
  The identity fingerprint, confirmed Auth checks, rate limit and request UUID
  idempotency behavior remain intact. No migration change is needed.
- Added the exact approved documents to the Portal registration view with
  three independent unchecked consent controls. Live mode collects no email,
  password, identity or profile information while enrollment is gated. The
  existing confirmed Auth continuation remains the live path; the mock path
  retains its explicitly fictional credential fields and records the approved
  policy versions. The registration request UUID is retained for an identical
  retry and cleared when any payload field changes; a focused test covers
  both cases. CNIC/passport and both
  phone fields are validated against the current server contract; live phone
  must use E.164 and match confirmed Auth.
- Investigated Ayesha's two patient test failures. Both were caused by the
  fixed 16–18 December fictional reports crossing the correct seven-day
  expiry boundary on 23 December. Mock expiry was not weakened; the two tests
  now freeze time at the fixture date. The patient suite passes 114/114.
- Verification on isolated branch `feature/patient-consent-v3`: strict
  TypeScript passed; full Vitest passed 482/482 across 70 files; Portal and
  Administration builds passed; production isolation passed 4/4; the focused
  Module B Chrome browser suite passed 2/2 using prestarted servers on 5187
  and 5188; changed-file ESLint and `git diff --check` passed.
- Full `npm.cmd run lint` reports six existing unrelated errors: five in
  `scripts/promote-hosted-migrations.mjs` and one in
  `scripts/rehearse-phase37.mjs`. ESLint passes on every changed source and
  test file. The separate Deno check is unavailable because Deno is not
  installed.
- The disposable promoted migration rehearsal passed: 48 deployable
  migrations applied from 55 source inputs, with 37 SQL, Edge, and RLS groups
  passing. The rehearsal ran against local disposable PostgreSQL only. Hosted
  report lifecycle tests await Zayan's patient Auth/profile provisioning.
  Live enrollment, AI and all hosted writes remain disabled.

### Review and activation gates

Zayan must review A-owned continuation and Edge changes in the coordinated
PR. Keep live enrollment closed until formal acceptance and disposable SQL
verification. The corrected client/Edge tests cover stale/malformed versions
and B SQL rejection after the Edge snapshot. Ayesha's Main Admin publication
remains confirmed and audited; no hosted policy or enrollment changes are made.

## Phase 3.9B | Adult transaction and emergency reads | 2026-12-22

- Started `feature/phase39-b` from approved combined baseline
  `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`. A's latest fetched
  `feature/core-security` still contains the patient enrollment proposal but
  no `a-patient-enrollment` Edge Function or `a_complete_patient_enrollment`
  transaction. B therefore implemented the proposal's owner-only transaction
  without enabling the live signup path.
- Added reserved B migration `20261222151000_b_patient_enrollment_emergency_reads.sql`.
  Its service-role-only `b_complete_patient_registration(uuid,bytea,jsonb,jsonb)`
  rejects minor dates and raw identity fields, checks confirmed Auth email and
  phone plus exact E.164 phone match, creates profile/patient/B detail/health
  rows and three versioned consents atomically, returns the same result on an
  exact same-owner retry, and uses a generic duplicate error. The A service
  must still establish the trusted bearer boundary and role assignment.
- Added authenticated B emergency projection and detail RPCs. Both call A's
  `a_emergency_state()`; summary scope cannot read records, shared scope reads
  shared active records, and private scope additionally rechecks the exact
  stored category with `has_private_emergency_access()` on every list/detail
  read. Appointment sessions are denied. Detail reads are audited. No storage
  path or signed URL is returned.
- Added `createSupabaseBEmergencyReads()` for Fatima's existing
  `createSharedEmergencyPort`, plus the exact SQL/Edge wiring checklist in
  `docs/PHASE39B_HANDOFF.md`. Integration still needs Fatima's DTO adjustment:
  C seeds its emergency view with the pre-open opaque scan reference, while A's
  open response and B's read use the authorized patient UUID as `patientRef`.
  A's CareLink-ID identity resolver is also still a dependency.
- Existing lab, quarantine, patient visibility and report transport code was
  left unchanged. Full Vitest includes those regression suites. Standalone
  doctor/booking suite passed 126/126; those cover mock/adapter behavior, not
  live notification delivery.
- `npm.cmd run check` passed: TypeScript, lint, 351 Vitest tests, both builds,
  and 4/4 build isolation checks. The new focused B emergency adapter tests
  passed 3/3. Standalone doctor/booking tests passed 126/126. Playwright on
  isolated ports launched both Module B cases but stalled before outcomes and
  was interrupted. Disposable SQL rehearsal could not initialize embedded
  PostgreSQL (`uv_os_get_passwd: ENOMEM`); B migration SQL remains unverified.
  Deno and `psql` are unavailable. No hosted Supabase was contacted.
- Still blocked: Zayan's live patient-enrollment Edge/transaction orchestration
  and role creation; Fatima's emergency session-reference DTO wiring and A's
  patient-ID identity resolver. Minor/guardian registration and unverified
  doctor downloads remain disabled.

## Phase 3.8R-B | Patient access history integration | 2026-12-22

- Integrated A's focused Phase 3.8 activity service commit `83eff0d` as
  local commit `2d1ea8e`. It adds the Portal-only `a_get_my_access_activity()`
  adapter and proposed migration `20261222141000_a_patient_access_activity.sql`;
  no client patient ID or direct audit-table read is used. Its handoff and SQL
  test are included for A/Zayan's disposable verification.
- The patient overview now reads through `api.patient.getAccessActivity()`
  and displays the same server-authorized history as the activity page. Lookup,
  appointment and emergency labels remain distinct. Both screens keep service
  errors visible instead of treating failures as an empty history. Labels and
  CSV explain that counts are audited record-detail reads, not proof of time
  spent or bytes viewed. Existing session-replacement query clearing remains
  in A's `SessionProvider`.
- Lab report decisions still go through authenticated `b-lab-decision`; its
  accept path retains storage orchestration. Lab and imaging are existing
  `RecordType` values and the submission adapter/SQL accepts both. No clinical
  DTO or report transport change was needed. Doctor attachment downloads remain
  gated off.
- Appointment navigation remains the existing C booking workspace. The
  standalone booking suite passed 30/30. These are mock/service contract tests;
  live notification delivery remains unverified.
- Adult patient enrollment remains blocked pending A/Zayan confirmation of
  adult age semantics, exact normalized identity and confirmed Auth boundary,
  emergency-contact payload, authoritative consent-version names, and the
  transaction/retry contract. The existing proposal names
  `b_complete_patient_registration(uuid,bytea,jsonb,jsonb)` but is not approved
  for an enabled live path. Minor/guardian registration remains disabled.
  B's reserved migration range is `20261222142000`–`20261222142959`.
- Verification after integration: typecheck passed; lint passed; Vitest passed
  326/326 across 46 files; both Portal/Admin builds and 4/4 build-isolation
  checks passed; booking Node tests passed 30/30. The browser test first hit
  occupied 5173, then used isolated ports; Chrome completed the first case but
  the second case stopped producing output and was interrupted. The default
  Playwright Chromium executable is absent. Disposable PostgreSQL could not
  initialize (`uv_os_get_passwd: ENOMEM`); SQL was not verified. Deno runtime
  verification was not run. No hosted Supabase was contacted.
- Runtime material for Zayan: A SQL migration/test are
  `supabase/migrations/20261222141000_a_patient_access_activity.sql` and
  `supabase/tests/a_patient_access_activity.sql`; B report decision transport
  is `supabase/functions/b-lab-decision/index.ts` plus
  `supabase/functions/b-lab-decision/storage-orchestration.ts`, reached from
  `src/data/supabase/b.ts`. Verify both SQL and Edge behavior in disposable/local
  tooling only.

## Phase 3.8B | Clean-baseline follow-up | 2026-12-22

- Started `feature/phase38-b` from the verified combined baseline
  `cf5c3f80766ebfcd2735238632df4009ba0bf8a0`; Module B's
  `29791ea7bd5a7724f444b536ce2492aa1d374f86` is an ancestor and was preserved.
- Routed live patient report acceptance and rejection through the authenticated
  `b-lab-decision` Edge Function. Acceptance must use its storage orchestrator;
  the direct patient RPC deliberately rejects acceptance. Added adapter tests for
  both decision paths.
- Patient enrollment remains gated pending Fatima/A approval of the shared
  authenticated registration fields and consent versions. Patient access history
  remains pending because no authorized A activity service is present in this
  baseline. Appointment behavior is covered by C booking tests using mock data;
  live notification delivery remains unverified.
- TypeScript, ESLint, Vitest (314 tests), Node booking tests (30), production
  Portal/Admin builds, build isolation, and `git diff --check` passed. Browser
  tests could not start because port 5173 was occupied. PostgreSQL and Deno are
  unavailable, so SQL/runtime verification was not performed.
- Doctor attachment downloads remain disabled by the default-off A gate. No
  migration, hosted setting, or deployment was changed.

## Phase 3.7B | Targeted report-download corrections | 2026-12-22

- Working from candidate `ae4a58ce7aebaae3e7cc6b84ca5da70843b563dc` on
  `fix/phase37-b-report-download`. The pre-existing RPC reference and Phase
  3.6R review updates were committed separately as `c56a7066cdd42d8e89c0e24bfe575b1c3ea73c43`.
- Corrected B SQL test fixture insertion with explicit column names and aligned
  the one-use ticket field with the attachment fields. Removed test-role
  SELECT/UPDATE grants on the temporary fixture table. Fixture setup and
  private table/path mutations run as the test owner; API calls remain under
  `authenticated` or `service_role` as intended. Authorization-denial tests
  now catch SQLSTATE 42501 (`insufficient_privilege`) and verify the expected
  generic denial where needed.
- Deno body reconstruction in `b-external-upload` and `b-lab-submit` now passes
  an `ArrayBuffer` to `Request` while retaining byte-counted request limits and
  existing report validation.
- The download handler still uses the response-time + TTL + skew upper bound
  to reject a URL that could exceed authorization. It reports a separate
  conservative expiry based on signing start + TTL - skew, so the rejection
  allowance is not shown to the patient as extra usable time.
- Bucket mapping reviewed for Zayan: external patient uploads write to
  `b-private-reports` and retain that attachment bucket; lab uploads begin in
  `quarantine`, and accepted attachments move to `medical-files`. The current
  patient signer scope supports all three states. No shared migration was
  changed; Zayan owns any migration correction if his disposable run finds a
  mismatch.
- Added `PHASE37B_P0_READINESS.md` against PRD v6 F2–F4 and Section 7.2. Live
  registration remains blocked on A enrollment/identity, access activity and
  health card/emergency API paths depend on A, and doctor downloads remain
  disabled. The matrix records Zayan’s independent verification separately
  from checks run in this checkout.
- Checks run after code changes: report-download Vitest **12/12**; full Vitest
  **290/290 across 40 files**; strict TypeScript; ESLint; doctor Node tests
  **84/84**; Portal production build; `git diff --check`. Local PostgreSQL and
  Deno executables are unavailable, so this checkout did not rerun SQL or Deno.

## Phase 3.6R-B | Security candidate compatibility review | 2026-12-22

- Candidate reviewed: `ae4a58ce7aebaae3e7cc6b84ca5da70843b563dc`; Module B
  baseline: `29791ea7bd5a7724f444b536ce2492aa1d374f86`. This entry records
  the isolated candidate review and does not change `feature/patient-lab`.
- The patient adapter remains compatible: `getSignedFileUrl(attachmentId)`
  calls `b-report-download` with `{ attachmentId }`. Source review confirms
  patient-owned active reports, patient-uploaded reports, accepted lab reports,
  and unexpired pending-inbox attachments are authorized through one-use
  tickets. Declined, expired, cancelled, and purged submissions are denied by
  the current authorization predicates. Browser RPCs do not return Storage
  paths or bucket names.
- Verified locally in the candidate: `npm.cmd run typecheck`,
  `npm.cmd run lint`, `npm.cmd test` (40 files, 290 tests),
  `npm.cmd run build:portal`, and
  `node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts`
  (84 tests, including the concrete doctor transport tests).
- `npm.cmd exec vitest -- run tests/backend/b-report-download.test.ts
  tests/backend/b-supabase.test.ts src/areas/doctor/tests/report-file-transport.test.ts`
  passed 31 tests in two included files. Vitest excludes the doctor Node test
  files; those were run with the Node command above. A direct Node run of
  `tests/backend/b-report-download.test.ts` failed to resolve its extensionless
  import; its Vitest run passed.
- `npm.cmd run test:e2e -- tests/e2e/module-b.spec.ts` was blocked before test
  execution because the configured `127.0.0.1:5173` port was reported in use.
  PostgreSQL, Deno, Docker, and Supabase CLI were unavailable. No SQL, migration,
  Edge runtime, or concurrency test was run; no hosted service was contacted.
- Live patient registration remains pending behind A's approved enrollment
  and identity service. Patient access-activity API remains pending. Health-card
  issuance and emergency access depend on A's token/session authorization APIs.
  These dependencies are not replaced with mock or fabricated live behavior.
- Doctor report downloads remain disabled until Zayan's independent disposable
  PostgreSQL, concurrent consume/confirm, and Deno verification passes. No
  database setting or deployment flag was changed.

## Phase 3.6B | Build start | 2026-12-22

- Fetched `origin`. The clean `feature/patient-lab` worktree at `b02873e`
  was fast-forwarded to its remote B tip `f97d093`, then normally integrated
  with the approved `integration/team` baseline `bb0cf4f`. The approved
  baseline already contained the remote B tip, so no B change was lost.
- Initial integrated verification passed: strict TypeScript, ESLint, and
  Vitest (263 tests in 36 files).
- Added unapplied B migration `20261219122700_b_doctor_report_files.sql`.
  It proposes a server-derived appointment-scoped attachment metadata RPC
  and extends the existing signed-file location helper for eligible shared
  doctor reports. It does not grant direct table or bucket access.
- Added `PHASE36B_REPORT_FILES_HANDOFF.md` for A/C review. The live doctor
  file route remains gated until A confirms context/expiry and C accepts the
  metadata response. Signed URLs cannot revoke bytes already downloaded and
  may remain valid through their short expiry.
- Live patient registration and guardian linking remain gated on A's trusted
  identity/account contract. Emergency private-category file access remains
  gated on a distinct A authorization scope and audit contract. Do not invent
  shared API signatures or enable either operation.
- Patient downloads retain 300 seconds. Doctor downloads are capped at 60
  seconds and bounded by the remaining appointment authorization; the Edge
  Function withholds the URL if the session budget is insufficient after
  signing/audit. The existing patient-owned and pending-inbox paths must be
  retained by SQL validation. No disposable PostgreSQL tool is present in
  this environment, so migration execution and RLS/role tests need the
  combined disposable harness. No hosted service was contacted.
- Contract check against C's `ReportAttachmentTransport`: the proposed
  metadata keys match `patientId`, `sessionId`, `workplaceId`, `recordId`,
  `expiresAt`, and `files[{id,name,mime,size}]`. The existing C consumer
  already bounds URL lifetime and rechecks metadata after downloading bytes.
  The proposed B Edge flow now audits `file.url_issued` after signing and
  reauthorizes before returning the URL.
- Zayan confirmed `122700` was available and Zainab authorized the local
  rename from `122600` to `122700`. The migration remains unapplied and still
  requires combined SQL verification and source review by the team.
- Integrated baseline checks: Vitest 263/263,
  strict TypeScript, ESLint, both builds, build isolation 2/2 and release
  checks 4/4 passed. The focused B Playwright run remained incomplete: it
  produced no case results and was interrupted after hanging. Assertions and
  test files were not changed. The subsequent Edge Function audit change was
  not typechecked by Deno. Disposable SQL and Deno Edge Function checks were
  unavailable.
- Phase 3.6R-B continuation: retained the migration at its authorized,
  unapplied `20261219122700` version and added a 60-second doctor URL cap
  bounded by the A appointment session expiry. Patient download TTL stays at
  300 seconds. The Edge route audits a signed URL under the caller JWT and
  withholds it on audit failure or insufficient remaining grant time.
- Reverification after this change: strict TypeScript and ESLint passed;
  Vitest passed 266/266 (37 files); portal and admin production builds passed
  and build isolation passed 2/2; Chrome release checks passed 4/4. The
  focused patient/lab Playwright suite passed 2/2 and C appointment suite
  passed 4/4 using prestarted local Vite servers with `CARELINK_REUSE_SERVERS=1`.
  This workaround resolved the runner teardown hang without changing tests or
  assertions. These browser tests use fictional mock data/services; no live
  booking notification delivery was exercised. The A booking event helper
  emits appointment notifications to the patient and doctor.
- Added a patient enrollment handoff proposal. No A-approved enrollment
  receipt/guardian contract or teammate response is available in this local
  session, so live patient registration and minor enrollment remain fail-closed.
  Emergency private-category report projection is also not enabled without an
  A authorization contract. No teammate message could be sent from the tools
  available here; the migration, report-file handoff and Edge source are local
  review artifacts ready to forward.
- `deno`, `psql`, `pg_ctl`, Docker and Supabase CLI are absent. The migration,
  RLS behavior and Edge Function were not executed. Do not enable live doctor
  attachment access until A/C source review, transport verification and the
  combined disposable SQL harness pass. No hosted service was contacted.

**Owner:** Zainab
**Branch:** `feature/patient-lab`
**Phase:** 3.3.1 Session correction
**Updated:** 2026-12-21

## Phase 3.3.1 session correction

Zayan reviewed b02873e against integration/team 3509293. The Portal now uses
the shared API for contract calls. Private demo helpers recheck the same
login, role, account, patient and workplace rules on every call. The lab
dashboard no longer requests the patient inbox. Mock quarantine follows
b_quarantine_my_record for active records owned by the patient.

The original signed-out browser check now returns UNAUTHENTICATED for
the shared profile, patient service and lab workspace. Regression tests
also cover logout, wrong roles, workplace, identity, suspension, signup,
quarantine and account export. Cached lockfile-matched checks passed
with strict TypeScript, ESLint, 225 Vitest tests, both builds, two build
isolation tests, four release tests and 23 Playwright cases plus the
separate signed-out Chrome probe. Disposable PostgreSQL passed all 23
ordered migrations and B and D SQL tests. All 33 public tables had RLS
enabled. Auth and Storage metadata were simulated.

Pending independent PR review. Live patient enrollment, clinician file
transport, emergency private categories and C integration remain pending.
No hosted changes. Earlier reports below describe their respective commits.

PRD v6 is the functional/security reference and HTML v6 is the UI reference. The patient and laboratory components remain B-owned; B's screens are now connected through D's existing Portal route slots while the route structure and all C placeholders remain intact.

## Phase 3.3 integration update

- Fetched `origin` and fast-forwarded local B from `bc59488` to the expected `5aca0fc`. Merged the approved `origin/integration/team` baseline `3509293400e3f5e1bcaf34d33ec82b3e9f472d0c` normally into `feature/patient-lab`; merge commit `ea3f027` has both expected parents.
- The merge conflicted only in shared `src/data/mock/index.ts`. Kept the approved integration composition after comparing both sides: A's `sessionBoundB(auth, createB(), site === 'portal')`, C's optional shared booking adapter/fallback and D's site-aware adapter are retained. No other merge conflicts were reported.
- Connected `PatientRegistration`, `PatientWorkspace`, and `LaboratoryPortal` through D's existing `PortalRoutes` slots. Patient/lab routes remain guarded by A's existing `RequireRole`; sign-out callbacks use A's `SessionProvider`. C appointment/booking and doctor placeholders remain pending. B screens are lazy-loaded so the shared entrypoint does not eagerly load them.
- Removed the live Supabase call to the absent `register_patient` routine. Live signup now remains explicitly pending behind the approved shared authentication service; mock signup remains available. Patient registration reports that dependency instead of issuing an unsupported RPC.
- B-only mock extensions are dynamically loaded only in development mock mode. The lab verification screen no longer embeds the demo patient identifier, and the patient account UI no longer embeds the mock OTP value in its production chunk.
- The latest C handoff and B bridge support imaging kinds; the older DTO mismatch note below is superseded by this update. Clinician attachment reads and emergency private-category access stay blocked pending approved authorization and transport interfaces. No shared contracts, migrations, or hosted services were changed or applied in this phase.

## Phase 3.3 verification (2026-12-21)

- `npm.cmd run typecheck`: passed after the latest service changes.
- `npm.cmd run lint`: passed after the latest service changes.
- `npm.cmd test`: 217 passed across 30 files after the latest service changes.
- `npm.cmd run build`: Portal and Administration production builds passed; build-isolation tests passed **2/2** after removing the production mock OTP literal and keeping B mock extras development-only.
- `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:release`: **4/4 passed**.
- Full Chrome Playwright run reached all 23 test cases, including the two new B cases, but the runner did not emit a completion summary and remained hung during browser/server shutdown. A focused run of `tests/e2e/module-b.spec.ts` reported **2/2 passed**, then likewise hung during shutdown and had to be interrupted. Treat the focused case assertions as passed, but the full Playwright suite result as incomplete due runner shutdown behavior.
- Disposable SQL tests were not run in this environment. No local PostgreSQL, Docker, or Supabase CLI is available. Zayan should replay the ordered reviewed A/B/D migrations plus current C P0 drafts in a disposable PostgreSQL 15/Supabase-compatible database and run the B clinical/lifecycle SQL suites, including authorization, duplicate acceptance, purge signatures/privileges and RLS checks. Hosted Supabase was not contacted.

## Completed in this phase

- Based on Zayan's direct confirmation that the hosted project has no migration ledger, public tables, or public routines, the first unapplied B migration and its SQL test are now named `20261219090500_b_patient_lab.sql`. This was a team-provided status, not an independent connection to Supabase. The other seven historical B migration versions were retained.
- Fixed PostgreSQL `42P13` in the unapplied `20261219120000_b_report_storage_lifecycle.sql`: the two-column function is dropped and recreated with the four-column return shape, without `CASCADE`. The known consumer is the zero-argument `b-report-purge` Edge Function; no SQL dependent routine was found in the B migrations. Existing grants remain in place. No migration was applied to hosted Supabase.
- Corrected the B SQL test to use A's actual `a_begin_login`, `a_finish_login`, JWT `session_id` claims and role resolution, and scoped `record_id` declarations. Added checks for purge signature/privileges and report acceptance, expiry, rejection, attachment ownership and purge paths. SQL execution still requires a disposable PostgreSQL/Supabase-compatible environment.
- Added proposed B migration `20261219122000_b_clinical_bridges.sql` against the latest A and C handoffs. It defines all seven requested bridge signatures, rechecks A's appointment-scoped context, doctor/workplace privilege and B record ownership/visibility/status, and keeps emergency access separate. `b_list_doctor_timeline` uses the trusted A chart context and audit bridge. Clinical creation accepts either the existing typed `{type,id}` workplace or C's A-resolved context, and compares either to server-derived authorization.
- Clinical payloads are allowlisted and type-checked. Report review checks that the authorized target belongs to the requested patient. The fictional allergy allowlist is private and empty by default; no patient data is inferred as demo data.
- Extended `createSupabaseB` for the existing `create_medical_record` and new doctor timeline RPCs. `createModuleBMock(): ModuleB` and shared adapter composition remain untouched.

## Incomplete or gated

- **Clinical DTO compatibility:** B's current bridge and the latest reviewed C patient-read handoff support imaging kinds. Keep validating this projection against C's actual merged consumer when C is integrated; C is not part of this A+D+B candidate.
- **Demo prescription checks:** the B fictional allergy allowlist has no rows by default. A disposable demo-only seed/allowlisting decision is needed before C's demo safety path can return sample allergy tags. It must never be populated from patient health data.
- **Clinician attachment downloads and emergency private-category reads:** no approved B/C attachment transport or A emergency record/file scope was found. Existing B signed-file access remains patient-owned. Keep clinician file access blocked until A/C agree a server-derived interface.
- **Live identity confirmation and patient access/consent/account history:** only the approved DOB identity path is enabled live. Remaining flows depend on A's trusted identity verification, session, audit, consent and account APIs.
- **Runtime status:** no migration was applied and no hosted storage, Edge Function, RLS or scheduler behavior was exercised. The SQL suite could not run because `psql`, Docker and Supabase CLI are unavailable in this environment. The new clinical bridge migration also needs execution against a disposable database containing the actual A migrations and reviewed C drafts before release.

## Handoffs and migration order

- Required proposed order is B `20261219090500_b_patient_lab.sql`, existing B versions `20261219100000` through `20261219120000`, A `20261219121000_a_team_access.sql`, A `20261219121500_a_pending_affiliation.sql`, A `20261219121700_a_enrollment_service.sql`, B `20261219122000_b_clinical_bridges.sql`, then C's proposed `20261219123000_c_doctor_registration.sql`, `20261219124000_c_appointments.sql`, `20261219125000_c_clinical.sql`, and `20261219130000_c_patient_read.sql`. This matches the latest fetched A/C handoffs but still requires team review before shared application. User reported no migration ledger; no hosted database was contacted in this phase.
- A owns trusted login, role/workplace, appointment session, `chart_read`/`report_read` and clinical audit bridges. B helpers call those bridges and never authorize from a doctor role, QR token or client identity alone.
- C owns consuming clinical/read workflows. Review the imaging DTO mismatch and demo-allergy seeding gate with Fatima. A/C must provide the attachment and emergency read scope before those flows are enabled.
- D owns the shared route composition. B exports remain `PatientRegistration`, `PatientWorkspace`, and `LaboratoryPortal` from their B component files; this phase only filled the existing patient signup, patient workspace, and laboratory screen slots in `src/auth/mountAccess.tsx`.

## Verification (2026-12-20)

- `npm.cmd test`: **144 tests passed, 21 files**.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run lint`: passed.
- `npm.cmd run build`: Portal and Admin production builds passed; build-isolation tests **2/2 passed**.
- `git diff --check`: passed after the final progress and SQL test edits.
- `PLAYWRIGHT_CHANNEL=chrome CARELINK_REUSE_SERVERS=1 npm.cmd run test:e2e -- --reporter=line`: **13/13 passed** using the installed Chrome channel. The initial default Chromium attempt could not launch because its headless executable was absent.
- Disposable PostgreSQL/SQL tests: **not run** (no local PostgreSQL, Docker, or Supabase CLI available). No hosted database was contacted.

## Change and release state

Uncommitted Phase 2.6 changes are limited to B's migration/test, B Supabase adapter test, and this progress document. No shared adapter composition or other module source was changed. No commit or push has yet been made for this phase; after SQL review and final status checks, only these reviewed B files may be committed/pushed to `feature/patient-lab`.

## Phase 2.7 | Integration review

c7470c5 corrects the declared audit signature checks, verifies the doctor's
server login workplace and permits an active global doctor assignment only
with valid current privileges. The public record writer accepts only a
workplace, never actor or session claims. Shared imaging now reaches C.
The lab suite checks zero lab filters before acceptance and one after,
service-only begin/abort/finalize, duplicate acceptance, cross-patient
denial, purge, stale move recovery and cancellation. 5cfa778 fixes preview
mounting and restores submit focus after closing dialogs. PDF preview
can be reopened after dismissal. Existing B SQL edits assume unapplied
history as reported. Never replay edits over an applied migration.

The isolated snapshot used A 96f0dae, B 5cfa778, C eea8cfe and D d3e06a7.
With cached lockfile-matched dependencies, strict TypeScript, ESLint,
233 Vitest tests, 110 Node tests, Portal and Admin builds, two build
isolation checks, 20 mock browser tests and two separate B dialog tests
passed. This was a local combined snapshot, not a hosted or clean-install run.

PostgreSQL 15 passed the ordered A/B/D migrations and four C P0 drafts
with real B clinical helpers. The B lab test, D admin test, enrollment,
security, repeated jobs and seeds, and three-connection booking race passed.
All 40 public tables had RLS enabled. Supabase Auth and Storage metadata
were simulated locally. No actual file transfer or hosted deployment.
Ready for PR review. Require review of shared exports, migration history
and C draft promotion before any shared deployment.

### Hosted patient dashboard — connect existing read adapters

- Fixed the production Overview route: `api.patient.getOverview` was still the pending implementation despite the protected profile, health, lab inbox, clinical medication, booking, activity and notification reads already being wired.
- Composed the existing signed-in, patient-scoped endpoints without adding a migration, modifying permissions or using fictional fallback values. Upcoming appointments and pending reports are scoped to the returned patient ID.
- An independently authorized profile read keeps the CareLink ID available if another overview dependency fails, while explicitly showing that the remaining data could not be loaded.
- Focused adapter and service tests passed (30/30); hosted verification is pending after Portal-only deployment.

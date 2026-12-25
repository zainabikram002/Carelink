# Zayan · Module A · Integration review

## Phase 3.8R-A | P0 security continuation | 2026-12-22

Started isolated `feature/phase38r-a-services` from
`origin/feature/phase38-ac-services` at `a6c3652`, which includes the approved
`cf5c3f8` baseline and Fatima's `3f53e5e` doctor workspace. Preserved the
worktree's existing AGENTS.md edit, untracked archives and unrelated installer.
Added A migration `20261222141100_a_admin_evidence_confirmation.sql` and a
post-signing exact-object confirmation to the default-off Main Admin evidence
viewer. The new SQL test is rollback-only and is available through the
`--phase38-admin-evidence` disposable rehearsal flag. No existing migration
source changed.

Reviewed current B and C handoffs: patient enrollment is still blocked on
Zainab's A/B trust-boundary, receipt, consent-version and retry approval; adult
only, minors gated. C's verified workspace and exact-grant clinical action
integration are present in the branch; doctor enrollment remains gated on
scanner/quarantine, rate limits, orphan cleanup and isolated Auth/Storage/SQL
verification. Existing A account suspension changes user accounts, not
organizations. D has not supplied approved organization/policy mutation and
action-bound reauthentication contracts. Durable hospital notifications and
expanded emergency recipients remain dependent on C/D/B contracts. See
[Phase 3.8R-A review](PHASE38R_A_REVIEW.md).

Verification: focused evidence Edge tests 8/8; full Vitest 343/343; strict
TypeScript and ESLint passed; Portal/Admin builds and 4/4 build checks passed;
both strict site-isolation checks passed. Disposable PG 19 started, but the
existing combined runner stopped before SQL application because its older
manifest hash for unchanged A `20261219121700_a_enrollment_service.sql` does
not match this approved baseline. No hash was bypassed; the new SQL test is
unverified. Deno is absent, so B lab decision Edge runtime verification is
also outstanding. No hosted operation, merge, deployment or push.

## Phase 3.7 combined review | 2026-12-22

Fatima acting as Module A owner combined the verified 244b4af security baseline with the published B/C/D branches and B correction patches. Added A bounded Edge JSON limits and signer audience/bucket/expiry checks. Both production site isolation checks and the disposable combined SQL rehearsal now pass. Full Deno/browser and live shared P0 dependencies remain outstanding. See [combined report](PHASE37_COMBINED.md) for exact test results and limits.


## Phase 3.7A | Local correction branch

Based on ae4a58ce7aebaae3e7cc6b84ca5da70843b563dc. The forward migration fixes
doctor exchange, requires a private database switch and preserves the separate
Edge gate. Both remain off outside disposable fixtures. A security SQL,
patient and doctor race tests, mock browsers and production sign-in checks
passed. B SQL, upload typechecking and chart setup remain blocked. See the
[verification and integration handoff](PHASE37A.md) for exact scope and results.

## Phase 3.6R defensive security audit

### Fatima correction pass | 22 December 2026

Working from candidate `8df9438` on `feature/core-security`. Corrected the
Bearer header expression; gated doctor downloads behind
`B_DOCTOR_REPORT_DOWNLOADS_ENABLED=true` (unset/false disables them); fixed
patient versus doctor RPC overload selection; and made the reported signed URL
expiry use the instant Storage signing begins, then reject it if caller-JWT
confirmation shows a shorter access deadline. The ticket flow binds exact
appointment session and workplace, caps pending patient access by login and
submission expiry, and checks that attachment location is unchanged at consume
and confirmation. Browser RPC responses do not contain Storage paths.

Added TypeScript regression coverage for default-off gating and expiry after a
signing delay, plus SQL regression assertions for the selected doctor session,
workplace, no-path ticket, changed login, expired session, privacy revocation,
audit failure, confirmation replay and changed attachment location. Pending
inbox expiry is also asserted. These SQL additions are unexecuted: PostgreSQL/
Supabase CLI and Deno are not available in this environment. The focused
attachment suite passed 10/10; the full Vitest run had 287/288 pass due to an
unrelated admin UI timing failure, after which production builds were run
separately. No hosted settings changed; the doctor route remains disabled.

Static review recorded in [SECURITY_AUDIT_PHASE36R.md](SECURITY_AUDIT_PHASE36R.md).
The local tree is at `420ba4a` on `feature/core-security` and 76 commits ahead
of its tracking remote; the supplied integration handover describes separate,
unpublished snapshots. Fixed the login guard's unbounded pre-check body read
with a 4 KB streamed cap. Its focused 11-test suite, strict TypeScript and
ESLint pass. The full local check passed before that fix (277 Vitest tests,
both builds and 4 artifact assertions).

Open review gates: B's proposed doctor attachment SQL has no matching Edge
Function in the supplied archive and does not match the checked-in 300-second
signer. A local B corrective migration and signer now use one-use, login-bound
tickets: browser RPCs return no Storage path, a service-only routine exchanges
the ticket, and the caller JWT rechecks authorization and audits after signing.
The legacy patient path RPC is revoked. Patient and pending-inbox downloads
remain in the same flow; doctor links cap at 60 seconds and the remaining
appointment window. Several other JSON Edge handlers lack byte caps. Current Administration artifacts
include Portal screen chunks not caught by the existing artifact assertions.
The full npm check passed with 286 Vitest tests. Focused signer/adapter tests
passed 27/27. SQL migrations/tests and Deno Edge runtime remain unverified
because PostgreSQL, Deno, Docker and Supabase CLI are unavailable here. No
hosted services or database were contacted. Keep doctor files disabled until
the disposable SQL/Edge integration review passes.

## Phase 3.4H handoff to Fatima · 21 December 2026

[PR #4](https://github.com/zainabikram002/Carelink/pull/4) now contains the
A/C chart privacy fix on `feature/doctor-appointments` at
`39a44bc65de69519ec88f736136cfd9787862857`. The target is `integration/team`
at `3e8fd01783c6d252fbf4fed06dcf09dc7ac07a65`. This Module A branch carries
coordination notes. Review the code on the PR head.

Zainab flagged stale previews on the five-second refresh. The Portal now
conceals the chart on an authorized change signal or connection loss and
checks an opaque revision while visible. A stalled check locks the view.
The [test record at the review commit](https://github.com/zainabikram002/Carelink/blob/39a44bc65de69519ec88f736136cfd9787862857/docs/SECURITY_TESTS.md)
includes 264 Vitest cases, 110 Node tests, 32 browser scenarios and 33
standalone PostgreSQL groups. The Chrome timing test used simulated traffic.
Hosted Realtime delivery and latency remain unverified.

Fatima will collect reports from Ayesha, Zainab and Fatima on this revision.
Check for outstanding findings and confirm the live PR head and base before
recommending a human merge. Earlier approvals on `2fb102d` cover the scheduling
fix only. After a human merge, record the actual integration commit and verify
the combined tree before distributing Phase 3.6 prompts. No hosted rollout.

## Earlier PR #4 verification at 2fb102d · 21 December 2026

PRs #1–3 integrated A, D and B into `integration/team` at `3e8fd01`.
[PR #4](https://github.com/zainabikram002/Carelink/pull/4) is open from
`feature/doctor-appointments` at `2fb102d`. GitHub's preview `201adf3`
has the same file tree as that head. Fatima and Ayesha approved it.
The team handoff also calls for Zainab's review. No GitHub checks were
reported on this head. The Cloudflare failure was on an earlier commit.

Verified the preview in an isolated archive using Node 24.24.0, offline
`npm ci` with scripts disabled and the two team integration fixtures.

- Dependency tree, strict TypeScript, ESLint, 252 Vitest tests in 36 files
  and 110 standalone Node tests passed. A direct Vitest rerun completed
  after PowerShell treated React server-rendering warnings as an error.
- Both production builds, two artifact checks, four offline release checks,
  27 mock Chrome journeys and four intercepted account setup checks passed.
- Disposable PostgreSQL 15.20 applied 23 migrations and four C drafts.
  All 40 public tables had RLS enabled. Security, enrollment, seed and job
  checks, 500 competing slot writes with matching audits, concurrent booking
  and duplicate lab acceptance passed. Auth and Storage metadata were simulated.
- The only changed SQL digest in the earlier rehearsal list was
  `c_appointments.sql`. The new SHA-256 is
  `f7c4e860e94dfcca747b7369e71be05e9a4c3097c29e6a417f5abe8640a3cc63`.
  A separate local manifest is in `dist/pr4-201adf3-review/Order.csv`.

Next, get B's review of patient booking and lab route isolation, then
recheck the head and base before a manual merge into `integration/team`.
The eight unpublished chart access files in the C worktree were excluded.
Review those changes separately. No push, hosted migration or deployment.
Keep C's four SQL drafts pending ledger verification and review.

## A2 local build history

On `feature/core-security` from `1e1314d0d537f126305fc4802bdd247843ae03fb`. Local commits `62a0e82` (B mock factory), `fcc5d75` (four-module runner) and `daf4f47` (trusted enrollment, provider and chart bridges) are ready for code review. Integration remains blocked. No push, shared merge or hosted changes. Both local sites remain in mock mode.

The [A2 handoff and draft PR](A2_HANDOFF.md) lists the proposed 121000 A slot, remaining evidence and hospital onboarding requirements, owner actions and deployment procedure. The hosted ledger has not been verified. The team must resolve B’s purge function return type and pending factory, C’s strict errors, and B/D version collisions. Do not deploy the SQL or expose enrollment grants. Recheck the new B/C/D commits and approved contracts before integration.

See [verification results](SECURITY_TESTS.md) for local checks and [team runner](TEAM_INTEGRATION.md) for reproduction. Earlier phases below are historical.

## Day 5 standalone verification

GitHub accepted the 20 local commits through `3f69f27` on `feature/core-security`. Main stayed at `3051ad1`. Follow-up commits `03f29a3` and `4db403e` add production browser checks, a same-origin asset fix and a repeatable [mock demo recording](DEMO.md). No teammate branch, hosted database or deployment was changed.

Standalone checks passed on Node 24, Chrome and disposable PostgreSQL 15.20. See [verification results](SECURITY_TESTS.md). The mock video covers access controls only. Hosted verification and team acceptance are still open.

Next, coordinate the [integration handoff](TEAM_INTEGRATION.md). B advanced to `6facf2b` after the pinned test at `4162f22`. Recheck B before relying on the earlier snapshot. C still needs review of the 55 strict diagnostics at `2d27272`. No D branch was available. Verify both deployments, hosted Auth and JWT enforcement, real RLS, notification delivery, scheduled expiry and the shared fictional journey before release. No live OTP or lookup approval is claimed.

## Day 4 local QA

On `feature/core-security`, `57d2e89` clears protected screens when another tab removes or replaces the site's login. Same-user token renewal preserves the current screen. `2ece9ae` improves mobile controls and keyboard focus during recovery. No shared interfaces, deployments or remote branches changed.

Dependency tree, TypeScript, ESLint, 44 unit tests, two builds, two artifact checks and 17 local Chrome tests passed. See [security checks](SECURITY_TESTS.md). No hosted credentials were configured. The prior [team integration blockers](TEAM_INTEGRATION.md) remain open. Next, verify against reviewed C and D branches and a configured shared test environment before final rehearsal.

## Day 3 integration

## Local integration and security checks

On `feature/core-security`, main at `3051ad1` is included. Local commits `c7da66c` (clinical checks and booking race), `6b75cbd` (session-bound mocks and emergency adapter) and `0b02e81` (snapshot checks) are pending team review. No push, merge, shared database changes or contract freeze.

Strict TypeScript, lint, 44 unit tests, both builds and both artifact checks and 15 Chrome tests passed locally. The browser tests used mocks or intercepted HTTP responses. Disposable PostgreSQL passed standalone and with C's booking and clinical drafts, including concurrent booking. A+B passed 59 tests, C passed 101 at `2d27272`, and the emergency adapter type check passed. Combined TypeScript still fails with 55 C diagnostics. The [integration handoff](TEAM_INTEGRATION.md) includes a tested review patch and the remaining B, C and D dependencies.

Next, repeat with reviewed team branches and verify hosted Auth, RLS and real workflows before final QA. Hosted verification is pending project configuration.

## Day 2 history

## Local backend handoff

GitHub `feature/core-security` was verified at `876cf59` after pushing the ten Day 2 commits. Main remained at `3051ad1`. Appointment work (`cff38fc`, `3b63f4a`) and emergency follow-up remain local. No shared database changes or contract freeze.

### Account setup and job preparation

- `c7458f6`, `c1652af` and `5013b3f` add local Supabase recovery and staff invitation acceptance using Mailpit and fictional accounts. D can connect its main admin form with the proposed `inviteStaff` helper. The mock OTP remains isolated.
- `4b52162` prepares the optional five-minute reaper schedule. No shared project changes or outbound messages. See [setup and verification](ACCOUNT_SETUP.md).
- Local checks passed. Actual Supabase Auth, mail capture and scheduled execution remain unverified because this workspace lacks Docker, the Supabase CLI and project configuration. Next integrate the owners’ adapters and test the cross-role flows, including these checks. Final QA, deployment verification and rehearsal follow.

### Activity checks and demo preparation

Local commits `45259af` and `0d3425e` add the remaining P0 activity checks and [repeatable seed preparation](../supabase/seed/SEED.md). See [results](SECURITY_TESTS.md).

- Doctor activity flags ten distinct patients in one rolling hour. Lab activity flags five mismatches per staff member. Login monitoring flags four distinct source addresses for one account. These rules run on insertion and produce one open flag of each kind per user. Earlier emergency frequency and deadline checks remain in force. The optional §3.5 scheduled scanner remains behind the Day 3 gate.
- B should call the owner-only `carelink_private.record_lab_mismatch()` on a failed staff match and return an error result without rolling back the transaction. B still owns lab lookup and rate limiting. D can consume the metadata kinds `patient_volume`, `lab_match_failures` and `login_ip_count` through its restricted admin views.
- Login detection depends on the trusted Auth session IP. Missing addresses are skipped. Before sign-off verify that the password exchange preserves the true client IP through the Edge gateway. The test harness uses synthetic addresses.

### Emergency follow-up

The new migration, login guard and data adapter implement [category-specific private access and outcome reporting](RPC_REFERENCE.md#emergency-follow-up). The original doctor must reauthenticate to expand a shared emergency. The grant ends with that session. The original doctor can submit a single outcome note through a current doctor login after closure. The reaper flags overdue notes and admin reviews. The hosted scheduler is still unconfigured.

### Appointment access integration

The proposed Module A migration and Supabase adapter now implement F7 appointment access and C’s internal context and event functions. The clinical window begins 24 hours before the appointment and ends at the earliest of closure, 15 minutes idle, loss of privilege or 24 hours after the scheduled start. See [booking integration](RPC_REFERENCE.md#booking-integration) and [local tests](SECURITY_TESTS.md). Booking and lookup screens are outside this change.

- `06cb8b8`, `0c9f934`, `53d504f` implement `a-login-guard`, guarded sessions, site and workplace checks, consent, inbox reads, notifications, audit append and verification. A raw Auth session cannot read protected data. The proposed internal login heartbeat uses `a_session_state` with refresh enabled. Lab idle timeout remains provisionally 15 minutes.
- `e3131dd`, `cf6fbfb` implement card issuance, rotation, revocation, resolution, emergency declaration, summary and shared scope, touch, exit, review, the fourth-use flag and session reaping. The five-minute QR reference lifetime is provisional. A reference is single-use and bound to the login and workplace.
- `be184f7` adds `review_verification` for main admins. Use the verification queue row ID. Hospital and lab approval activates initially inactive organizations and preserves suspensions. Licence approval is independent of D's workplace approval.

### Setup for integration after team review

Follow [the account setup guide](ACCOUNT_SETUP.md) for the four functions, distinct site origins, test inbox and optional reaper. Keep the plain PostgreSQL bootstrap away from Supabase and never copy privileged keys into Vite.

### Remaining P0 dependencies and next work

1. The account changes in `49048a4` and the login guard implement suspension, reactivation and staff assignment for confirmed Supabase identities. D should review the proposed [account integration](RPC_REFERENCE.md#account-integration) and wire its admin form. Live invitations, recovery, hosted fictional users and scheduled jobs are outstanding. OTP remains demo-only.
2. B supplies confirmed identity and emergency contact mapping. Current emergency entry accepts a resolved QR reference only. Notifications reach the patient and eligible main admins through the inbox. Contact delivery and hosted Realtime are unverified. B and C should call `has_active_access` inside checked server routines. No clinical tables are exposed here.
3. C must confirm the appointment reference, supply a real provider directory, add the agreed foreign keys and promote the booking draft into the migration sequence. C and D should review the outcome note and overdue review workflow.
4. B and C need to agree on the RecordType category mapping, integrate the read helper and doctor UI, and verify private record routing. The shared three-argument RPC still denies unconfirmed expansion. No clinical reads were added.

### Branch coordination

The fetched B branch at `4162f22` shares the proposed contract files. C at `f645665` has draft appointment SQL under `src/areas/booking/backend`, outside the shared migration sequence. Next coordinate the appointment foreign key and atomic session closure with Fatima. Neither teammate branch was merged or edited.

## Day 1 archive

**19 December 2026, Asia/Karachi** — Work on `feature/core-security` based on `chore/foundation` at `16261fe`. Zayan requested local development ahead of GitHub integration. Contracts remain proposals. Day 1 preserves the proposed contract, migration history and other owners' adapters.

## Current milestone

- `f30501d` adds the development-only auth adapter. The implemented mock methods are `signIn`, `signOut`, `getSession`, `resolveActiveRole`, `switchRoleContext`, `requestPasswordReset`, `resetPassword` and `verifyOtp`. Consent and non-auth feature APIs remain pending.
- `39b58ac` preserves known-account failure counts across reloads in the current tab.
- `50ebc3b` adds the two sign-in screens, `SessionProvider`, `useSession()`, `RequireRole`, 403 handling, sign-out, Switch access, the idle warning, password recovery and Playwright coverage. Temporary role destinations clearly label unfinished dashboards.
- The mock checks role assignments, account status and organization relationships using the shared fixtures. Credentials never enter session storage. The recovery password exists in memory only. Session storage and in-memory audit events provide no server security. Production mode cannot sign in yet.
- Test results are recorded in [SECURITY_TESTS.md](SECURITY_TESTS.md). Follow [DEMO.md](DEMO.md) to exercise each website.

## Integration and remaining work

1. Ayesha can replace the root landing page and temporary UI with the shared kit. Zainab and Fatima supply the two signup forms. Each owner mounts protected routes within the matching guard and consumes the active context from `useSession()`.
2. Review whether laboratory staff should use the 15-minute staff timeout. Agree on a live idle-session refresh operation with A, B, C and D. The current mock-only activity hook is separate from the clinical `touch_session` RPC. Keep that distinction in the live design.
3. Next, implement the local server-side auth and role checks, tested default-deny RLS and the login guard. Include common-password rejection, true server lockout and immutable event logging. Follow with access sessions, QR, emergency, notifications, seed and integration tests. No real Supabase project or GitHub operation was used in Day 1.
4. Review the shared interfaces and the clinical access boundaries with the team before merging. The initial remote README has been incorporated.

## Phase 0 archive

The foundation proposal on `chore/foundation` predates Day 1. Team approval remains outstanding.

## Completed

- Read the shared instructions, all 40 v6 PRD pages, and inspected the five embedded HTML pages, styles, interaction logic and project documentation.
- Prepared the shared React 18 toolchain and two independently runnable previews. Ayesha owns final shells, components, deployment and the design system.
- Proposed the [typed APIs](RPC_REFERENCE.md), [routes](ROUTES.md), canonical fixture IDs and shared error/status sets. Added a development adapter boundary, site-specific Supabase client configuration and safe missing-configuration behavior.
- Created the 22-table core migration and local SQL checks. No shared database writes. No active policies granting access.
- [Local checks](SECURITY_TESTS.md) passed after resolving the lockfile and artifact scan issues. Live integration and PRD §7.2 sign-off are pending.

## Phase 0 implementation boundary

At the foundation commit the previews had no credential forms, session guards, application RPCs, live seed or dashboards. A resettable factory reserved IDs for each owner's data. The Day 1 branch supersedes the preview behavior described here.

## Git handoff

The original project was prepared locally. The review branch is based on the team repository's initial README commit 3051ad1. The foundation remains a proposal pending all four owners' review.

| Commit | Change |
| --- | --- |
| e8094ac | Instructions, ignores and environment example |
| abea776 | Shared tools and directory structure |
| 77bfad8 | Lockfile correction and client configuration checks |
| 4137da5 | Proposed contracts, adapters and fixture IDs |
| a861841 | Two previews, Vitest and Playwright checks |
| 36e6300 | Core schema and SQL tests |
| b80ef5e | Production isolation checks and Netlify headers |

Use git log --oneline for the current branch tip.

See the [team review checklist](FOUNDATION_REVIEW.md) for open foundation decisions. Optional work remains behind the Day 3 gate.

## Phase 2.5 | Local integration corrections

7c2ec44 routes pending affiliation to the private D helper via a new
121500 migration. faf9282 binds C and D mocks to workspace authentication,
updates the foundation assertions and recognizes the two reviewed mock
index revisions in the team runner. A typecheck, ESLint, 45 Vitest tests
and both builds passed. A stays local. Review docs/A2_HANDOFF.md with B/C/D.

The isolated snapshot used A faf9282, C 8083b4b, D 6337043 and B 29d9404
(dfcb539 changes only documentation). A's reviewed mock composition was
retained. The first assembly lacked D's test packages. With D's package
files, matching cached lockfile dependencies and Tailwind config, strict
TypeScript, all 207 Vitest tests across 29 files, both production builds
and two build isolation checks passed. Manual snapshot, not a passing
migration gate. No hosted changes or integration merges.

Disposable PostgreSQL 15 ran the A and D migrations and all four C P0
drafts with test-only B clinical helpers. Enrollment, pending hospital
affiliation, security, D tests, repeated scheduler and seed checks and the
booking race passed. All 30 public tables had RLS enabled. Live verification
is BLOCKED by the trusted evidence service, B clinical helpers and protected
files, unknown applied history, the duplicate 090000 version and B 42P13.
Hold all four drafts and both P1 reservations. See the handoff for details.

## Phase 2.6 | Local review

6cca1bb adds service-only grant staging and owner-bound completion. The
Edge Function is disabled by default. Trusted evidence processing, private
storage controls and cleanup remain prerequisites. 3bfd650 composes the
booking adapters, preserves the shared mock store and checks admin privacy.
See docs/A2_HANDOFF.md. A typecheck, ESLint, 48 tests, both builds and
Deno check for a-doctor-enrollment passed.

Combined A 3bfd650, C d0c2344, B dfcb539 and D d3e06a7 in an isolated
snapshot using matching cached dependencies. Preserved the reviewed D
administration exports alongside A's data composition. Strict TypeScript,
232 Vitest tests in 33 files and both production builds including two
isolation checks passed. This was a manual snapshot. No hosted operations,
PR merges, full clean-install runner or browser run in this pass.

Local PostgreSQL 15 passed A/D migrations, four C P0 drafts, registration,
hospital scoping and masking, security, job, seed and booking race checks.
All 30 tested public tables had RLS enabled. B clinical helpers were test
fixtures. B's version collision, purge repair and real clinical helpers
remain open at dfcb539. The reported empty public schema and missing ledger
do not establish manual migration history. Hold deployment and P1.

## Phase 2.7 | Integration review

96f0dae updates the disposable Auth role helper and tests real shared
imaging, active medications, fictional allergy override, consultation,
diagnosis, review, prescription stopping, wrong workplaces and forged
actor rejection. The allergy fixture rolls back and is never a live seed.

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

## Phase 3.4D | Cross-tab session regression | 2026-12-21

PR #4 on feature/doctor-appointments. Replaced the retired placeholder headings in tests/setup-e2e/session.spec.ts with both the authenticated sign-out control and a site-specific protected marker (patient navigation or hospital overview). The tests retain the same-identity token renewal check, require removal of protected UI after logout and repeat that check on account replacement. All four Chrome setup tests passed with loopback Auth responses intercepted. No live Auth requests or session policy changes. These checks exercise UI teardown, not hosted token invalidation.

## Phase 3.4H | Appointment privacy | 2026-12-21

Zayan coordinated the A/C correction on `feature/doctor-appointments` for PR #4.
`6383881` adds the A migration at 122500, after B's clinical bridges and before
C's four P0 drafts. `7e7993b` connects the Portal through the typed data adapter.
No changes to frozen contracts, B tables or existing migrations.

The proposed A/C helper `a_chart_revision(p_session_id uuid)` returns only an
opaque marker ID and revision for the current doctor's usable appointment grant.
It returns null for a closed or unauthorized grant. It never renews idle time.
The audit trigger uses B's existing patient visibility and quarantine actions
and A's session closure action. An RLS policy lets the original active doctor
login at that workplace receive a final opaque signal for up to 30 seconds
after closure. That signal grants no clinical access.

See [security verification](SECURITY_TESTS.md) for evidence and rollout checks.
B should confirm revocation on an open record and retain the audit events when
changing privacy writes. Future non-patient quarantine or new visibility write
paths need an equivalent signal before activation. Review the migration order,
real Realtime behavior and load with B, C and D before deployment.

## Phase 3.6A | Security integration build | 2026-12-21

Merged approved integration baseline `bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6`
locally on `feature/core-security`; local merge commit
`af3e1cf442d8c2729572a8bb9b97bccf2d4c0384`. Added a gated doctor evidence
staging Edge path, private storage bucket and audited Main Admin evidence path.
Added focused tests, typed portal data adapter wiring and a cross-module API
handoff in `PHASE36A_SECURITY_HANDOFF.md`. This is local code; no hosted
migration or Edge deployment occurred.

TypeScript, ESLint, 273 Vitest tests, both builds, two build-isolation checks,
27 Playwright tests, 33 groups in the separate PostgreSQL 19 disposable suite,
and 4 release-guard tests passed. The team snapshot check timed out while
installing dependencies in its isolated Windows worktree (the runner's
five-minute limit); it did not produce a test result.
`122600_a_evidence_access.sql` is local and not yet applied/tested in a
Supabase-compatible database. Malware scanning, orphan cleanup, rate limits,
patient enrollment transaction/guardian relation, full emergency expansion,
and live Auth/Storage/Realtime verification remain outstanding. Keep the
doctor enrollment feature gate off.

## Phase 3.6R-A | Owner interface review | 2026-12-21

Preserved local commit `e8ce846d3a00c9a711a4e39c0a717095a7a63fa3`. The fetched
B branch has no `122600` attachment migration; its existing attachment lookup
is patient-owned. Version `20261219122700` is free in the fetched candidate and
is proposed for B after A `122600`, pending B's exact source and dependency
review. Four C drafts remain drafts. See `PHASE36RA_OWNER_HANDOFFS.md` for
typed doctor registration/evidence interfaces, Ayesha's 60-second Main Admin
evidence viewer, B's proposed patient registration contract, C's attachment
adapter requirements, touch-session limits, emergency recipients and the
site-bundle ownership proposal.

Applied the full ordered A/B/D migration set through A `122600` to an isolated
PostgreSQL 19 cluster. `a_enrollment.sql`, `a_trusted_enrollment.sql` and
`a_security.sql` all passed, including evidence-role denial and audit checks.
This used synthetic Auth and Storage metadata, not hosted Supabase. `npm run
check` passed: lint, typecheck, all 273 Vitest tests, both production builds
and two build-isolation tests. The exact candidate runner at `691343d` passed
install, strict types, C adapter types, C Node suites, Vitest and builds. The
emitted Admin bundle still includes Portal and clinical modules; A/D must agree
on the shared route and adapter split before changing shared composition files.

## Phase 3.6R-A continuation | Site-specific A data composition | 2026-12-22

Split production A composition into `portal-workspace.ts` and
`admin-workspace.ts`. Vite's `portal`/`admin` mode loads only its workspace.
Portal retains A's chart revision, Realtime invalidation and doctor enrollment
adapter; Admin excludes chart, B/C clinical and evidence enrollment adapters.
Separate site Auth storage keys and logout clearing remain. Ayesha's route and
shell files were not changed. The original strict fixture/secret bundle checks
remain, with additive checks for Portal-only clinical markers.

Moved the A doctor enrollment transport into `a-enrollment.ts` so it is absent
from the Admin production graph. The adapter is type-compatible with C's
`EnrollmentService`, stages only professional fields and licence/degree/photo
files, sends no email/password to PostgREST, and completes only the staged
receipt. Added adapter tests and server-side filename/MIME/signature checks.
Live enrollment remains feature-gated off.

The fetched B branch has not supplied its claimed attachment migration or
updated Edge Function. The existing patient download Edge/RPC remains patient
scoped and passes the disposable B SQL test; the current authenticated RPC
returns the owner's object path directly and neither it nor the Edge download
writes an audit event. It cannot grant doctor access. `122700` remains a
reserved, untested B slot pending source and Zainab's dependency confirmation.
The adult-only patient enrollment contract is documented as an A/B proposal;
Zainab's identity/consent approval is still outstanding. Minor registration
stays unavailable.

Emergency summary/expansion and existing patient/Main Admin in-app notices are
unchanged. The shared schema has no emergency-contact user binding, and D's
current Hospital Admin feed does not authorize emergency listing; adding those
recipients needs B/D owner interfaces. No contact message delivery is claimed.

`npm run check` passed (typecheck, ESLint, 39 Vitest files / 277 tests, both
builds and 4 bundle assertions). Playwright passed 27/27 after the workspace
split. Disposable PostgreSQL 19 applied the ordered A/B/D migrations through
A `122600`; B's `20261219090500_b_patient_lab.sql`, A enrollment/trusted
enrollment and A security suites passed. The suite simulated Auth and Storage
metadata; it did not test hosted Supabase or missing B `122700`. The exact
candidate runner remains to be rerun on the final continuation commit.

## 2026-12-22 — Phase 3.8A first P0 service (local review only)

Baseline `cf5c3f80766ebfcd2735238632df4009ba0bf8a0`, work on
`feature/phase38-ac-services`. Implemented own-patient access history RPC
`a_get_my_access_activity()` and Portal-only typed adapter. Counts distinct
successful session-bound record-detail audit events, not chart polling or
file URL issuance. No shared API signature or prior migration changed.
See `docs/PHASE38A_ACTIVITY_HANDOFF.md` for count/end-time semantics and
A/B/D ownership, provisional migration ranges, and remaining integration
requirements.

Actual local verification: strict TypeScript and ESLint passed; 325/325
Vitest tests (46 files, including 12 new cases), 121/121 doctor/booking Node
tests, both production builds, 4/4 artifact assertions and 2/2 strict
site isolation passed. Disposable PostgreSQL applied 34 ordered SQL
inputs, passed 12/12 test groups (including patient ownership/role checks,
booking and report-ticket races), 41/41 public tables retained RLS, and
the doctor file gate remained off after the temporary race fixture.
No new browser or hosted Supabase verification was performed.
Earlier 3.7 checks remain attributed to the original combined baseline.

Enrollment, guardian identity, emergency expansion/delivery, evidence
operations, organization/policy controls and persistent hospital notifications
remain separate P0 tasks. No P1/P2/AI, hosted changes, deployment, or
automatic merge. Keep all existing live-feature gates intact.

# Phase 3.9A update (2026-12-22)

## Current state

- Branch: `feature/phase39-a`
- Baseline: `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`
- Early shared interface checkpoint: `198623945d4b1366e7636f8eae26d32e0a632a32`
- Phase 3.9 implementation is published for review. New migrations are not registered or hosted.

## Implemented

- Default-off Portal adult patient enrollment Edge boundary; confirmed Auth identity and phone, server-side CNIC/passport normalization and HMAC, exact consent versions, rate limiting and idempotency fingerprint passed to B transaction.
- Authoritative enrollment policy/version guard and transactional consent validation helper.
- Default-off doctor enrollment context endpoint for confirmed identity and approved hospital choices.
- Main Admin action-bound fresh-password operation challenge and service-only confirmation for organization status, policy version, and investigation closure.
- Exact emergency session/category helper and scoped durable notification fanout for matching hospital admins.
- Phase 3.9 migration digest ledger and rehearsal runner ordering support.

## Live gates and owner dependencies

- Patient enrollment remains disabled until Zainab confirms and implements the B transaction signature, duplicate ownership behavior, schema fields, consent ledger behavior, and disposable DB integration tests.
- Doctor enrollment remains disabled until Fatima integrates the context and confirms evidence path/receipt integration; evidence scan, quarantine, retention and cleanup remain required.
- Main Admin UI integration requires Ayesha to consume the operation interface. D must confirm policy controls and investigation workflow.
- B must call the emergency category helper using row-derived patient/category, and D must confirm emergency notification presentation and recipients.
- C/D must verify hospital appointment notification coverage and reschedule semantics against the transactional booking bridge.
- No live migration, production deployment, or live enrollment was run.

## Verification

- Vitest: 356/356 passed.
- Focused enrollment/login guard: 19/19 passed.
- ESLint: passed.
- TypeScript: blocked by existing missing `pdfjs-dist` dependency in `src/areas/admin/evidencePdf.ts`.
- Combined PostgreSQL rehearsal: blocked before migrations by stale Phase 37 digest for `supabase/migrations/20261219121700_a_enrollment_service.sql`; file left unchanged.
- Production build: portal build completed; admin build blocked by missing `pdfjs-dist`.

## Next

1. Get B/C/D owner review of `PHASE39A_INTERFACE_DECISIONS.md` and confirm the exact handoffs.
2. Resolve the existing baseline rehearsal digest discrepancy and run Phase 38 then Phase 39 in disposable PostgreSQL.
3. Add B transaction and D/booking integration tests after owners confirm contracts.
4. Keep all gates disabled until required live activation verification is complete.

## Phase 3.9 A/B registration review, 2026-12-22

Local feature/phase39-a-registration at 5b1b9e9 on combined 7b2541f.
Added 155000, aligned the Edge payload and seven named arguments, and
verified the version guard, active patient role, rollback, rate limiting,
exact replay and conflicts. Updated B's SQL fixtures for appointment
integrity and privileged audit assertions. No booking or emergency DTO
changes. See PHASE39A_INTERFACE_DECISIONS.md section 1.

Baseline reproduced 22P02 and 23514. Disposable PostgreSQL 15.20 on
Windows using the local native launcher with the combined rehearsal
body and all digest checks passed 20 groups across 44 inputs. This
includes the real handler and argument serializer with synthetic Auth
and direct named SQL under service_role. npm ci and npm run check passed
with TypeScript, lint, 379 Vitest cases, both builds and 4 artifact tests.
No Deno, browser, PostgREST or hosted run. No push or deployment.
Keep enrollment disabled pending B and coordinator review, approved
policy content and end-to-end hosted verification.

## Phase 3.9R-A correction review, 2026-12-22

Branch `feature/phase39r-a`, exact combined baseline 7b2541f. The final
0195845 enrollment alignment supersedes the earlier standalone patch.
Zainab's 95d690b transaction is authoritative for this review. Added
rate and policy guards, admin fixes (50c093f), confirmed evidence intake
and cleanup (4368b4f), emergency matching, recovery and login-bound
category checks (84507f5). A approves 154000 on this baseline.

49 inputs and 30 PostgreSQL groups passed. TypeScript, lint, 381 Vitest
tests, both builds, four artifact tests, nine Deno checks and five Deno
handler tests passed. See [handoff](PHASE39R_A_HANDOFF.md) for compatibility
tests, test environment, exact review order, dependencies and limitations.
No hosted migration, deployment or integration merge. Next review B's ID
format, C's confirmation UI, D's settings enforcement, the trusted scanner
and policy content before any activation.

## Phase 3.9R-A final coordination, 2026-12-22

Published implementation 5e6ab10 remains intact on feature/phase39r-a.
Regression commit f7150de verifies the callable B signature, conflicting
new key and atomic rollback through the final audit write. No migration
changed. A accepts B 95d690b and approves the 154000 trigger removals.
D's report supports the scoped booking strategy. Separate D signoff and
hospital emergency delivery remain open.

Final local checks passed with 49 SQL inputs, 35 groups including all five
original D scenarios, 381 Vitest, 128 Node, 4 artifact, 4 browser release,
5 Deno and 28 focused C/D compatibility tests. Both builds, TypeScript,
lint and nine Deno entry points passed. See [final handoff](PHASE39R_A_HANDOFF.md)
for reproduction, the corrected temporary copy, owner actions and live
verification blockers. The coordinator should preserve A's expanded fixture
and apply B 156000 once after A. No shared merge or hosted actions.

## Phase 3.9R-A remaining P0 backend review

Branch feature/phase39r-a from 9a1ccd6. See [P0 handoff](PHASE39R_A_P0.md)
for the B, C and D contracts, scanner provisioning and activation blockers.
Added 155600 private hospital emergency delivery and 155700 default-locked
runtime policy. Connected confirmed Portal continuations, Admin scope checks
and the service-only Edge gateway to a Windows AMSI worker. Code through
52b341c passed 38 disposable PostgreSQL groups, 384 Vitest, 128 Node,
4 artifact, 4 release and 8 Deno tests including a real local antivirus scan.
TypeScript, lint, both builds and ten Edge entry checks passed.
B still owns ID generation and retry minimization. C and D need UI wiring.
No adjustable settings approved. No hosted changes or integration merge.

## AI quota review, 2026-12-23

Prepared the [Cron and billing runbook](AI_PGCRON_AND_SPEND_CONTROLS.md)
for e4db8b9. Rechecked 55 input digests, 48 deployment files, 10 hosted
handler tests and TypeScript successfully. Read-only provider inspection
found pg_cron available but absent. No deployment, provider call or
activation. Confirm the target and approve retention, rollout isolation,
monitoring and spending controls before any live change.

## PR #10 review corrections

Removed the authenticated grant in the unapplied first AI source and
rejected NULL tasks on both sides of the quota lock in the second.
The two new regression checks failed on 9df9aa2 and passed after correction.
Verified 55 source hashes, 48 deployable hashes and byte equality of all
46 existing integration/team migrations. Disposable PostgreSQL 19 passed
36 groups with local cron stubs. All 10 focused AI tests and TypeScript
passed. Hosted read-only inspection found neither AI migration applied.
Keep AI off pending review of the revised hashes and separate staging,
scheduler and spending approvals. No hosted mutation or merge.

## Reviewed patient policy publication

Prepared [the patient-only handoff](review/fictional-consent-v3/README.md)
from e2a08d8 on integration/team 33862b6. Verified exact approved bytes.
All 37 disposable PostgreSQL groups and 31 focused Vitest checks passed.
The publication test uses synthetic reauthentication sessions. No hosted
writes. The Administration panel is read-only. D needs protected publication
wiring, B needs the Portal consent and confirmed-session handoff, and A
needs the controlled Auth rehearsal. AI and doctor gates remain separate.

## Controlled fictional patient enrollment server allowlist

- Reviewed PR #15 at `7708dbdf122fac03014faa9bb687788dd271578c` against `integration/team`. Its earlier commit `590a7ef` adds the B frontend UUID gate and stale-consent reset; the head adds progress notes. The UUID check is client-side only, so A's server allowlist below remains necessary. PR #15 was not merged.
- Added an independent server-side `CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST` check keyed to authenticated Auth UUIDs. Empty or malformed configuration denies all. With the global gate on, any authenticated identity outside the explicit list is rejected before rate limiting, policy access, or registration RPC calls.
- Amina's verified Auth UUID was not supplied in the reviewed materials. The allowlist remains empty by default. No hosted secrets or function were changed; hosted activation remains disabled.
- Focused Edge tests: 8/8 passed. Changed-file ESLint passed. `tsc --noEmit` passed after reinstalling dependencies from the committed lockfile with lifecycle scripts disabled; the earlier `pdfjs-dist` errors came from the incomplete local install.
- Deployed the restricted Edge handler to production as version 7 with JWT verification enabled. The global activation secret remains false and the server allowlist secret is unset, so the hosted handler denies all enrollment identities. An unauthenticated hosted request returned HTTP 401 at the JWT gateway. Amina's allowed-ID case has only local unit coverage until her verified Auth UUID is provided; no authenticated hosted allowlist case was run.

## Hosted controlled patient recovery correction (review only)

Based on integrated PR #17 commit 7af5f7c3937b3ec6b07325a61cc8b408d327143d.
The Portal Create account route now offers native Supabase email recovery or
independent password sign-in for the configured fictional patient identity.
The isolated in-memory Auth client verifies the exact UUID and confirmed email,
retains the enrollment session through consent and the existing Edge RPC, and
clears it on completion or route exit. Normal role login, phone verification,
Admin, the Edge Function, migrations, and all server gates are unchanged.

Before hosted testing, authorize the exact recovery redirect
https://carelink-portal.netlify.app/signup/patient in Supabase Auth URL
Configuration, retain the existing production Portal settings, and deploy the
reviewed Portal only. Use a newly sent native recovery link; the invite link is
not reused. Email delivery and the live recovery/registration transaction must
still be verified. Keep enrollment closed until the bounded approved test window.

Verification: 42/42 focused Vitest checks (8 files), TypeScript and changed-file
ESLint, both configured synthetic production builds, and 4/4 artifact checks
passed. Tests simulate native Auth responses; no live email, hosted database,
feature gate, secrets, or deployment changed. No shared branch merged.

### Hosted controlled patient enrollment — absent Auth phone representation

- The Auth API may expose an absent phone as an empty string rather than null. The original enrollment handler incorrectly denied that representation even when email was confirmed and the exact UUID was in both controlled allowlists.
- Treat only null and the empty string as absent for an unconfirmed Auth phone. The confirmed-email requirement, both UUID allowlists, matching of any nonempty Auth phone, confirmed-phone matching, rate limits, consent validation, and transactional registration remain unchanged.
- Added a focused regression that reproduced the prior 403 and passed after the fix, including denial of unconfirmed email, mismatched phones, anonymous users and missing email-only exception.
- No frontend, migration, global gate or hosted deployment changes. Live confirmation remains pending.
# Doctor Auth password recovery | 2026-12-24

Started `feature/doctor-password-recovery` from current `integration/team` at
`46bad82` in a clean worktree. Added a doctor sign-in recovery link and a
separate non-persistent Auth client. The native, expiring email recovery
session must prove a confirmed non-anonymous identity before password update;
the route signs out afterward and never assigns a role or calls enrollment.
Doctor enrollment, evidence review, scanner and phone gates were not changed.

Verification: focused Auth adapter and route tests 8/8 and ESLint on changed files passed.
`git diff --check` passed. Full TypeScript is blocked by the installed
dependency tree lacking `lucide-react` declarations; no diagnostics point to
this change. Portal build is blocked by missing `core-js/internals` files in
the shared dependency tree. A clean `npm ci` did not complete in this worktree,
so no production build is claimed. Hosted recovery delivery is unverified.

Remaining: Fatima must provide her exact existing Auth email/UUID and controlled
phone privately. Add `/recover/doctor` to the hosted Auth redirect allowlist,
coordinate frontend rollout with Fatima, and verify email delivery and password
sign-in against that exact identity. Keep doctor enrollment closed until the
scanner endpoint and synthetic scanner checks pass. No commit, push or deploy.
# Final backend pass | 2026-12-24

Fetched `integration/team` at `efd1ecaf0451da52966c6ac841b171ff1a6561f4` and
continued doctor recovery on `feature/doctor-password-recovery-final`. Tightened
the PR #18-style native recovery flow to require the configured exact Auth UUID
in `VITE_C_DOCTOR_RECOVERY_USER_ID`. Blank/malformed configuration disables the
request and route; the recovered confirmed, non-anonymous identity must match
before a password can change. No role or enrollment calls exist in this path.

Added [final hosted backend runbook](review/FINAL_HOSTED_BACKEND_RUNBOOK.md)
with scanner/phone gates, controlled Gemini activation, acceptance steps and
rollback. The latest read found the hosted AI server gate unexpectedly true
while acceptance was pending. Set it back to false and verified the readback;
no Gemini key/model, phone, enrollment, scanner, patient data or quota setting
was changed, and no AI request was made.

Final UUID-bound adapter/route tests passed 10/10; changed-file
ESLint, full TypeScript and Portal build passed using the repository dependency
install through a temporary junction. Fatima's exact email and UUID are still
required privately. Keep the doctor recovery ID environment blank until Fatima
and the Portal rollout owner confirm them.

## Cloudmersive doctor evidence scanner, 2026-12-25

Switched the internal `a-evidence-scan` function from the Windows worker URL to Cloudmersive's Virus Scan API. The service-role caller check, PDF/JPEG/PNG signature validation, local SHA-256 and fail-closed receipt rules remain. Public doctor evidence is capped at 3,500,000 bytes in UI and Edge code; migration `20261224120000_a_doctor_evidence_3_5mb.sql` applies the same private Storage limit. The Cloudmersive key is server-only as `CLOUDMERSIVE_API_KEY`.

Cloudmersive secret presence was verified without reading its value. The live `CARELINK_SCAN_ENABLED` setting is false. After syncing to the integrated branch, the 20261224120000 A migration was applied and `a-evidence-scan` plus `a-doctor-enrollment` were deployed as active version 19 with JWT verification on. Scanner, doctor enrollment and evidence review gates remain false. A live unauthenticated scan request returned HTTP 401.

Deno scan tests passed 4/4; Deno entrypoint check passed; doctor onboarding Node tests passed 16/16; `git diff --check` passed in the scanner worktree. Full npm typecheck/Vitest were unavailable because dependencies were absent; an `npm ci` attempt stalled and was stopped. Synthetic provider responses were used. No document bytes were sent to Cloudmersive.

Added a Deno stage test proving a rejected scan returns unavailable before any evidence Storage write or enrollment RPC. A proposed temporary fixed-fixture live test route was stopped by automatic review before any command ran; no test token/function was created. Live clean/EICAR/oversize/provider-key checks remain incomplete because the production scanner requires a service-role bearer and enrollment is closed. Do not expose that bearer in chat/frontend or open enrollment as a shortcut. No file bytes were sent to Cloudmersive. Keep gates off until a staging or approved internal path can exercise the live provider and confirm no Storage write on failure. See [Cloudmersive rollout](review/CLOUDMERSIVE_EVIDENCE_SCANNER.md).

## Email-only doctor enrollment | 2026-12-25

Added a Portal Auth signup start that sends a Supabase email confirmation and resumes only the native signup session at `/signup/doctor` using an isolated non-persistent Auth client. Existing accounts can continue with confirmed email/password. No phone is collected, submitted or stored. Server context, stage and completion require the email-only gate, confirmed non-anonymous email and the same Auth/session-bound one-use evidence grant. SQL rejects an existing profile to prevent re-enrollment. Licence review and optional affiliation approval remain separate; email confirmation does not grant clinical privileges.

Synced this flow onto the current `feature/core-security` branch with its Cloudmersive scanner contract. The scanner remains capped at 3,500,000 bytes in UI, Edge and Storage. Added migration `20261224000400_a_doctor_email_only_enrollment.sql`; migration `20261224120000_a_doctor_evidence_3_5mb.sql` is already in the integrated branch. Existing phone-required context/reservation overloads are revoked from `service_role` after the new email-only overloads replace their call sites.

Verification: 38/38 focused Vitest tests passed, TypeScript passed, changed-file ESLint passed, Portal production build passed, and Deno scanner/enrollment-stage tests passed 5/5. `git diff --check` passed. Applied migration `20261224000400_a_doctor_email_only_enrollment.sql` to CareLink production with explicit approval. Deployed `a-doctor-enrollment-context` v19 and `a-doctor-enrollment` v20 with JWT verification enabled. The remote migration ledger confirms 20261224000400 is applied; unauthenticated calls to both functions return 401. Existing scan, enrollment and context gates remain false; no secret values were read or changed. The Netlify Portal bundle and Vite UI flag have not been deployed. Before opening enrollment, verify Auth email confirmation and `/signup/doctor` redirect settings, then complete the clean/EICAR/oversize/wrong-key synthetic scanner checks. Keep enrollment closed until those pass.

## Doctor scope handoff | 2026-12-25

Submitted the formal approval on PR #30 at the reviewed head: https://github.com/zainabikram002/Carelink/pull/30#pullrequestreview-6501064064. PR #32 carries the doctor email-only enrollment and Cloudmersive scanner changes; current branch head is `7ef77ba` (`test(doctor): assert email-only enrollment payload`), pushed to `feature/core-security`: https://github.com/zainabikram002/Carelink/pull/32. Doctor tests were corrected to assert the no-phone payload and passed 125/125; TypeScript and Portal production build passed in the synchronized worktree.

Doctor code in this branch includes email-confirmed signup without phone collection, guarded doctor sign-in/session-role checks, doctor dashboard route shells and active-workplace checks, affiliation requests that remain pending until approval, private evidence upload and admin review wiring, fail-closed Cloudmersive scan handling (3.5 MB PDF/JPEG/PNG with signature/hash checks), and source-linked doctor AI history organization restricted to active appointment access. The AI feature organizes already-authorized facts; it does not create diagnoses. Patient AI/Gemini code was not changed.

Production remains closed: scan, doctor enrollment, enrollment context and evidence-review gates read false. Cloudmersive secret presence is configured, but live synthetic provider checks have not been completed. Netlify CLI/credentials were unavailable here, so the Portal bundle and production Vite email-only flag are not deployed or confirmed. No doctor account was created, and no evidence was marked verified. Phone-dependent workflows remain gated. `CARELINK_AI_HOSTED_ENABLED` is a shared server flag already set true; do not change it for a doctor-only release without checking its impact on patient AI.

## Migration release reconciliation | 2026-12-25

Reconciled the release cut after the five migrations added after Phase 3.9. The source ledger now covers 60 inputs (55 previously recorded plus three patient and two doctor migrations); the grouped deployment manifest contains 53 SQL files. `scripts/promote-hosted-migrations.mjs` and the promoted rehearsal enforce those counts. The rehearsal now verifies every source and deployable manifest digest against its file before applying the set.

Updated `a_doctor_continuation.sql` to exercise the email-confirmed doctor enrollment overload and assert that service_role cannot execute the legacy phone-dependent overload. Disposable PostgreSQL 19 rehearsal passed with 53 migrations applied, 37 SQL groups passed, 0 failed, and RLS enabled on 41/41 public tables. No hosted migration, enrollment gate, scanner gate, or Netlify deployment changed.

## PR #32 integration conflict resolution | 2026-12-25

Merged the latest `integration/team` update containing PR #30 and resolved the only content conflict in `scripts/rehearse-promoted-migrations.mjs`. The runner retains the 60-source validation and verifies all 53 deployable entries and their hashes against `HOSTED_DEPLOYABLE_MIGRATIONS.csv`; it does not revert to PR #30's intermediate 51-file count. Re-ran the full disposable PostgreSQL 19 rehearsal after the merge: 53 migrations, 37 SQL groups passed, 0 failed, RLS 41/41. No hosted changes.

## PR #33 doctor consent review corrections | 2026-12-25

Updated the consent source and Doctor onboarding display to the exact five-paragraph wording requested in review. Migration `20261225100000_a_doctor_verification_consent_policy.sql` rotates the current policy in one transaction, preserves history, rejects a same-version digest mismatch, and permits an idempotent retry. Updated the current-policy SQL fixture and the 61-source/54-deployable promotion manifests and rehearsal counts.

Disposable PostgreSQL 19 rehearsal passed with 54 migrations, 38 SQL groups, 0 failures and RLS 41/41. The rehearsal exercised publication against an empty policy table, migration retry, and retirement of an existing current policy while preserving its row. `npm run typecheck`, Vitest 534/534, focused Deno context tests 6/6, and the Portal build with the enrollment flag enabled passed. No hosted migration or secret was changed; enrollment and scanner gates remain false pending approval and corrected Portal deployment.

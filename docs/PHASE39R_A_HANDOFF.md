# Phase 3.9R-A review

Base `7b2541ffc65da888000c336877124480b22c89b8` on `review/phase39-combined`.
Branch `feature/phase39r-a`. Review only. No hosted actions or gate changes.

[Current contracts and activation blockers](PHASE39A_INTERFACE_DECISIONS.md)
supersede earlier A handoffs and the local standalone registration patch.

## Integration order

Keep all 43 baseline inputs, including the reviewed 154000 correction.
Run A 155000 (policy locking and rate checks), 155100 (action confirmation),
155300 (emergency resolution), 155400 (doctor evidence) and 155500
(category binding), then B 156000 from `95d690be59a3c43246bfd2be52a9ce4a2598ea81`.
Use the final branch tree. Do not cherry-pick the earlier draft 27c9c92
in isolation. B owns the only callable patient registration transaction.

B and A both touched the rehearsal script and B combined fixture. Preserve
B's registration cases and A's extra private_reason fixture and scoped
audit assertions. Run B's migration exactly once. The A runner checks
SHA-256 `af3e02b1ee37f701f77adca6aaa7a5ad410489112830579504a54ff35290a4fc`
against the local B file or its Git blob if absent. Fetch the published B
ref first on a shallow checkout. No network request is made by the runner.

## Final coordination on 2026-12-22

A's final regression commit is `f7150de15a761217b85e58a52abc4539bf95082d`.
The following documentation commit records the results. All migration files
are byte-identical to the previous published A tip `5e6ab10`. The approved
combined baseline remains an ancestor. No branch merge was performed.

| Source | Migration in supabase/migrations | Decision |
| --- | --- | --- |
| Review | 20261222154000_review_phase39_hospital_delivery.sql | A approves retaining both trigger removals |
| A | 20261222155000_a_patient_registration.sql | Lock current policies, check rates and deny old RPC grants |
| A | 20261222155100_a_admin_confirmation.sql | Qualify security_flags.kind and assign result from local receipt |
| A | 20261222155300_a_emergency_identity.sql | Verified ID plus phone matching, one-use references and scoped recovery |
| A | 20261222155400_a_doctor_evidence.sql | Confirmed Auth session and consent checks, evidence reservation and cleanup |
| A | 20261222155500_a_emergency_category_binding.sql | Require the actual doctor login and private justification |
| B | 20261222156000_b_patient_enrollment_contract_correction.sql | Sole service-callable registration implementation |

The two ambiguous expressions in 150100 are corrected through 155100.
D's five original confirmation scenarios passed unchanged. Preserve the
original 150100. The combined 154000 removes the two A hospital triggers
but does not implement a new emergency feed. D's report supports C's
private booking feed alone. A separate D approval for 154000 is still
unconfirmed. Keep hospital emergency fanout disabled.

A accepts B's exact fingerprint and atomic role assignment. The ordered
input is JSON.stringify({identityHash, registration, consentVersions}),
using the lowercase hex HMAC identity digest, eight normalized registration
fields and versions ordered terms, privacy, emergency. The Edge checks all
three consent booleans and removes them before the RPC. The UUID pair is
the separate retry key. The [full contract](PHASE39A_INTERFACE_DECISIONS.md)
defines the exact order and failure codes. The new test checks pg_proc for
a single service-callable signature, rejects a different key for the same
owner, and injects an audit failure after role and receipt insertion.

## Final checks

- Disposable PostgreSQL 15.20 applied 49 verified inputs. All 30 standard
  groups and five original D scenarios passed. Used a temporary Windows
  native initdb/pg_ctl launcher with the combined runner and synthetic
  Auth and Storage fixtures. All 41 public tables had RLS enabled.
  Doctor report downloads stayed disabled.
- Run `node scripts/rehearse-phase37.mjs --phase38 --phase39` after installing
  the locked booking test dependencies and fetching the B ref. For the five
  additional scenarios, use D's unchanged supabase/tests/d_admin_confirmation.sql
  from `092e4866971001a4daf4fa2828985d084cca957a` in the disposable
  runner. After each A scenario except setting and policy, run D's fixture
  with the same carelink.test_case. The five values are flag, hospital,
  laboratory, expired and stale. Each fixture rolls back.
- `npm run check` passed TypeScript, lint, 381 Vitest tests, both builds
  and four artifact tests. `npm run test:release` passed all four offline
  Playwright checks. The doctor and booking Node suites passed 128 tests.
- Deno 2.9.9 checked all nine A entry points. Five tests passed with
  `deno test --no-lock --node-modules-dir=none supabase/tests/a_phase39r_edge.ts`.
  The Deno tests simulate network responses. The separate PostgreSQL test
  invokes the real Edge handler with named SQL arguments and simulated Auth.
- A disposable source copy with C `01e87bd7d041a29557c45784240ba4960770f2ef`
  and D `092e4866971001a4daf4fa2828985d084cca957a` passed TypeScript
  and 28 focused tests in five files. The first copy omitted the root
  Playwright configuration. Restoring the tracked configuration fixed
  that copy's typecheck without changing project code.
- No hosted Auth, PostgREST, scanner, Storage or scheduler verification.
  The live gates remain disabled.

## Review requests

- Zainab, A accepts your eight-field registration object, exact fingerprint,
  version guard and patient role transaction. Please review ID format and
  duplicate retention of personal fields before activation.
- Ayesha, use the action-bound receipts and nested flag history. Confirm
  numeric bounds before provisioning and wiring runtime enforcement.
  Retain the scoped booking feed. Review emergency delivery separately.
- Fatima, request confirmed phone alongside the ID for manual emergency
  matching and handle closed recovery separately. Use the confirmed Auth
  continuation. Doctor completion now requires the verified login through
  A's service. Keep initial signup, evidence and emergency routes gated.

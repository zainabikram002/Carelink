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

## Verification on 2026-12-22

- npm ci and npm run check passed with strict TypeScript, lint, 381 Vitest
  cases in 58 files, both production builds and four artifact checks.
- Disposable PostgreSQL 15.20 passed 30 groups with 49 inputs. Used the
  combined rehearsal body with a Windows native initdb/pg_ctl launcher,
  preserving source digest checks and synthetic Auth and Storage fixtures.
  Re-run with `node scripts/rehearse-phase37.mjs --phase38 --phase39`
  after installing the locked booking test dependencies. The 30 groups
  include seven admin scenarios, a security rerun after all corrections,
  the Edge handler and named SQL with injected rollback, the B combined
  test and an independent emergency fixture run. RLS was enabled on all
  41 public tables. Doctor report downloads remained off.
- Deno 2.9.9 checked all nine A index.ts entry points with
  `deno check --no-lock --node-modules-dir=none`. Five handler tests
  passed with `deno test --no-lock --node-modules-dir=none supabase/tests/a_phase39r_edge.ts`.
  Auth, RPC and Storage responses in the Deno tests were synthetic.
- A disposable compatibility copy of 84507f5 with selected C 01e87bd and
  D 092e486 source/test files passed TypeScript and 28 tests in five files.
  This check preceded the final B alignment. No integration merge.
- No browser, hosted Auth, PostgREST, scanner, Storage or scheduled job
  verification. Keep live controls disabled.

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

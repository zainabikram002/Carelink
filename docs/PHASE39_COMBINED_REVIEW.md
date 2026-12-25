# Phase 3.9 combined review — BLOCKED for release

Owner/coordinator: Fatima. Approved starting baseline
`97b2d9d2bf88e9336e9b96eff40178ea39fe604b`.

All published tips imported from the verified team bundle and retained as
ancestors of the separate review branch:

- A: `27332eab2f486550c56f76fce2615eaf252a6fac`
- B: `ceec8f93e809c21a54c3c329f1590ac27e9652df`
- C: `4f66a0dbf6168a2b7c64de0b893171453df44869`
- D: `c6b376617afc667ddcf3fb55734b65ea98d6feac`

Only rehearsal script merges conflicted. Reconciled order: 33 Phase 3.7
inputs (including the existing staged C drafts), four Phase 3.8 inputs,
then A 150000/150100/150200, B 151000, C 153000, proposed review-only 154000.
No previously published migration was edited. The combined manifest uses
SHA-256 of the exact published Git source. The old Phase 37/38 manifest
digests match the imported baseline; A's Phase 39 ledger's 150200 digest
does not match its published byte sequence (expected 0164f043...a3e732f6,
actual ec50a5fb...7e00b4). The new ledger records the actual checked source
separately; A must review the discrepancy. No integrity check was bypassed.

## Integration corrections made in this branch

- A booking RPC transport now allows precisely the two C hospital feed
  RPCs on the Admin site only. Server permission/workplace checks remain
  authoritative; the Portal transport rejects both.
- D hospital feed cache includes its full existing UI scope, and the
  shared session provider clears caches on session replacement.
- A/C emergency-open receipts now carry the server-confirmed patient
  reference, never the temporary scan reference. C checks the returned
  emergency workplace and uses that confirmed reference in view/detail
  validation. The legacy provisional Edge adapter also requires the
  returned patient reference. No emergency route activated.
- Added proposed integration-only migration 20261222154000. A's new
  hospital booking trigger duplicates the C private feed and writes
  appointment IDs to public.notifications, whose existing access rule is
  user-only, not the active hospital context. The same concern applies to
  A's new hospital emergency notification trigger. The corrective migration
  removes those two proposed trigger registrations only, preserving the
  existing patient/doctor/Main Admin paths and the C scoped feed. A and D
  must confirm this choice and an appropriately scoped hospital emergency
  delivery contract. Do not apply the earlier A source in isolation.
  The review-only migration slot requires owner approval before promotion.
- No role or live feature gate was broadened; no hosted deployment.

## Findings requiring owner corrections

A + B (registration, highest priority): A's actual Edge call uses seven
named RPC parameters (owner, request ID, hash, hash version, fingerprint,
registration, versions), B's function has four. The A registration JSON
contains Auth-derived email but not B's expected consents object; B rejects
extra fields. B does not invoke A's authoritative policy guard or create
the A-owned patient role; its retry compares only parts of the input.
Agree one signature, normalization, transactional role/profile/patient
writes, exact-request fingerprint and current consent version handling.
Keep enrollment off and test the full chain including wrong identity,
same-key conflicting retry, rolled-back partial writes, duplicate identities,
unconfirmed Auth, exact retry, policy changes and rate limiting.
B's unmodified SQL test actually fails in the registration function:
SQLSTATE 22P02 (invalid JSON input 'consents'). Parenthesize the JSON
extraction before subtraction of allowed keys, then correct any further
failures. The separate unchanged emergency fixture actually fails 23514 on
access_sessions_check: its purported appointment grant lacks a real
appointment_id. Use a valid fictional appointment plus explicit private
emergency category setup; confirm denial/audit as the intended login.
Do not drop/relax a database constraint to accommodate a fixture. Tests
must be run under the correct roles; do not claim the entire B SQL suite
passed from the unit tests.

A + D (admin): D's proposed adapter calls a-admin-action, which A does
not implement, and reads a_admin_get_operation_settings, which A does
not provide. D's platform_setting numeric DTO differs from A's
policy_version/hash DTO. A provides prepare operation, a-login-guard
action-bound confirmation, and a_admin_get_operation_policies. The
investigation RPC takes p_flag_id and returns a flag object with notes;
D expects flag_id and a flat notes array. Agree the PRD numeric settings
contract separately from policy versioning. Wire organization and flag
close to the actual A action-bound service; check returned receipt and
history projection. Review and test normal/wrong role, expired/replayed
challenge, stale expected state, organization suspension and session
closure. D controls remain disabled outside disposable local rehearsal.
The new A SQL functions have not received dedicated end-to-end tests yet.

A + C + B (doctor and emergency): A's context service and C confirmed
registration adapter are present, but the actual non-mock onboarding
route remains gated. Need auth continuation, safe evidence intake,
authoritative consent version and scanner/quarantine/rate-limit/cleanup
verification before activation. The emergency reference mismatch is
corrected here; B's scoped reader still needs production composition with
A's verified identity resolver and metadata-only closure state. B's
active-only load cannot supply a closed outcome receipt. Keep the route
disabled until the combined B SQL, identity matching and UI tests pass.
No ordinary appointment grant can substitute for emergency scope.
Doctor attachment downloads remain default-off; P1/P2 and AI deferred.

## Actual combined verification

Commands executed on Linux using the existing locked dependency tree:
- `npm test`: 377/377 Vitest, 58 files, after integration corrections.
- `node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts`:
  128/128 passed.
- `npm run lint`: passed.
- `npm run build:portal`: passed.
- `npm run typecheck`: exit 2, existing missing pdfjs-dist dependency and
  related implicit-any error in evidencePdf.ts. Full build, Admin build,
  build artifact and strict site isolation not verified on this candidate.
- `node scripts/rehearse-phase37.mjs --phase38 --phase39`:
  all 43 SQL inputs applied on disposable local PostgreSQL; 17 groups passed,
  2 failed (B original registration/emergency combined test and the diagnostic
  isolated emergency portion of that same unchanged test). The second
  diagnostic is deliberately additional, not a bypass of the first failure.
  The C scoped feed and new trigger regression passed. Combined booking
  contention, doctor-ticket contention, seed and reviewed prior SQL groups
  passed; 41/41 public tables have RLS and doctor download gate remains false.
  Synthetic Auth/Storage fixtures are not hosted Supabase verification.
- Focused post-correction Vitest: 23/23, included in full count.
- `git diff --check`: passed.
- Browser, Deno, separate 500-race stress suite and hosted checks not run
  on this increment. Do not reuse teammates' separate check counts as
  combined results.

Next: publish this as a review candidate only after local Windows build
verification. A/B/D should coordinate corrective increments against this
exact candidate, without changing shared branches, existing migration
sources or actual deployment settings. No merges to main/integration/team.

# Phase 3.8R combined integration review

Owner coordination: Fatima (C). Review baseline:
`cf5c3f80766ebfcd2735238632df4009ba0bf8a0`.
Input refs from the verified team bundle:

| Module | Exact commit |
| --- | --- |
| A | `b3f0f78c978e793fb219add81f7f96ef387b186c` |
| B | `18c2902ea0aceaa70dfb3b4988d950e0bea08cd6` |
| C | `a6c36525648d0facac42e24ba4305aea16c79f5d` |
| D | `2aaf2d8ae305233ae608e5bdeef30737f68e434e` |

All four tips are ancestors of this candidate. A already includes C.
The B merge conflicted only in the shared rehearsal runner and build
assertions; kept the A/C superset, including B's patient activity assertion.
D merged cleanly. No owner application features were removed. The latest
four C P0 drafts remain unpromoted. Only four new Phase 3.8 migration
sources were added by owners; no existing migration was edited.

## Local database result

The original 33-entry manifest verified byte-for-byte against the supplied
Git tree. The digest failure reported in A's other worktree did not reproduce;
do not replace an expected digest just to pass a modified source. Verify a
clean checkout with the repository's LF attributes before investigating any
remaining mismatch. A new four-entry Phase 3.8 ledger locks the additional
source digests; the rehearsal checks both ledgers and applies 141000, 141100,
144000, 144100 in order. Run locally with:

    node scripts/rehearse-phase37.mjs --phase38

Initial rehearsal: 37 inputs, 14 groups passed, one failed. The A evidence
test expected FORBIDDEN for suspension, but the existing require_login
correctly denies that inactive login with UNAUTHENTICATED. Corrected the exact
test expectation, separated the synthetic doctor and reviewer identities,
and added denial for a closed verification case. No authorization RPC,
migration, or Edge handler was weakened or changed.

Rerun: 37 inputs; 15/15 groups passed (A enrollment/security, B laboratory
lifecycle, D admin, activity, evidence confirmation, C workspace/exact grant,
seed, booking contention and doctor ticket contention included). All 41/41
public tables have RLS enabled; the doctor report gate was false afterward.
The separate booking SQL harness also passed 33/33 groups including 500
overlapping schedule creation races. These use disposable PostgreSQL 19 with
fictional data and simulated Auth/Storage metadata, not hosted Supabase.

## Frontend and runtime checks

Linux, Node 24.24.0; reused existing dependencies for unchanged packages.
- Full Vitest: **348/348** in 49 files.
- Standalone doctor/booking Node: **126/126**.
- ESLint: completed without diagnostics.
- Source whitespace check and migration cutover emitter passed.
- Strict TypeScript initially blocked by absent `pdfjs-dist@6.5.438` and
  its associated inferred type in D's new PDF renderer. Do not replace the
  real package with a stub or remove the renderer to obtain a green build.
- Production builds, artifact/strict site isolation and browser checks
  require the actual locked dependency. The available Chromium launcher has
  no underlying browser binary; Deno is not installed. Teammate independent
  results are not a substitute for combined-candidate results.

## Review/release gates

This is a combined review branch, not a release or an authorization to apply
SQL. Keep mock/local testing, all feature gates default-off, and the P1/P2/AI
work out of this candidate. The professional evidence and doctor download
paths require their approved service and isolated Auth/Storage/Edge
verification before enabling. A+B must agree transactional adult enrollment,
confirmed identity and consent/retry semantics; minor/guardian support stays
disabled. A/C must connect confirmed doctor identity, safe directory and
evidence intake after scanner, rate limit and cleanup verification.
Organization status, policy reauthentication, investigation history/closure,
persistent hospital booking notification routing, and emergency matching and
category-read authorization still need their respective owner contracts.
No hosted migration, deployment, main/integration merge or push was
performed in this workspace.

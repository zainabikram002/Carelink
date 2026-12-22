# Phase 3.9R — isolated combined review (22 December 2026)

Review candidate only; no hosted, production, or shared-branch activation.
Approved base: `7b2541ffc65da888000c336877124480b22c89b8`.

## Source heads (verified from complete Git bundles)
- A: `e9488ba09e34359134623fd1aed6a2f64a74d99e`
- B published: `95d690be59a3c43246bfd2be52a9ce4a2598ea81`; local correction `d6f38315b851f86174f3d253a3fca75eaa905195`; local completion `2b4b5810e77dc6df6ad9522918540a39ec0dfe46`
- C: `14dc96da334048610e22e287e48d5f3f3164a13a`
- D: `a503007a9aad6f198859c929c2d89dba4b8560c0`

Each is an ancestor of the combined review. No published migration was changed.
The local unpublished 156200 migration incorporates A's independent structured
comparison digest and backfills before removing redundant registration and consent
JSON. It preserves the original HMAC and the one-service-callable RPC. Existing
CareLink IDs and returned IDs are preserved on retry; new enrollment generates
the PRD-compatible grouped alphabet. Exact receipt retention lifetime remains
subject to agreement; no arbitrary deletion schedule has been introduced.
A's stricter recovery and workplace checks, C's composition, D's scoped feed,
B's corrected emergency fixture, and the approved 154000 notification correction
are retained. The rehearsal ledger applies the B migrations once.

## Independent verification in the combined tree
Node v24.24.0, npm 11.21.3; embedded disposable PostgreSQL 19.0 using synthetic
Auth/Storage fixtures (not hosted Supabase). Exact verification commands:
- `node scripts/rehearse-phase37.mjs --phase38 --phase39 --phase39-d`: exit 0;
  53 inputs, 39 passed test groups, 0 failed. RLS 41/41. B receipt regression,
  A registration Edge-to-named-SQL/rollback/retry, D authorization, emergency
  categories, booking contention and doctor ticket consumption/confirmation
  contention passed. Doctor downloads gate restored to false.
- `node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts`: 128 passed, exit 0.
- `git diff --check 7b2541f HEAD`: clean.
- Portal production build: passed.

Browser installation `npm exec -- playwright install chromium` failed with HTTP
403 from the browser CDN. System Chromium executable is unavailable. Offline
browser/release runs cannot establish browser readiness on this machine.
Other checks are listed below as observed; an incomplete run is not a pass.

## Release blockers / owner review
- B/A: review the minimized receipt, approve retention period and consent
  documents; confirm enrollment with hosted Auth email and phone and an exact
  retry. Live enrollment remains disabled. No raw registration draft is stored
  in browser storage. No explicit preexisting-receipt upgrade/race test has been
  separately run for the new 156200 receipt digest.
- A/C/D: review the combined continuation and scoped feeds; verify hosted
  Auth, PostgREST, Storage, trusted evidence scanner provisioning, consent
  content and cleanup scheduling. Numeric policy editing remains disabled.
- Re-run all environment-blocked checks on a capable machine. Local synthetic
  tests are not hosted readiness or approval to enable security gates.
- No AI branch, graph work, shared integration merge, hosted migration,
  deployment or remote push is included.
- typecheck: no final result recorded at this checkpoint.
- lint: no final result recorded at this checkpoint.
- test: no final result recorded at this checkpoint.
- test-rerun: no final result recorded at this checkpoint.
- build: no final result recorded at this checkpoint.
- isolation: no final result recorded at this checkpoint.
- deno-isolated-test: no final result recorded at this checkpoint.
- deno-isolated-check: no final result recorded at this checkpoint.
- test:release: exit 1.
      ╚════════════════════════════════════════════════════════════╝
          at TestContext.<anonymous> (/workspace/scratch/8675f439bfa1/phase39r-combined-work/tests/release.test.mjs:39:38) {
        name: 'Error',
        log: []
      }

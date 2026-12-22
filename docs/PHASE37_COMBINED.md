# Phase 3.7 | Combined A+B+C+D candidate

**Coordinator:** Fatima (Module C and acting Module A).  
**Disposition:** Ready for independent source review; HOLD for merge and release until missing checks and P0 services are resolved.  
**Environment:** isolated Linux Git checkout imported from Fatima's verified six-ref bundle, Node 24.24.0, npm 11.21.3, disposable embedded PostgreSQL 19. No hosted Supabase, deployment, push or merge into integration/team.

## Sources and reconciliation

| Source | Exact imported SHA |
| --- | --- |
| Integration baseline | bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6 |
| A security | 244b4af161240ec5589e324f778572a4c6d81081 |
| B published implementation | 29791ea7bd5a7724f444b536ce2492aa1d374f86 |
| C implementation | aa5f9d7bbc9578503a0c78607560392296b0baad |
| D implementation | 57d41580096ab6328d9c87042e77c696d2b71782 |

All five imported commits are ancestors of this review branch. B's four separate
mail patches, originally based on ae4a58c and ending at 28d91899, were applied
with three-way reconciliation as eb6bce0, 649370c, 965a400 and e474619.
Their history is preserved as newly applied commits rather than claiming the
original patch SHAs are ancestors. B's later documentation retains the original
Phase 3.6 history and replaces the obsolete direct-path RPC reference.

- B merge 8cb1b27 retains A's ticket-based signer, bounded request parser and
  caller-JWT audit confirmation instead of the superseded browser path-returning
  flow. B's earlier URL-lifetime helper is historical and is not the active signer.
- C merge 1f34d39 retains the latest scoped report transport, UUID validation,
  optional gated injection, HTTP-origin failure containment, appointment history,
  notifications, navigation and immediate chart concealment/closure behavior.
  No live report service is injected; SQL and Edge gates are still disabled.
- D merge 990c1c1 keeps both site-specific route entrypoints, SiteShell,
  administrative management, hospital schedules, styling and regressions.
- Integration changes separate site-specific sign-in illustration copy, preserve
  the development-only demo label, correct a mismatched SQL dollar-quote in B's
  pending attachment test, and preserve conservative signer expiry semantics.
- The signer also rejects mismatched audiences, non-promoted doctor buckets,
  and URLs that exceed either the consumed or confirmed access deadline.
- A emergency and evidence viewer handlers now enforce streamed JSON limits
  (8 KiB and 2 KiB respectively). Caller credentials and DB authorization remain
  unchanged. This is request-size hardening, not a claim of completed live access.
- Added an explicit HTTP report origin chart regression and a reproducible
  disposable rehearsal script. Vitest retains its Node-suite separation and
  excludes package dependency tests; no project tests are suppressed.
- No existing migration source or C SQL draft changed relative to 244b4af.
  All 33 manifest digests were verified and the reviewed final eight inputs
  executed atomically. The four C files remain drafts, not promoted migrations.

## Actual combined verification

Application code verified at 3da6dc4f20545dcfb322acf17a05e2c4a34cc541;
this report and progress updates are documentation-only.

| Check | Result |
| --- | --- |
| Fresh npm ci (offline) | Blocked: uncached zod-validation-error tarball |
| npm ls --depth=0 | Passed using a copied existing dependency tree with byte-identical lockfile |
| Strict TypeScript; ESLint | Passed |
| Vitest | 313 tests / 45 files, all passed; nested SQL dependencies installed for final run |
| Doctor/booking Node | 121 passed, zero failed |
| Portal and Admin production builds | Both passed |
| Build artifact assertions | 4/4 passed |
| Original strict site isolation checker | Both sites pass, zero foreign modules and zero forbidden markers |
| Combined SQL | 33 inputs applied, all 41 public tables RLS enabled, 11 checks passed |
| Standalone C SQL | 33 groups passed, including 500 overlapping hospital/clinic slot races |
| Intercepted setup browser | 7 launch failures; no browser test body executed; Chromium binary absent |
| Mock browser and browser release checks | Not run here: same missing browser |
| Deno | Not available; upload and handler Deno checks remain required |
| Hosted Supabase Auth/Storage/Realtime | Not run or authorized |

The first combined B SQL run caught an unterminated dollar quote; corrected
without changing migration permissions. Initial rehearsal also omitted optional
job installation and mistakenly included the B replacement stub
a_clinical_fixture.sql; final run installed the synthetic scheduler twice and
used real B bridges instead. The final combined suite includes core, A enrollment,
trusted enrollment, A security (including disabled gate, revocation and auditing),
B patient/lab, D admin, local jobs, booking preflight, repeated synthetic seed,
separate-connection booking contention, and actual doctor ticket consumption
and confirmation races. The gate was enabled only temporarily by the disposable
DB owner for the ticket fixture, reset to false, and the database deleted.
Initial Vitest discovered nested third-party SQL dependency tests; fixed default
dependency exclusion and reran the full 313 project tests. No tests were weakened.

Reproduction (repository root, with approved local runtimes):
```sh
npm ci
npm ls --depth=0
npm run check
node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts
node scripts/check-carelink-sites.mjs
npm --prefix src/areas/booking/backend/tests ci
npm --prefix src/areas/booking/backend/tests test
node scripts/rehearse-phase37.mjs
npm run test:e2e -- --workers=1
npm run test:setup -- --workers=1
npm run test:release
deno check supabase/functions/*/index.ts
```
Use fictional local fixtures only and no real credentials. Runtime tests should
run with the repository's documented intercepted services, not hosted endpoints.

## Owner gates for next review

- **Fatima / A:** verified adult patient enrollment/identity receipt and consent
  contract with B; plan separate verified guardian relationship rather than
  claiming minor enrollment. Access history, health card and emergency E2E;
  professional evidence reauthorization and cleanup/scanning/rate limits;
  organization status and persistent hospital notification/policy contracts.
- **Fatima / C:** confirm browser HTTP chart privacy fix in the exact candidate,
  complete live doctor enrollment and verified workplace directories once the
  shared A flow is approved. Preserve the appointment grant, privacy invalidation
  and chart close semantics. Report and emergency access remain distinct.
- **Zainab / B:** review SQL delimiter correction, ArrayBuffer Deno upload changes,
  signer scope and expiry, patient/pending/accepted download tests. Patient-owned
  uploads in b-private-reports remain patient-only. Confirm adult enrollment,
  consent/identity normalization, access-activity and health-card interface.
- **Ayesha / D:** independently confirm 2/2 strict bundle isolation, all mock
  and intercepted administration browser flows, hospital scheduling integration;
  review evidence, organization status, policy and persistent notification
  dependencies. Do not relax the strict bundle checker.
- **Release:** no production approval. Confirm actual Supabase behavior on a
  separately authorized stack; reconcile migration ledger and review the atomic
  cutover. Signed URLs may remain valid briefly after revocation; downloaded
  bytes cannot be recalled. Keep all live doctor attachment and enrollment
  gates off, hold P1/P2/AI, do not push main or automatically merge.

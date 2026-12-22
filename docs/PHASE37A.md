# Phase 3.7A | Ready for owner review, integration blocked

Base ae4a58ce7aebaae3e7cc6b84ca5da70843b563dc on an isolated local branch.
No hosted ledger, deployment, Storage transfer, Auth session or Realtime delivery was verified.

## Database

The new 20261222140000 migration replaces the affected functions without
editing previous migrations. The attachment uses object_path and the ticket
uses storage_path. The private gate defaults to false and a missing row denies
access. Browser and service roles cannot change it. Metadata, issuance,
exchange and confirmation check this gate. The separate Edge flag must also
be true for a doctor download. Patient requests use the existing ticket flow.
Leave both gates disabled. P0 testing used only a fresh disposable cluster.

The rehearsal manifest lists 33 raw inputs with SHA-256 digests, including
four unpromoted C drafts. On the reviewed 122600 baseline, run
`node scripts/stage-report-migrations.mjs` to emit the final eight inputs as
one transaction. It validates the ordered digests and strips a UTF-8 BOM at
ingestion. The local runner executed stdout as one SQL command. A failed
transaction must roll back. Applying the files separately would expose an
intermediate path-returning RPC. This script does not change the Supabase
migration runner. Before deployment reconcile the target ledger, stage the
reviewed transaction through an approved migration process and verify final
grants before opening API access. Do not replay this batch on a partial ledger.

## Verification

- PostgreSQL 15.20 loopback with synthetic Auth, Storage metadata and job
  stubs. All 33 inputs applied, RLS on 41/41 public tables. Core, A security,
  both enrollment suites, D admin, job and repeated seed checks passed.
- A security covers the default-off gate, two active appointments for one
  patient, wrong workplace, ended login, expired session, gate closure,
  privacy revocation, audit failure and replay. The competing appointment
  is rolled back before chart signal tests.
- The race runner used a committed synthetic doctor appointment and ticket
  in a disposable cluster. Call checkDoctorReportRace(owner, first, second,
  ticket) from supabase/tests/a_report_race.mjs with three pg connections.
  The waiting connection was blocked by the winner in both races. Exactly
  one confirmation audit remained. A separate delayed confirmation after
  privacy revocation was denied. Patient consume/confirmation, expired
  ticket, changed path, accepted report, lab reservation and booking checks passed.
- Full SQL run exited 1 because B's test reads b_report_submissions as
  authenticated (42501). Preserve the grants. B owns fixture corrections.
- Offline npm ci and npm ls passed. Typecheck and final lint passed.
  Vitest 290/290 (two workers), Node doctor/booking 114/114, both builds,
  artifact assertions 4/4, release 4/4 including no production demo label,
  Chrome mock 27/27. Intercepted setup 4/5. The HTTP setup origin throws
  during chart creation before the privacy test can exercise revocation.
- Deno 2.9.9 checked b-report-download. Seven intercepted handler cases passed
  with one fixed deadline per ticket. The initial mock recomputed a later
  deadline at exchange and was rejected. The simulated 305/65 second client
  expiry values remain a B issue. The broader Deno check fails TS2322 at
  b-external-upload/index.ts:61 and b-lab-submit/index.ts:62.

## Next combined revision

1. Reconcile B 29791ea and its follow-up with the ticket signer, preserving
   request validation, corrected fixtures, expiry and upload typing. The
   122700 SQL is identical in B and the base. Include it once. External uploads
   use b-private-reports while accepted lab files use medical-files.
   Doctor metadata, exchange and the C URL validator only accept medical-files.
   Keep private uploads patient-only until B and C agree on authorized file
   promotion or an explicit shared-file contract and test both paths.
2. Obtain Fatima's aa5f9d7 follow-up and verify its ancestry against dac68be.
   Reconcile AppointmentChart and chart-revocation tests, preserving closure,
   navigation and HTTPS checks. An unavailable attachment port must not prevent
   chart rendering.
3. Bring D c0d8f79 and subsequent reviewed changes into the combined review.
   Retest both site entrypoints, scheduling and strict bundle isolation.
   This candidate still emits Portal screen chunks in Admin.
4. Refresh digests after owner review and repeat the full suite on one SHA.
   Verify live enrollment, activity history, health card and emergency journeys
   separately. The health card RPC and A adapter exist, but B integration
   remains unverified. Follow up on bounded body reads in emergency-open
   and doctor-evidence and the pending upload scanning policy before release.

# Phase 3.8A — patient access history and owner handoff

Baseline: `cf5c3f80766ebfcd2735238632df4009ba0bf8a0` on
`review/phase37-combined`. New implementation is isolated in
`feature/phase38-ac-services`. No hosted changes, no promotion of C drafts.

## Implemented A service

The new proposed, unapplied `20261222141000_a_patient_access_activity.sql`
implements the PRD F3 access-history projection using a restricted RPC
`a_get_my_access_activity()` instead of exposing an audit-log view or table.
The Portal workspace now implements the existing typed
`api.patient.getAccessActivity()` method. No client-provided patient ID, login
ID, doctor or workplace is accepted. Only the authenticated current patient
role with a bound Portal login is allowed. The response contains exactly the
existing AccessActivity fields. The Admin production workspace does not
compose the reader. No change to the frozen TypeScript contract.

The list contains historical sessions belonging to the signed-in patient,
with the doctor's name and associated workplace's name at read time. The
record count is distinct successful session-bound `patient.record_read` audit
entities; duplicates, chart refreshes, summary views and merely issuing a file
URL do not inflate it. It is not a count of bytes opened/read on a device.
A record becoming private afterwards does not erase prior audited access.
For sessions invalidated by a known deadline, the effective cutoff is returned;
if the exact revocation time is not recorded, observation time is an upper
bound until the reaper persists closure. Names are current labels, not
historical snapshots. This RPC has no pagination in the existing contract;
a future scaling review should add an approved pagination/export protocol.
Counts for not-yet-implemented emergency record reads are not synthesized.

## Zainab / B handoff

Use the existing `api.patient.getAccessActivity()` path in the activity page
and integrate it into the dashboard's `recentActivity` projection. Preserve
lookup/appointment/emergency labels distinctly, show audit-record count with
its meaning, and do not turn authorization or transport failure into a
successful empty history. The existing CSV export may use these own-patient
metadata rows. Clear patient state on session replacement. Keep the current
activity RPC adapter composition in A; no direct audit-table reads.

Adult enrollment is still a **proposed** contract in
`PHASE36RA_OWNER_HANDOFFS.md`, not an approved live endpoint:
B-owned trusted transaction `b_complete_patient_registration(uuid,bytea,jsonb,jsonb)`,
returning only the patient ID/CareLink ID. A is responsible for confirmed
Auth email/phone, normalization, server-keyed identity hash, authoritative
policy versions and recovery/retry rules. B should confirm exact adult age,
consent fields and transaction input/output before either side publishes an
enabled live path. Keep guardian and minor enrollment disabled. Reserve
B's new migration range 20261222142000–20261222142999 provisionally.

## Ayesha / D handoff

Existing evidence interface `a-doctor-evidence` accepts
`{ verificationId, kind }` where kind is `licence | degree | photo`. It
returns `{ url, expiresInSeconds: 60 }` for a Main Admin-only lookup. The UI
must respect the disabled gate; do not expose a raw Storage path, persist URL
or pretend approval. A needs to complete post-signing authorization,
evidence operations and isolated verification before enabling the feature.
A/C still owe persistent hospital notification and secure organization/policy
interfaces; do not create approximate live implementations. D's new migration
range 20261222143000–20261222143999 is provisional.

## Further A/C work and gates

Adult enrollment and doctor enrollment, emergency identity/category contracts,
health-card flow, evidence cleanup/scanning/rate limits, policy and
organization controls, hospital notifications, and hosted verification remain
outstanding. This change does not enable doctor attachments or enrollment,
P1/P2 or AI. The four original C drafts stay at their reviewed paths.
The prior 33-input rehearsal manifest is unchanged; the new migration is
included only with the explicit local `--phase38-activity` rehearsal flag.

## Verification to reproduce

From the clean candidate with local dependencies installed:
```sh
npm run check
node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts
node scripts/check-carelink-sites.mjs
npm --prefix src/areas/booking/backend/tests ci
node scripts/rehearse-phase37.mjs --phase38-activity
```
No hosted database was queried or modified. The disposable database uses
synthetic Auth/Storage metadata; it is not a live Supabase validation.

Actual local results: TypeScript and lint passed; 46 Vitest files / 325 tests
passed; 121 standalone doctor/booking tests passed; both builds, 4 artifact
checks, both strict site checks passed. Disposable rehearsal: 34 inputs
applied, 12 passed / 0 failed groups, 41/41 public RLS, gate false afterward.
Browser and hosted verification were not rerun for this new branch.

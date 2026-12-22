# Phase 3.8C — verified doctor workspace

Parent: `83eff0d866d5d4659016dbaaa3fb4ae71a29f2d2` (Phase 3.8A access
history); underlying reviewed team baseline
`cf5c3f80766ebfcd2735238632df4009ba0bf8a0`. No changes to the published
review branch and no hosted migration.

## Implemented

The proposed C migration `20261222144000_c_doctor_workspace.sql` adds
`c_get_my_doctor_workspace()`, a no-argument authenticated read projection
of the current doctor's own professional data and workplace requests. It
requires A's bound active doctor Portal login; derives doctor identity
on the server; returns only a minimal self-profile, own request metadata,
approved active eligible workplace IDs/names, and the active approved
hospital directory. It never returns evidence paths, underlying application
payloads, reviewer identities, another doctor's profile, or patient records.
Missing professional information remains null and is displayed as "Not
recorded"; pending professional verification cannot grant a workplace.

C reuses A's role and privilege helpers and D's existing transitions
(`submit_affiliation_request`, `respond_affiliation_info`, `withdraw_request`,
`accept_hospital_invite`, `submit_clinic_application`); no replacement state
machine or new write permissions. The typed Portal transport validates exact
response shapes, identity, expiry and workplace before/after a read or action.
Pending or suspended/disabled workplaces are displayed as nonselectable. The
workplace selection can be manually refreshed. Pending clinic applicants can
see their application status; appointment-slot tools still require their
own active approved clinic and licence. Doctor dashboard/schedule/chart waits
for the verified workplace response, so old deployments without this migration
will fail closed rather than claim live availability.

## Combined integration instructions

- C provisionally reserves `20261222144000`; confirm migration version with
  Zayan (A), Zainab (B), and Ayesha (D). New migration requires the reviewed C
  registration draft's `doctor_profiles` and existing A/D tables/functions.
  All four previous C drafts remain in their original locations.
- A/C: keep the existing `require_login`, `allowed` and
  `has_doctor_privilege` security semantics. No shared authentication adapter
  changes in this batch. Live enrollment remains disabled and needs A's
  verified signup/evidence workflow.
- D/C: the existing D write RPC names and payloads are unchanged. Projection
  reflects D's real states, not client-optimistic decisions. Hospital and
  clinic status changes must still use A/D authorization, audit and notification
  paths. This batch does not provide administrative suspension, policy or
  persistent hospital notification APIs.
- B/C: no new patient, report, or emergency clinical authorization has been
  introduced. Ordinary appointment attachment access stays disabled. Existing
  chart revision and closure behavior remains; the intercepted chart fixture
  now supplies a UUID-bound doctor workspace response.
- Keep P1/P2, AI, and all unrelated unverified live gates unchanged.

## Reproduce locally with fictional data

```sh
npm run check
node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts
node scripts/check-carelink-sites.mjs
npm --prefix src/areas/booking/backend/tests ci
node scripts/rehearse-phase37.mjs --phase38-activity --phase38-doctor
npm run test:e2e -- tests/e2e/module-c.spec.ts --workers=1
npm run test:setup -- tests/setup-e2e/chart-privacy.spec.ts tests/setup-e2e/c-workspace.spec.ts --workers=1
```

The optional new migration rehearsal flag does not alter the reviewed 33-source
manifest. The added SQL test uses rollback-only synthetic identities and actual
role grants, including wrong-role and cross-login denial, pending licence,
disabled/suspended workplace, clinic approval, own-request filtering and ACL.
The initial SQL fixture contained an unescaped apostrophe; corrected and reran
the full disposable rehearsal successfully (35 inputs, 13 passed groups, no
failure, 41/41 RLS, doctor report gate false after tests).
Browser runner attempted six Module C cases, but system Chromium's executable
was missing, so all six stopped at launch without assertions. The new
intercepted professional-profile case and updated chart privacy case need a
Windows browser run. No hosted Supabase or deployment verification.

Actual frontend/adapter verification: 336/336 Vitest (47 files), strict
TypeScript/ESLint, 121/121 standalone Node, both builds (4 artifact checks)
and 2/2 strict website isolation passed.

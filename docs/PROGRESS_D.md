# Ayesha · Module D · integration review

Local branch `feature/admin-portals` starts at the proposed core/security commit `1e1314d`.
The team still needs to approve the shared foundation. No publication, remote push or hosted migration.

## Run the fictional demonstration

Use Node 24 and npm 11. Run `npm ci` and start `npm run dev:portal` and
`npm run dev:admin` in separate terminals. Development defaults to mock mode.
The portal serves the landing page at /, public sign-in at /signin and the development gallery at /ui/gallery.
The separate Administration site starts at staff sign-in. Use demo details only.

1. Sign in as Hospital admin. Review Dr. Noor Aziz under Doctor affiliations and approve.
   Confirm the row changes. Open Schedules and bookings for the fictional calendar.
2. Sign out, select CareLink Admin and sign in. Open Verification queue and approve
   Dr. Adeel Abbas. The licence decision does not grant a hospital affiliation.
3. In Audit and emergency review, open Demo tools. Test Log Integrity affects only the
   sample log. Reset it, simulate an emergency and check the alert and masked identifier.
4. The demo state is local to the loaded page. Reloading resets changes.
   Do not present it as cross-device or live Supabase evidence.

## Implementation

- de44330 adds the landing page, shared styles, controls, masking, formatting and gallery.
- 3fab6d0 adds the eight affiliation and clinic RPCs from PRD page 23, private projections,
  role-scoped queues and directories, investigation notes and a restricted emergency refresh signal.
- 88031d1 integrates both dashboards with the shared session and role guards, adds mock journeys
  and connects separate live screens to the shared API. Shared contracts and A migrations are unchanged.
- Live account suspension calls A's confirmation helper. Organisation provisioning uses A's existing-account RPC.
  The live audit page subscribes to refresh signals and polls every five seconds. Only the authenticated
  metadata API returns masked emergency rows. Demo integrity controls stay out of production.

## Checks on this branch

- Original standalone harness after npm install, 38 tests passed.
- npm run check passed, including strict TypeScript, ESLint, 84 Vitest tests and both
  builds with two production asset and header checks.
- npm run test:release passed all four offline sign-in guard checks using system Chromium.
- Playwright with system Chromium and both mock Vite sites, 17 passed. Selected pages
  checked for horizontal overflow at 1280, 1024, 768 and 390 pixels.
- Disposable PGlite PostgreSQL with pgcrypto ran supabase/tests/local_bootstrap.sql,
  all migrations in order, then supabase/tests/d_admin.sql. All completed. The test
  uses fictional sessions, checks duplicate requests, hospital isolation, clinic transitions,
  log integrity and signal permissions, then rolls back. Never run the bootstrap on hosted Supabase.

## Review and dependencies before release

- Confirm with A and C that accepting a hospital invitation approves the affiliation.
  Doctor privileges still require separate checks. Clinic applications require payload.name.
  Confirm re-submission after a clinic information request and the approved evidence fields.
- Review D's d_dashboard, d_directory and refresh subscription helpers for inclusion in
  the shared API. DApi in src/data/d-types.ts is a dashboard mock interface only.
- C's booking adapter on this base is pending. The live schedules view and appointment
  totals need the scoped slot listing and management contract. No direct table reads.
- A needs to confirm the secure verification document preview and password re-entry
  contract for policy edits. Organisation suspension and reactivation need an authorised
  organisation API. No client-side substitute is enabled. Deferred items include
  assisted registration, lookups and disputes.
- Before release, verify the migration, notification delivery, Realtime and account changes
  on an approved isolated Supabase project. Test with B and C, rehearse the seeded demo
  and verify both Netlify sites. No hosted credentials were available in this workspace.

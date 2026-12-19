# Module B - Progress

**Owner:** Zainab
**Branch:** `feature/patient-lab`
**Integration baseline:** `1e1314d0d537f126305fc4802bdd247843ae03fb` (merged locally)
**Updated:** 2026-12-20

PRD v6 governs behavior, ownership and security. The supplied HTML v6 was reviewed before Phase 2 work; its patient registration, overview/timeline/records/privacy/health card/activity/inbox/account screens and laboratory sign-in/overview/submission/history/profile flow remain the visual and interaction reference.

## Completed B-owned implementation

- Patient registration, patient workspace and laboratory portal components are exported from `src/areas/patient/PatientRegistration.tsx`, `src/areas/patient/PatientWorkspace.tsx` and `src/areas/lab/LaboratoryPortal.tsx`. They have no required props and use B services backed by the shared typed `api` contract. Current app-shell routing is coordinated by Module D; B preview routes remain in `src/areas/patient/__preview/PreviewApp.tsx`.
- Patient profile, health profile, records/timeline, privacy, correction requests, exports, report inbox and report decisions are implemented through B services and APIs. New records from external uploads and accepted lab reports start private. Patient-owned downloads are issued through the existing authorized `getSignedFileUrl(attachmentId)` API. Laboratory access does not include patient timeline or decision methods.
- Live B adapters in `src/data/supabase/b.ts` call existing B RPCs and Edge Functions. They remain subject to SQL deployment, Auth/session setup and private Storage runtime verification.
- Added the agreed `createModuleBMock(): ModuleB` factory in `src/data/mock/b.ts` and wired `createMockWorkspace()` through A's `sessionBoundB` guard. The factory returns only typed `ModuleB` methods at runtime; B-only preview helpers stay private. `createBMockAdapter` remains a compatibility alias. Unauthenticated protected requests return `UNAUTHENTICATED`; a different patient, wrong role or wrong lab context is denied.
- The existing storage lifecycle source covers acceptance movement from quarantine to private medical files, expiry, rejection/cancellation, purge candidates, rollback and source cleanup. Added the optional B-owned scheduler installer `supabase/jobs/b_report_purge.sql`; it calls the deployed `b-report-purge` Edge Function every five minutes using Vault-held configuration. It is prepared only; it has not been installed or run against a database.
- Migration and Edge Function tests cover decision idempotency, storage movement/purge dispatch, retry failures, rejection, expiry and authorization. Migration files were not edited in this phase.

## Remaining B-owned work and release conditions

- Live identity confirmation supports the approved DOB path; last-four verification remains mock-only until an approved trusted identity verifier exists. B does not store or compare raw identity digits as a fallback.
- Live patient access activity, consent-history view, multi-session account controls and identity-sensitive account changes require the approved A-owned session, audit, consent and account APIs. Existing UI/mock paths do not count as live implementation.
- The current B attachment-location RPC authorizes the patient's active record or pending submission. It does not authorize a C doctor care-session/workplace scope. C's `REPORT_FILE_INTEGRATION.md` describes a proposed attachment-list transport but explicitly says it is not an existing RPC. B will not invent this cross-module authorization interface; A/B/C must approve the server-derived scope and interface before clinician file reads can be enabled.
- The first B migration is still named `20261219090000_b_patient_lab.sql`, which collides with the integration baseline's `20261219090000_a_clinical_access.sql`. The A1 note proposes `20261219090500` only if the migration is unapplied. No project migration history or local database is available to verify that condition, so it was not renamed. Do not apply this migration until the owner confirms history and ordering.
- PostgreSQL error `42P13` is **not fixed** in the current source. The initial B migration defines `b_reports_due_for_purge()` as `RETURNS TABLE(id uuid, object_path text)`, while `20261219120000_b_report_storage_lifecycle.sql` uses `CREATE OR REPLACE` for the same zero-argument function with a different return row (`id, object_path, storage_bucket, action`). PostgreSQL cannot change a function's return type with `CREATE OR REPLACE`. The safe repair depends on migration status: if 1200 is confirmed unapplied, drop/recreate the function within that migration; if already applied, use a new corrective migration. Neither status is established, so no migration was edited.
- The approved B TypeScript method `ModuleB.records.listDoctorTimeline(patientId, filters, page)` exists, and the mock filters by patient plus shared visibility. Its live adapter and a B SQL read helper remain pending. The existing A helper `c_clinical_context(patient, permission)` only approves `medications_read` and `clinical_write`; A's private emergency predicate accepts a record category but does not define the standard clinical-read/audit interface. The shared docs also say A/B/C must agree on record mapping and helper semantics. B must not repurpose the medication permission or invent a read RPC/view. Once A approves the active clinical-read helper semantics and a migration slot/history is confirmed, B can implement the approved method's server-side shared-record filter and the explicitly authorized private-category check using the stored record category.
- Runtime checks remain pending for Supabase Auth/RLS/RPC, private bucket configuration, actual Storage moves/download URLs, Edge Function deployment/secrets, expiry/purge invocation and the optional scheduler. `VITE_DATA_MODE=mock` is confirmed in the local environment; no environment secrets were read or changed.

## Dependencies and handoffs

- **Module A (Zayan):** approved patient registration/Auth and identity verification boundary; patient-scoped access/consent history and account/session controls; active clinical-session authorization for C file access; migration history and ordering confirmation; Supabase project, deployed Edge Functions and scheduler secrets/runtime.
- **Module C (Fatima):** patient booking route and authorized doctor attachment-read contract. The existing C `PatientAppointments` named export is in `src/areas/booking/pages/PatientBooking.tsx`; required props are `api: BookingBackend`, `patientId`, `contextKey`, `mode: 'mock' | 'supabase'`, and optional `initialView: 'appointments' | 'book'`. B links to `/app/book`; the D-owned shell must route that path to C's component and provide authenticated props. B components are named exports `PatientRegistration`, `PatientWorkspace` and `LaboratoryPortal` with no required props from their paths above.
- **Module D (Ayesha):** compose B exports into the final portal shell, route patient signup/workspace and laboratory workspace, and route `/app/book` to Fatima's `PatientAppointments`. B keeps its preview-only router separate.
- **Shared test harness (Zayan/C owners):** `scripts/check-team.mjs` still archives B snapshot `4162f22` and C snapshot `2d27272`. The old B snapshot lacks `PatientRecordAttachment` and `TimelineFilterOptions` exports required by newer B consumers; the older preview test also expects removed lab routes, and the C snapshot has independent strict TypeScript failures. Update snapshot refs after owner review; do not edit other owners' files from this branch.

## Verification - 2026-12-20

- `npm.cmd test`: **142 passed, 21 files**.
- A2 follow-up: `npm.cmd test`: **143 passed, 21 files**; focused patient/mock session tests **20 passed, 2 files**; TypeScript and ESLint **passed** after adding the exact `createModuleBMock(): ModuleB` contract. Production builds were not rerun for this mock-only follow-up; Phase 2 Portal/Admin builds remain as previously recorded.
- Focused patient/lab tests: **39 passed, 3 files**.
- `integration/patient-flow.ts`, run directly through Vitest with an explicit include: **1 passed**. This exercises authenticated lab lookup/submission, lab rejection of patient decisions, pending exclusion from timeline, double acceptance producing one private record and logout denial.
- `npm.cmd run typecheck`: **passed**; includes TSX.
- `npm.cmd run lint`: **passed**.
- `npm.cmd run build`: **passed** for Portal and Administration; build-isolation tests **2 passed**.
- Playwright (`PLAYWRIGHT_CHANNEL=chrome`, `CARELINK_SETUP_TEST=1`): **13 passed**. These are current shared shell/auth tests; they do not exercise a deployed B backend.
- `git diff --check`: passed after the A2 follow-up edits.
- `npm.cmd run test:team`: **failed** before the A+B Vitest stage because of the stale pinned B snapshot's missing exports; its subsequent snapshots also reported stale preview-route expectations and C-owned strict TypeScript failures. The direct current-branch patient-flow test passed as noted above.
- SQL/pgTAP was not run: Supabase CLI, Docker and `psql` are unavailable, and no disposable local database was configured. No shared database was contacted and no migration was applied.

## Git and integration state

The clean feature branch lacked the agreed baseline; `origin/integration/team` at the SHA above was merged into `feature/patient-lab` with a normal merge and no conflicts. No push or migration application was performed. The local `.env.local` mode remains `mock`.

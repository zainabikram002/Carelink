# Module B progress

**Owner:** Zainab
**Branch:** `feature/patient-lab`
**Phase:** 2.6 final backend corrections
**Updated:** 2026-12-20

PRD v6 is the functional/security reference and HTML v6 is the UI reference. The current patient and laboratory components remain the B-owned exports; routing and shared layout composition remain with D.

## Completed in this phase

- Based on Zayan's direct confirmation that the hosted project has no migration ledger, public tables, or public routines, the first unapplied B migration and its SQL test are now named `20261219090500_b_patient_lab.sql`. This was a team-provided status, not an independent connection to Supabase. The other seven historical B migration versions were retained.
- Fixed PostgreSQL `42P13` in the unapplied `20261219120000_b_report_storage_lifecycle.sql`: the two-column function is dropped and recreated with the four-column return shape, without `CASCADE`. The known consumer is the zero-argument `b-report-purge` Edge Function; no SQL dependent routine was found in the B migrations. Existing grants remain in place. No migration was applied to hosted Supabase.
- Corrected the B SQL test to use A's actual `a_begin_login`, `a_finish_login`, JWT `session_id` claims and role resolution, and scoped `record_id` declarations. Added checks for purge signature/privileges and report acceptance, expiry, rejection, attachment ownership and purge paths. SQL execution still requires a disposable PostgreSQL/Supabase-compatible environment.
- Added proposed B migration `20261219122000_b_clinical_bridges.sql` against the latest A and C handoffs. It defines all seven requested bridge signatures, rechecks A's appointment-scoped context, doctor/workplace privilege and B record ownership/visibility/status, and keeps emergency access separate. `b_list_doctor_timeline` uses the trusted A chart context and audit bridge. Clinical creation accepts either the existing typed `{type,id}` workplace or C's A-resolved context, and compares either to server-derived authorization.
- Clinical payloads are allowlisted and type-checked. Report review checks that the authorized target belongs to the requested patient. The fictional allergy allowlist is private and empty by default; no patient data is inferred as demo data.
- Extended `createSupabaseB` for the existing `create_medical_record` and new doctor timeline RPCs. `createModuleBMock(): ModuleB` and shared adapter composition remain untouched.

## Incomplete or gated

- **Clinical DTO compatibility:** C's current patient-read SQL accepts kinds `consultation`, `diagnosis`, `prescription`, `lab`, `upload`; the B details helper projects those kinds and omits imaging/review records. C must decide whether to extend/approve its DTO and rendering for imaging before B can expose those records in that read path. Do not represent the C snapshot as complete for imaging until then.
- **Demo prescription checks:** the B fictional allergy allowlist has no rows by default. A disposable demo-only seed/allowlisting decision is needed before C's demo safety path can return sample allergy tags. It must never be populated from patient health data.
- **Clinician attachment downloads and emergency private-category reads:** no approved B/C attachment transport or A emergency record/file scope was found. Existing B signed-file access remains patient-owned. Keep clinician file access blocked until A/C agree a server-derived interface.
- **Live identity confirmation and patient access/consent/account history:** only the approved DOB identity path is enabled live. Remaining flows depend on A's trusted identity verification, session, audit, consent and account APIs.
- **Runtime status:** no migration was applied and no hosted storage, Edge Function, RLS or scheduler behavior was exercised. The SQL suite could not run because `psql`, Docker and Supabase CLI are unavailable in this environment. The new clinical bridge migration also needs execution against a disposable database containing the actual A migrations and reviewed C drafts before release.

## Handoffs and migration order

- Required proposed order is B `20261219090500_b_patient_lab.sql`, existing B versions `20261219100000` through `20261219120000`, A `20261219121000_a_team_access.sql`, A `20261219121500_a_pending_affiliation.sql`, A `20261219121700_a_enrollment_service.sql`, B `20261219122000_b_clinical_bridges.sql`, then C's proposed `20261219123000_c_doctor_registration.sql`, `20261219124000_c_appointments.sql`, `20261219125000_c_clinical.sql`, and `20261219130000_c_patient_read.sql`. This matches the latest fetched A/C handoffs but still requires team review before shared application. User reported no migration ledger; no hosted database was contacted in this phase.
- A owns trusted login, role/workplace, appointment session, `chart_read`/`report_read` and clinical audit bridges. B helpers call those bridges and never authorize from a doctor role, QR token or client identity alone.
- C owns consuming clinical/read workflows. Review the imaging DTO mismatch and demo-allergy seeding gate with Fatima. A/C must provide the attachment and emergency read scope before those flows are enabled.
- D owns final portal route composition. B exports remain `PatientRegistration`, `PatientWorkspace`, and `LaboratoryPortal` from their B component files; no shared composition file was changed.

## Verification (2026-12-20)

- `npm.cmd test`: **144 tests passed, 21 files**.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run lint`: passed.
- `npm.cmd run build`: Portal and Admin production builds passed; build-isolation tests **2/2 passed**.
- `git diff --check`: passed after the final progress and SQL test edits.
- `PLAYWRIGHT_CHANNEL=chrome CARELINK_REUSE_SERVERS=1 npm.cmd run test:e2e -- --reporter=line`: **13/13 passed** using the installed Chrome channel. The initial default Chromium attempt could not launch because its headless executable was absent.
- Disposable PostgreSQL/SQL tests: **not run** (no local PostgreSQL, Docker, or Supabase CLI available). No hosted database was contacted.

## Change and release state

Uncommitted Phase 2.6 changes are limited to B's migration/test, B Supabase adapter test, and this progress document. No shared adapter composition or other module source was changed. No commit or push has yet been made for this phase; after SQL review and final status checks, only these reviewed B files may be committed/pushed to `feature/patient-lab`.

## Phase 2.7 | Integration review

c7470c5 corrects the declared audit signature checks, verifies the doctor's
server login workplace and permits an active global doctor assignment only
with valid current privileges. The public record writer accepts only a
workplace, never actor or session claims. Shared imaging now reaches C.
The lab suite checks zero lab filters before acceptance and one after,
service-only begin/abort/finalize, duplicate acceptance, cross-patient
denial, purge, stale move recovery and cancellation. 5cfa778 fixes preview
mounting and restores submit focus after closing dialogs. PDF preview
can be reopened after dismissal. Existing B SQL edits assume unapplied
history as reported. Never replay edits over an applied migration.

The isolated snapshot used A 96f0dae, B 5cfa778, C eea8cfe and D d3e06a7.
With cached lockfile-matched dependencies, strict TypeScript, ESLint,
233 Vitest tests, 110 Node tests, Portal and Admin builds, two build
isolation checks, 20 mock browser tests and two separate B dialog tests
passed. This was a local combined snapshot, not a hosted or clean-install run.

PostgreSQL 15 passed the ordered A/B/D migrations and four C P0 drafts
with real B clinical helpers. The B lab test, D admin test, enrollment,
security, repeated jobs and seeds, and three-connection booking race passed.
All 40 public tables had RLS enabled. Supabase Auth and Storage metadata
were simulated locally. No actual file transfer or hosted deployment.
Ready for PR review. Require review of shared exports, migration history
and C draft promotion before any shared deployment.

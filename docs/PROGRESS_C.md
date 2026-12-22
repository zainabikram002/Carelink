# CareLink | Fatima | Module C

## Phase 3.7 combined review | 2026-12-22

Fatima combined the exact aa5f9d7 C branch without losing appointment history, alerts, navigation or chart closure safeguards. Added the HTTP-only report service regression; the unit case passes and doctor downloads remain disabled. The combined standalone C SQL suite passed 33 groups, including 500 overlap races. Browser verification remains blocked by the local missing Chromium executable. See [combined report](PHASE37_COMBINED.md) for exact test results and limits.

## Day 1 — shared foundation pending
Fatima created feature/doctor-appointments locally from 3051ad1. Last fetched origin/main showed README.md only. No shared foundation, push, commit or database change verified. This file is a local draft.

Prepared C-only booking mock, test fixtures, schedule, onboarding checks, emergency form validation, report draft and fictional allergy demo. 19 Node tests passed in the preparation environment. Run both test files locally. No shared build, TypeScript check, Vitest, browser, database or live permission tests yet. No live RPCs implemented. The in-memory mock simulates contention and records session closure requests. It cannot test actual database concurrency or close live sessions.

Local types are drafts. Do not register them as shared contracts. Replace test-only IDs with the approved fixtures at integration. Convert node:test suites to Vitest when the project tooling is available. No app entry point or dependencies added.

## Before the first commit
- [ ] Confirm the approved foundation on main. Read README.md, AGENTS.md if present, existing progress, lockfile, shared types, route map and fixtures. Preserve local changes.
- [ ] Use feature/doctor-appointments from the approved base. Use src/areas/doctor, src/areas/booking, src/data/mock/c.ts and src/data/supabase/c.ts. Coordinate timestamped c_ migrations after core.
- [ ] Share stable UUIDs for Amina Yusuf (CL-DEMO-0042), Dr. Samira Khan, City General, Central Hospital and West End Clinic. Include one bookable slot within 24 hours and more than two hours away. Use UTC timestamps and Asia/Karachi display.

## Interfaces to agree before integration
| Owner | Handoff |
| --- | --- |
| Zayan (A) | Active role and workplace, privilege checks, appointment session opening and closure, QR resolution, emergency declaration and escalation, audit and notifications. Confirm how appointment ID links to access sessions and how registration creates the auth identity. |
| Zainab (B) | Patient shell links to /app/patient/appointments. Supply authorized doctor timeline, create_medical_record, emergency summary, allergy information and signed report URLs. Acceptance alone leaves a report private until explicitly shared. |
| Ayesha (D) | Shared shell and components, affiliation and clinic request APIs and status. D uses C's hospital slot API and masked booking list. Exclude purpose, clinical notes and cancellation reasons from admin lists. |

### Proposed contract additions for team review
Check existing interfaces first. These are proposals, not approved RPC names.
- C/B/D — list available slots by provider, location and date range. List appointments by current role and range with separate masked admin results. Confirm paging, status and error responses.
- C/A — agree how to pass an idempotency key without changing the four documented book_appointment arguments. Define transactional access closure on cancellation, completion and no-show.
- C/A/D — agree how register_doctor returns both pending decisions, and how to read approved workplaces and outstanding requests.
- C/A/B — confirm emergency private-category selection, reauthentication and outcome-note submission. Follow F8 and test 11 for three steps. Confirm the prescription check uses the catalog's patient_id, drug and dose.
- Use two frontend entries per section 0.4 and the team brief despite the older single-app wording on page 19.

## Implementation and verification
- [ ] Day 1. Build typed mocks, doctor overview and schedule, patient booking and confirmation, doctor signup and pending approval receipt, profile and clinic requests, prescription form. Reuse shared UI and include loading, empty, error, denied and success states.
- [ ] Day 2. Implement register_doctor, search_providers, book_appointment, cancel_appointment, set_appointment_outcome, upsert_availability and manage_hospital_slots. Enforce slot exclusivity, overlap prevention, three future bookings per doctor and patient, and the two-hour patient cancellation cutoff.
- [ ] Day 2. Implement consultations and diagnoses through B, check_prescription_safety, create_prescription, stop_prescription, get_active_medications and create_report_review. Preserve original reports. Use fictional allergy checks only. Apply server permissions and audit mutations.
- [ ] Day 3. Test registration through both approvals, booking through scoped session, accepted and shared report through review, privacy changes, emergency summary through expiry and session closure. Integrate reviewed work daily.
- [ ] Days 4–5. Run Vitest, SQL role and concurrency tests, Playwright, typecheck, lint and production builds. Manually check the mobile emergency screen, keyboard navigation and demo reset. Record results and commits here. If four days, combine final QA and rehearsal on Day 4.
- [ ] Defer P1/P2 until the Day 3 P0 journey passes.

Next task after foundation approval — verify shared DTOs and implement the first patient booking to doctor schedule workflow against the shared mock adapter.

## Second increment — dashboard and schedule
Fatima confirmed local commit 21385b1 and 19 passing Node tests. Latest fetch showed README.md only on origin/main. No push or merge.
Draft React components DoctorDashboard and DoctorSchedule in src/areas/doctor/pages/DoctorPages.tsx. Wire to /app/doctor and /app/doctor/schedule in the shared portal after foundation approval. Supply the active workplace and server-filtered visits through the typed adapter. Provide navigation, retry and an outcome callback that awaits server confirmation and refreshed data. Only enable availability for an approved private clinic. Leave lookup disabled until P1.
Local display model in schedule.ts is provisional. Confirm checked-in status, slot totals and outcome permissions with the team. No new fixture identities. Three new schedule tests, 22 total Node tests passed in preparation. UI rendering, React build, Vitest, type checking and live access checks pending.

## Third increment — patient search and shared records
Fatima confirmed 22 Node tests locally. Last confirmed commit 21385b1. Second patch commit unconfirmed.
ClinicalPages.tsx exports MyPatients and ClinicalRecords for the doctor routes. Adapter must supply current workplace, active appointment sessions, expected patient/session IDs, authorized timeline, and allergy banner text. A must validate every access and handle session termination. B must filter timeline on the server, invalidate on privacy changes and provide signed attachment access. C review callback must save a separate review and refresh data. No live access or data fetching is included. Only appointment sessions are covered. Emergency and prescription entry points need handlers. No new shared contract or infrastructure.
Six additional display-logic tests. React rendering, typecheck, database verification and browser tests pending.

## Fourth increment — appointment backend draft
Fatima confirmed 28 Node tests locally. SQL for appointment_slots, appointments
and the PRD booking/availability RPCs now lives in
src/areas/booking/backend/c_appointments.sql (draft; not auto-applied).
The typed async RPC adapter is backend/rpc.ts; five transport tests added.
Preparation Node test total: 33 passing. SQL has not been run because the shared
core/identity/privilege/audit/session bridges and a PostgreSQL test instance
are not available here. See backend/INTEGRATION.md for bridge proposals, foreign
key and migration review, mock/SQL history difference and live test checklist.
Do not deploy or represent simulated tests as live backend QA.
Next: patient provider search, slot selection and booking confirmation UI
using the adapter interface; doctor registration and remaining clinical forms,
then clinical RPC drafts alongside their corresponding shared dependencies.

## Fifth increment — patient appointment screens
Fatima confirmed 33 Node tests and uncommitted C-only changes locally.
PatientAppointments in src/areas/booking/pages/PatientBooking.tsx implements
provider/location search, time selection, review and confirmation, upstream
SLOT_TAKEN refresh, upcoming/history and reason-based cancellation.
Route integration: /app/patient/appointments uses initialView="appointments";
 /app/book uses initialView="book". Mount only in the authenticated patient
shell. The shared provider must pass a stable API, active patient UUID and
contextKey that changes with identity/role/session. Use mode="mock" only for
the explicitly labeled demo. In live mode, inject the signed-in RPC adapter.
No separate app shell, database, dependencies or route registrations were added.
The mock adapter exposes the same asynchronous interface, and all roles must
share a single mock instance. Update mock history preservation to match draft
SQL (D review pending). Provider names for inactive or missing providers in
historical appointments are unavailable pending approved metadata projection.
Five additional Node tests: cross-role shared mock, history, location/expiry,
own appointments and cancellation boundary, input validation.
UI build, screen rendering, shared route integration and live RPC tests pending.
Next: doctor registration + profile and affiliation request screens.

## Sixth increment — doctor onboarding and profile
Fatima confirmed 38 Node tests and local commit 09b3b8b on
feature/doctor-appointments (working tree clean). Nothing pushed.
DoctorOnboarding.tsx and DoctorProfile.tsx draft the F5/F6 doctor-side
screens with separate licence/affiliation receipt, documents, requests,
invitation response, withdrawal and clinic application. No admin approval
logic or new auth shell. Eight more Node tests for input checks and exact
D RPC handoff. Draft c_doctor_registration.sql owns doctor_profiles only
and uses a required trusted A/D bridge; no release or applied SQL. The
server-only RPC grant is a proposed design for the public signup flow.
Password and files go through A's service, not the PostgreSQL payload.
See backend/ONBOARDING_INTEGRATION.md for exact integration requirements,
auth/storage failure recovery and security checks. Profile reads and actual
public registration service remain dependencies. React build/browser and
Postgres tests remain pending. Next: consultation, prescription and report
review forms and C clinical RPCs.

## Seventh increment — clinical forms and C clinical backend
Fatima confirmed 46 passing Node tests on her laptop (sixth patch commit not
yet confirmed). Consultation, diagnosis, prescription demo, active medications
and stop forms added to ClinicalRecords through an optional clinicalActions
prop. Existing separate report review wired via parent callback. Adapter calls
the PRD B record RPC and C prescription/review RPCs. C-only SQL draft
c_clinical.sql implements P0 fictional allergy-class check, explicit override
and auditing bridge, prescription status/history and separate reviewed report
record, using mandatory A/B integration bridges. See CLINICAL_INTEGRATION.md.
No real drug dosing, validated rules engine, new shared auth, direct B-table
writes or deployed migrations. Eight new Node tests: 54 total. Actual UI
build and browser; shared mock, SQL execute/RLS and privacy tests pending.
Next: emergency access interface (A engine), clinic availability screen,
then shared foundation integration and P0 end-to-end verification.

## Eighth increment — emergency UI and clinic availability
Fatima confirmed 54 tests passed locally. EmergencyAccess.tsx implements
identity confirmation, declaration, summary-only view, shared and private
expansion request stages, expiration display, authoritative closure and
outcome note. No replacement A engine or fake reauthentication; unresolved
A/B bridge interfaces documented in EMERGENCY_AVAILABILITY_INTEGRATION.md.
DoctorAvailability.tsx uses the existing booking port for authorized clinic
slot create/edit, read-only hospital schedule, overlap preview and booking
history lock. Added nine Node tests (63 total). Actual A/B flows,
react/browser, PostgreSQL execution and full shared integration remain
pending. Next: build/test the Vite shared foundation and connect real
adapters once available. Check current origin/main and feature branch
status before committing or moving SQL into shared migration history.

## Ninth increment — verified browser preview
Fatima confirmed 63 Node tests locally. Last fetched origin/main still only
has README.md; no shared foundation available. An external disposable preview
(not a deployment or separate team app) compiles copies of the actual C
components with React 18, strict TypeScript, Vite and Tailwind. Production build
passed. Browser smoke exercised booking, doctor routes, sample allergy warning
and save, profile and registration screens, emergency summary/shared/private
steps and outcome note, read-only hospital slots, clinic slot creation and
390px mobile layout with no page overflow or uncaught browser errors.
It exposed an emergency countdown stale-clock bug: refresh the display clock
when an authoritative session arrives. This C-only fix is included in the
patch; the preview shell and fake A/B/D services must stay outside Git.
The preview is fictional/in-memory, never a substitute for shared Auth,
real SQL/RLS, signed storage, notifications, or actual emergency reauth.
Next: commit C-only changes, verify origin/main/shared branch again, then
integrate against actual approved shared files and test live APIs.

## Tenth increment — revised doctor registration
Fatima requested no PMDC field and no licence/degree document uploads, only
a profile picture; a private clinic is optional. Revised C form/profile DTO,
UI, validation, tests and signup bridge draft accordingly. No-workplace
registration remains possible; no automatic affiliation or clinic application
is created, no clinical privileges are granted. Manual professional
verification remains pending with A/admin; a photo alone is not evidence of
professional entitlement. This explicitly changes F5 in the existing PRD;
the team must reconcile it with A/D's actual contracts before merging.
All 63 Node tests, strict TypeScript and Vite compile passed in preparation.
Browser smoke confirmed a single picture input and successful pending receipt
without PMDC or workplace, then the other demo workflows passed. External
preview source updated; preview does not belong in Git.

## Eleventh increment — reference workspace theme
Reworked C doctor overview/schedule to match the team's CareLink prototype:
compact metric cards with outline Lucide icons, full-width divided workspace
rows, original brand mark, typography and palette. Added reusable
DoctorWorkspaceNav (assistant removed; unavailable P1 lookup gated).
The external preview shell now has full-height white sidebar, breadcrumbs,
clinician header, local DM Sans/Manrope fonts and mobile navigation drawer.
Shared shell remains D-owned; see WORKSPACE_THEME_INTEGRATION.md.
Strict TypeScript + Vite build and Chromium smoke (including revised
registration, booking, clinical, emergency and availability) passed.
Next priority: confirm shared foundation, then actual live integration,
database permission/concurrency tests and end-to-end demo.

## Twelfth increment — correct role-specific navigation
Fatima requested removal of registration from doctor dashboard and conditional
private clinic navigation. Removed all signup/patient links from DoctorWorkspaceNav.
Clinic item requires current doctor profile with pending/info_requested/approved/
suspended clinic request; absent, rejected, withdrawn or ended hide it.
Initial optional clinic application is in Professional profile. Profile mutation
callback invalidates/refetches server status; never grants workplace privileges.
Preview home, public signup, patient appointments and doctor workspace are distinct
views in the same disposable harness. Separate mock requests per doctor. 64 Node
tests, strict TypeScript, Vite build and Chromium smoke passed, including no
signup/patient links in doctor sidebar, application showing clinic item, withdrawal
hiding it, and approved clinic at the other demo workplace. Real route authorization
and current-user profile integration remain A/D dependencies. No main or deployment
changes.

## Thirteenth increment — backend validation and practical appointment times
Appointment times are now a child action inside Today's schedule, not a separate
doctor sidebar item. Hospital times are read-only; an approved clinic doctor
can add/edit times and withdraw an unbooked time (including cancelled history).
No new role or page in the shared shell is required. Existing
upsert_availability(payload) supports an optional op: "delete" and still accepts
the original upsert payload. Scope, booking locks and history preserved.
Node suite: 65/65. Real isolated PostgreSQL integration suite: 17/17 groups
passed, using test-only A/B/D bridge fixtures and actual C SQL, concurrent DB
connections, and app-equivalent database roles. Includes all three migrations,
permissions, transaction rollback, booking races, cross-workplace overlaps,
registration and fictional clinical workflows. See
src/areas/booking/backend/tests/README.md. No shared migrations applied or
database credentials used. Actual Supabase auth, core FKs, role changes,
notifications/session closure, record visibility and storage remain team
integration gates, NOT completed live backend integration.
Strict TypeScript and Vite build, desktop/mobile browser smoke passed for the
updated schedule route, read-only hospital times, clinic add/remove and
existing fictional workflows. Preview is separate from the team repo.

## Fourteenth increment — appointments-only doctor schedule
Doctor dashboard schedule displays real appointment summaries only (booked,
checked-in, completed, and appointment rows). No empty time counts or hospital
availability link. Hospital slot management stays with hospital admin.
Private-clinic appointment-time editing belongs within Private clinic and
requires an active approved clinic context and professional approval. The
optional clinic editor prop does not change existing required component props,
shared contracts, RPC signatures, migrations, auth or another module. Existing
legacy availability route key is retained for integration compatibility but now
highlights Private clinic; the component refuses hospital contexts without
querying slots. Preview loads appointments without a slot-list dependency.
65 Node tests passed. Strict TypeScript/Vite and Chromium smoke confirmed
hospital and clinic schedule appointment-only, pending clinic hides the editor,
approved active private clinic add/remove works, and baseline workflows pass.
The shared shell may optionally supply clinicAppointmentTimes to the existing
profile view when the active workplace is the authorized clinic; no required
prop change or new route, nor changes to other teammates' files.

## Fifteenth increment — doctor cancellation
Doctor schedule remains appointments-only. A booked visit's details now
offer Cancel appointment with a required reason and explicit confirmation.
This calls the existing authenticated cancel_appointment(id, reason) RPC
through cancelDoctorVisit; validates its response, closes linked access via
the existing transactional booking-event bridge, and refreshes appointments.
No production schema, RPC signature, patient module, admin module or auth
changes. The shared doctor adapter must supply the optional cancelAppointment
callback, for example:
  cancelAppointment: async (id, reason) => {
    await cancelDoctorVisit(bookingBackend, id, reason);
    await refetchAppointments();
  }
The existing c_booking_event bridge must persist the patient notification
using its already defined scoped payload. Real A/B notification delivery
remains an integration gate; never create a separate notification service.
The isolated SQL test fixture now checks patient-scoped notification insert,
transaction rollback and exactly one notification on repeat attempts using the
actual C cancellation RPC. Application suite 67/67, SQL groups 18/18.
Strict TypeScript/Vite build and desktop/mobile Chromium smoke also passed:
doctor schedule had no availability display, reason and confirmation were
required, and the fictional patient view showed the cancelled booking plus a
clearly labeled simulated notification.

## Independent P1 completion (optional until team P0 gate)
- Reschedule RPC uses the already agreed `reschedule_appointment(id,new_slot_id)` signature. Atomic replacement at the same doctor and workplace; retain the old appointment ID/time as cancelled (Rescheduled), link replacement using a private FK, send both existing event types in one transaction. Patient cutoff mirrors cancellation (2h); authorized staff can change future appointments. New patient reschedule UI; doctor's dashboard remains appointments-only with cancellation. Hospital-admin/doctor reschedule RPC available for authorized callers; D owns hospital UI.
- Existing appointment event bridge must close the old route, schedule the replacement route and notify the correct patient. New metadata `rescheduledTo` / `rescheduledFrom` lets A produce a single useful reschedule notification rather than contradictory alerts. No production notification system or new access engine created.
- Optional fictional medication duplicate/class and interaction checks: ten invented sample medications, 15 invented symmetric pairs; visible active records only, explicit severe-warning override, server recheck and patient advisory lock. **Not** a clinical drug reference, no dosing advice; do not operate on real care or real patients. Keep the optional P1 migration behind the P0 gate.
- Independently tested: 75 Node tests and 22 isolated PostgreSQL test groups. Tests exercise competing reschedules, rollback of both events and closure, identity and role scope, stop/visibility, concurrent prescription warning.
- Remaining shared integration: A's real auth/session/notification/emergency adapters (including timed access and notifications for the replacement booking), B canonical record visibility/writes/versioning and report download, D approval/onboarding and hospital slot interface. Real PostgreSQL/Supabase test against team's target version still pending. Do not merge or run migrations on live shared data without team review.
- Optional PRD items held: lookup/corrections/episodes/handover need shared access and record contracts. The full clinical formulary/ICD data, P2 body map and advanced safety rules are not claimed complete. Prioritize one coherent P0 journey rather than expanding scope.

## Step 20 — affiliation UX, chart/report viewer, and patient-specific medical summary (P1)
- Affiliation form opens immediately below its trigger and filters active or suspended affiliations by stable workplace ID (name fallback for legacy DTOs). Empty choices have an explicit status. Server approval remains authoritative.
- Both My patients and Clinical records offer an explicit patient-record action in the active workplace. Shared records and reports appear first, with authorized source-labelled inline detail when provided; clinical write forms are a separate tab.
- Medical summary uses a structured, patient/session/workplace-scoped snapshot of shared active records and authorized details. Exact recorded facts are placed in named sections without AI, inferred diagnoses, or guessed medication status. Missing information is explicit. The preview and real PDF use the same summary structure; download re-fetches records and requires a new preview if content changed. No original records or files are written.
- Independent tests cover two distinct patients, wrong patient/session/workplace, expired/closed sessions, private and pending records, malformed record responses, explicit missing data, original data immutability and change detection.
- The local combined preview uses patient-specific **fictional** records; the lab report viewer shows authorized record details, not original attached binaries. It now preserves typed fictional consultation facts and medication active/stopped facts. Connecting actual B records/files requires the approved shared read service; no real medical record access is claimed here. English PDF export uses jsPDF already in the team's package; unsupported scripts fail explicitly until a multilingual font is installed.
- Production gate: A/B must supply authoritative filtered record details, audited export creation, revalidation on current session/visibility, and short-lived authorized original report file previews (no generic getRecord bypass); D remains responsible for hospital approval.
- Prioritize the complete P0 journey (approval, access, appointment, shared lab report, consultation, notification and closure) over speculative P2 features. No AI-generated clinical assumptions.

## Step 21 — scoped patient read and export backend
- Actual C PostgreSQL read RPCs, complete authorized snapshot requirement,
  explicit field projection and source/date attribution. Server generates
  summary content, never AI-inferred medical facts.
- Short-lived doctor/session/patient/workplace-bound preview metadata; export
  revalidates role, expiry and complete snapshot digest under row lock;
  single-use and transactional metadata-only audit. No emergency export.
- Existing patient/lab mock records used in the separate combined rehearsal,
  rather than unrelated C sample reports. Accepting a lab report alone keeps
  it hidden; explicit sharing makes it visible. Revoking sharing invalidates
  an existing summary. Original record contents unchanged.
- C read adapter and GUI fail closed on invalid/mismatched/stale response.
  The step 20 affiliation UI and record-detail viewer remain available.
- Standalone Node tests 85 passed; standalone PostgreSQL 27 groups passed,
  combined PostgreSQL 29 groups passed with shared core schema and test
  bridges. Production integrations remain gated: A/B approved and complete
  read/session/audit bridges and D affiliation approval. Attachment viewing
  requires B's protected file service. See PATIENT_READ_INTEGRATION.md.

## Step 22 — doctor notifications
- HTML-matched top-bar bell/unread badge and inbox, read/mark-all, scoped
  appointment detail and active-appointment navigation. Existing mock booking
  events power the separate rehearsal (new booking, patient/hospital
  cancellation and reschedule). No clinical content or wrong-workplace alerts.
- Existing SQL event payload adds server-derived actorRole; real A delivery
  remains required. No parallel notification store or new production RPC.
  Test-only bridges exercise doctor recipient, deduplication and rollback.
- Independent Node 90 passed; combined C 109 passed; PostgreSQL 28 standalone
  groups and 30 groups with core schema passed. Real Supabase and Realtime
  depend on A's reviewed notification service.
- Do not add unsupported sidebar screens; prioritize A lookup and B/D
  correction/versioning only when those contracts are ready. Body map and
  handover are P2 stretch goals. No assistant access.

## Step 23 — patient body map
- Original anatomy illustrations, front/back clickable regions and a
  patient-specific map of already-authorized records. Unclassified means
  missing/unrecognized region, not a diagnosis or general/systemic disease.
- Reuses the normal care session and existing scoped chart/detail RPC,
  adds optional explicit region metadata; no additional patient store.
  Explicit body region selector on diagnosis entry. Rehearsal only until
  A/B production bridge and B's canonical metadata mapping are reviewed.
- Sidebar map and chart action wired in the integration copy, with expiry,
  focus/refresh revalidation, scoped record preview and responsive layout.
- 95 standalone Node, 115 combined C tests, 29 standalone PostgreSQL
  groups and 31 with core/test bridges; typecheck/build and browser passed.
- Hospital cancellation alert delivery for the authorized hospital admin(s)
  is documented for A/D; no claim of live cross-role delivery yet.

## Step 25 — F10 original report preview
- Reusable doctor attachment viewer for PDF/JPG/PNG in Clinical records and
  body map, scoped metadata, short-lived signed-link adapter, bounded
  download and exact file validation. No new table/RPC or shared auth.
- Production connection requires B's authorized attachment metadata and
  existing signed-file service with A session enforcement; see
  REPORT_FILE_INTEGRATION.md. No mock fallback for live mode.
- Separate combined rehearsal retains exact fictional upload bytes in
  B's existing local in-memory store only. Pending/accepted-but-private
  reports remain hidden; seeded metadata with no file shows a true empty.
- 101 standalone and 144 combined targeted tests passed; typecheck and
  original PDF/PNG browser rehearsal passed. Native PDF rendering is
  browser-provided. Existing SQL suite unchanged; production gates remain.

## Step 27 — appointment window, lookup, emergency and regional navigation
- Server-only C SQL appointment-window helper checks the exact ±24h
  boundary, actor/patient/workplace and terminal outcomes; A's real
  session bridge, reaper and heartbeat remain merge requirements.
- Scoped lookup request form, approved one-use entry adapter, and
  lookup-restricted chart action. Actual approvals remain A/D-owned.
- Emergency record detail and original attachment reader preserve exact
  three-stage authorization and deny stale/wrong-category responses.
- Body map now includes limb regions, record-presence colors, record-type
  and text filters, counts and chronological chart navigation.
- Separate combined fictional rehearsal exercises appointment re-entry
  after idle, one-use lookup, patient-derived emergency records, Amina's
  in-app notification and metadata-only scoped audit; no live admin delivery.
- See ACCESS_WORKFLOW_INTEGRATION.md for backend handoff and production gates.
- 107 standalone Node tests and 30 PostgreSQL test groups passed locally.

## Phase 2 — shared foundation synchronization (Fatima, 20 Dec 2026)

- A1 agreement: approved baseline 1e1314d0d537f126305fc4802bdd247843ae03fb;
  local merged archive HEAD 8ffdef45746b935d580f2b189a77ed719cd96906.
  Reviewed docs/review/module-c-strict.patch and applied its nine C-only
  file changes. Fixed remaining C lint diagnostics without weakening
  strict compiler settings, skipping assertions or changing shared config.
- Replaced P0 shared booking/clinical Supabase placeholders with
  typed signed-in RPC adapters and explicit response/error checks. Added
  optional A-auth-injected C mock booking factory, sharing one store within
  the workspace, denying unauthenticated requests without a fallback.
  Pending mock clinical service needs B's authorized shared records.
- Added typed route exports/props, D profile mutation bridge, A emergency
  action bridge, A appointment-open helper and scoped B clinical writes.
  No modifications to team routes, auth, B or D adapters, shared contract,
  dependency versions, migration files or .env.local. Registration
  remains blocked on A's secure enrollment contract/receipt.
- C drafts remain outside migrations under the six A1 reserved versions.
  Rescheduling, medical summary, demo safety additions and other optional
  features stay gated. Live dependencies and real event/permission
  mismatches are listed in src/areas/doctor/backend/PHASE2_HANDOFF.md.
- Validation against the exact uploaded source archive:
  strict typecheck PASS (55 supplied errors resolved), lint PASS,
  doctor/booking Node 107/107 PASS; six C draft SQL migrations in disposable
  Postgres with test bridge fixtures: 30/30 integration groups PASS
  (race/slot contention, transactional event rollback, private/expired/
  wrong context denials, sample allergy override, two-patient scope).
  This is not a run against the shared Supabase project.
- Shared Vitest + new adapter tests: 54 passed / 1 failed, 8 files.
  All eleven new adapter tests passed. One foundation assertion at
  tests/foundation.test.ts:77 expects booking search to still throw
  AdapterPendingError; A1 requires UNAUTHENTICATED for unauthenticated
  mock requests and the Supabase C adapter now makes real signed-in
  RPC calls instead of being a stub. Request A review/update that assertion
  to match the approved contract. No change to A's test or config.
  Run Vitest with the two C Node-only directories excluded from Vitest
  discovery, then execute all of their tests in Node separately. No tests
  hidden. Unfiltered Vitest otherwise fails on those Node-only test files.
- Both Vite builds and the two independent artifact checks passed.
  npm ci offline in the review environment could not retrieve a cached
  dependency; tests used an existing local node_modules tree with matching
  lockfile dependency versions, without changing package files. Repeat
  npm ci/test/build in Fatima's actual Windows clone.
- Phase 2 status **BLOCKED** for full integration: dependency approvals,
  A shared mock composition, current B/D real bridges, shared foundation
  assertion and final live verification remain outstanding. C-only patch
  is ready for local review/commit; no push/merge/deployment/Phase 3.

## Phase 2.5 | Integration corrections

aab30d8 adds professional number, licence, degree and photo requirements,
typed staged enrollment and strict completion fields. 8083b4b adds guarded
chart and detail reads, withholds summary grants and tests account changes.
Use src/areas/doctor/backend/PHASE2_HANDOFF.md for route props and dependencies.
C typecheck and ESLint passed. All 108 standalone Node tests and 12 adapter
tests passed. Portal and Admin builds and both isolation checks passed.
The updated A foundation assertion was tested in the combined snapshot.
A changes are local to Zayan and must be reviewed separately.

The isolated snapshot used A faf9282, C 8083b4b, D 6337043 and B 29d9404
(dfcb539 changes only documentation). A's reviewed mock composition was
retained. The first assembly lacked D's test packages. With D's package
files, matching cached lockfile dependencies and Tailwind config, strict
TypeScript, all 207 Vitest tests across 29 files, both production builds
and two build isolation checks passed. Manual snapshot, not a passing
migration gate. No hosted changes or integration merges.

Disposable PostgreSQL 15 ran the A and D migrations and all four C P0
drafts with test-only B clinical helpers. Enrollment, pending hospital
affiliation, security, D tests, repeated scheduler and seed checks and the
booking race passed. All 30 public tables had RLS enabled. Live verification
is BLOCKED by the trusted evidence service, B clinical helpers and protected
files, unknown applied history, the duplicate 090000 version and B 42P13.
Hold all four drafts and both P1 reservations. See the handoff for details.

## Phase 2.6 | Local review

d0c2344 adds createHospitalSchedule with scoped listing, slot mutation and
cancellation. It discards results on actor or workplace changes. C strict
typecheck, ESLint, 108 standalone Node tests, 14 focused adapter tests and
both builds passed. See src/areas/doctor/backend/PHASE2_HANDOFF.md.
Live signup awaits verified evidence ingestion. Scheduling awaits the
approved appointments migration and D screen wiring.

Combined A 3bfd650, C d0c2344, B dfcb539 and D d3e06a7 in an isolated
snapshot using matching cached dependencies. Preserved the reviewed D
administration exports alongside A's data composition. Strict TypeScript,
232 Vitest tests in 33 files and both production builds including two
isolation checks passed. This was a manual snapshot. No hosted operations,
PR merges, full clean-install runner or browser run in this pass.

Local PostgreSQL 15 passed A/D migrations, four C P0 drafts, registration,
hospital scoping and masking, security, job, seed and booking race checks.
All 30 tested public tables had RLS enabled. B clinical helpers were test
fixtures. B's version collision, purge repair and real clinical helpers
remain open at dfcb539. The reported empty public schema and missing ledger
do not establish manual migration history. Hold deployment and P1.

## Phase 2.7 | Integration review

86a68f3 preserves imaging as a distinct shared record in the chart,
detail parser, report actions and laboratory filters. eea8cfe updates
the test enrollment fixture and verifies P1 summary denial. All 31
standalone PostgreSQL groups passed using the installed PostgreSQL
binaries and pg client in place of the embedded-postgres launcher.
P1 checks used a disposable test role only. No release grants changed.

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

## Phase 3.4A | Local pre-integration, 2026-12-21

Zayan working on Fatima's behalf. Local merge 490881d includes approved
integration/team 3509293400e3f5e1bcaf34d33ec82b3e9f472d0c on e175b62.
5bfbfd7 connects session and data adapters. d461bdf mounts the Portal
screens and adds regression coverage. B f97d093 was tested only in a
separate copy. No feature push, pull request or hosted operation.

| Local snapshot | Vitest | Playwright Chrome | Build isolation | Offline release |
| --- | --- | --- | --- | --- |
| A+D+C | 131/131 | 25/25 | 2/2 | 4/4 |
| A+D+B+C preview | 242/242 | 27/27 | 2/2 | 4/4 |

Both passed strict TypeScript, ESLint and Portal and Administration builds.
Used cached dependencies with identical lockfile hashes. The two snapshots
used distinct directories. B's screen mounts and browser assertions were
preserved in the preview alongside the new C routes. The older placeholder
assertions now check the registration, doctor navigation and appointment UI.
The booking test fixes the browser date to the shared December fixture week.

C standalone Node tests passed 110/110. C PostgreSQL groups passed 31/31
using a disposable PostgreSQL 15 launcher and pg in place of the absent
embedded-postgres launcher. This included test-only P1 exercises.
The four-module SQL rehearsal used the actual 23 A+D+B migrations, C P0
drafts in reserved order, local Auth and Storage metadata fixtures and no
B clinical stubs. B, D, booking, enrollment, trusted enrollment, security,
repeat seed and concurrent booking checks passed. All 40 public tables
had RLS enabled. No live browser, evidence upload or file transfer tests.

Wait for B review and its official merge before Phase 3.4B. Recheck the
actual merged baseline, resolve shared mounts and tests, and rerun the
combined checks. See the Phase 3.4A handoff for remaining live dependencies.

## Phase 3.4B | Final integration candidate

PR #3 merged into integration/team at 3e8fd01783c6d252fbf4fed06dcf09dc7ac07a65.
Module C incorporated that exact baseline in 0ef4655. Resolved the shared
Portal route map and registration checks with both B and C screens intact.
9df6d00 removed the temporary patient identity fallback. An unavailable
B profile now fails closed, including in development.

The clean team candidate runner passed install, strict types, A/C adapter
compatibility, 110 standalone Node tests, 243 Vitest tests and both builds.
Both isolation tests, ESLint, four release checks and 27 Chrome tests passed.
The final browser test revision verified the two-hour cancellation cutoff,
next-day cancellation and navigation back to B. TypeScript was repeated
after updating the test. npm warned about jsdom and w3c-xmlserializer on
Node 24.11.1. Use Node 24.15 or later within the 24.x release line for CI.

Disposable PostgreSQL passed 31 standalone groups using the local PostgreSQL
launcher. The combined rehearsal staged C's four P0 drafts under their
reserved names in the temporary copy only. All 27 ordered migrations,
B and D SQL checks, registration, security, repeated seed and booking race
passed. All 40 public tables had RLS enabled. Auth and Storage metadata
were simulated. No hosted data, file transfers or deployments were tested.

Next step is independent review of the Module C PR. Keep live deployment
on hold pending migration history confirmation and the outstanding live
interfaces in the handoff. P1 remains disabled.

## Phase 3.4D | Open chart revocation | 2026-12-21

The appointment chart retains no reusable query cache. A component-scoped snapshot is revalidated using the existing audited chart RPC and the actor/workplace checks before and after each read. The chart is keyed by actor, workplace type and ID, visit, patient and grant. The active screen refreshes five seconds after a successful response. A five-second request timeout, failed authorization, offline event or the earlier of the grant and server expiry locks the view. Hidden pages drop the snapshot and require a fresh read on return. No background check requests an idle-time extension.

A removed record remounts the chart content to discard expanded details, medication lists, and local drafts. The UI discards superseded reads. Detail and clinical action failures also lock the chart until the doctor exits and reopens access. Unsaved input can be lost on these safety transitions. Server checks remain authoritative. Polling is not instantaneous. Allow a polling interval plus network latency under normal scheduling. Budget for repeated audit writes and confirm performance on disposable Supabase before release. No schema, shared contract or live settings changed.

Nine focused component regressions cover preview removal, suspension, identity, workplace, role changes, detail denial, expiry, timeout and stale responses. Existing C SQL stays in draft locations. Live enrollment, clinician file transport and emergency authorization remain separate dependencies.

Verification on the 6b38aa3 baseline plus 723ed9b, da6aea1 and 8954091 used the isolated Phase 3.5A locked dependency snapshot. npm ls, strict TypeScript, ESLint, 251 Vitest tests (35 files), 110 standalone Node tests, both production builds, two build isolation tests, four release checks, 27 Chrome mock scenarios and four intercepted setup scenarios passed. Worker startup and three existing UI tests initially timed out or failed under simultaneous load. Vitest passed with one worker. The first Portal navigation also timed out with shared Vite caches. Two full Chrome runs passed with per-site caches and the original assertions and time limits.

All 27 migration digests matched the rehearsal manifest. Disposable PostgreSQL passed 31 standalone C groups and the combined P0 sequence including 40/40 public tables with RLS, seed and scheduler repeatability, booking contention and lab reservation contention. Auth, Storage metadata and scheduler calls were simulated. P1 drafts were exercised only by the standalone harness. No hosted changes. Request fresh B, C and D reviews on the pushed head before merge.

## Phase 3.4F | Hospital and clinic slot concurrency | 2026-12-21

Starting from 0751c5e on feature/doctor-appointments. Previously, simultaneous inserts with different IDs could reach the GiST exclusion check before either committed. The reproduction returned 19 deadlocks in 150 pairs. The unapplied c_appointments.sql draft now locks one doctor across all workplaces before the slot row, rechecks the authenticated actor and provider after waiting, and holds the lock through transaction completion. Create, edit, clinic upsert and soft delete share that order. Exclusion and uniqueness errors still map to VALIDATION_FAILED. No deadlock handler, constraint removal, permission change or audit bypass.

Disposable PostgreSQL 15.20 on Windows used the local native launcher in place of the test package's embedded launcher. Two 500-pair standalone runs and one 500-pair combined rehearsal produced one winner and one validation error in every pair, with zero deadlocks. The final standalone suite passed 33 groups including partial overlaps, competing edits, a deletion racing an edit and a clinic insert, and unrelated doctor progress. The separate combined run used A's login, workplace and audit routines and verified 500 slots and 500 matching audit rows. The shared audit append still serializes independently of scheduling. All 27 ordered SQL sources applied on disposable instances with 40/40 public tables under RLS. Booking and lab reservation races passed.

Dependency tree, TypeScript, ESLint, 251 Vitest, 110 standalone Node, 27 Chrome mock scenarios, four intercepted setup tests, both production builds, two isolation checks and four release checks passed. Auth infrastructure, storage metadata and scheduler calls were simulated. No hosted changes. P0 SQL remains in draft locations and P1 remains on hold. Refresh the rehearsal manifest digest for c_appointments.sql before any promotion. Request fresh reviews of the final PR head from C, D and B.

## Phase 3.4H | Patient privacy revocation | 2026-12-21

PR #4 at `2fb102d` still displayed revoked records until a full refresh.
Zayan's A/C changes in `6383881` and `7e7993b` subscribe before rendering
clinical content. A signal immediately unmounts the old chart, including
open details and unsaved drafts. Reconnection requires a fresh authorized
read. Late responses from an earlier view are ignored. A missing subscription
keeps the chart hidden. The Portal still requires a live grant for clinical use.

While visible, the chart checks its opaque revision every 400 ms and locks
if the last check is 900 ms old, measured from request start. The five-second
clinical refresh remains. The new checks add about 2.5 small requests per
second per open foreground chart plus a confirmation after each full read.
Slow connections may require reopening access. Browser stalls and delivery
delays mean the local timing result cannot guarantee hosted performance.

[Local verification](SECURITY_TESTS.md) passed, including the Chrome test
for a delivered event and a missed event. Request fresh B, C and D review
of the same head. Keep the SQL drafts, P1 and hosted deployment on hold.

## Phase 3.6C | Independent Portal completion — batch 1 | 2026-12-21

PR #4 was human-merged into integration/team at
bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6. Fatima verified its tracked
tree matches reviewed head 39a44bc65de69519ec88f736136cfd9787862857;
the combined candidate runner passed install, types, adapter compatibility,
C Node tests, unit tests and build.

This batch was developed against that reviewed source archive in an isolated
workspace. Mount appointment inbox and unread badge in the existing doctor
Portal, reuse the shared C mock booking store, add scoped notification read
state, and provide read-only terminal appointment history. Appointment
references distinguish rows while verified patient labels are pending.
Keep live inbox calls on the existing A service, with C presentation
filtering by the authorized appointment list; server-side workplace-specific
notification scope and event/recipient handling remain A's responsibility.
Use no clinical text in C demo notifications. Patient cancellation, history,
mark-read and a different workplace are exercised in the actual mock Portal.
No chart authorization or SQL draft changes.

Next handoffs:
- A (Zayan): approved signup evidence staging and verification, live provider
  directory/profile and roles, emergency identity and scoped read/expansion,
  workplace-scoped notification reads/writes and hospital-recipient delivery.
- B (Zainab): approved scoped record and attachment DTO/transport, emergency
  category mapping, and tested fictional-only allergy fixture integration.
- D (Ayesha): consume existing hospital scheduling adapter; notifications
  need an A-authorized hospital inbox projection. No C slot RPC signature change.
- C (Fatima): connect the remaining P0 interfaces when the reviewed handoffs
  are available, verify appointment closure and clinical operations on an
  approved disposable backend, and maintain the patient privacy regressions.

No source migrations promoted, no P1/P2 or AI paths enabled, no hosted
requests, deployment, merge or push by this batch. Live verification
and full Module C completion remain outstanding.

Verification of this batch in a clean-source Linux scratch workspace with
Node 24.24.0 and the existing lockfile dependency snapshot:
- Strict TypeScript and ESLint passed.
- Vitest: 270/270 (37 files), including seven new scoped inbox regressions.
- Standalone doctor/booking Node: 111/111.
- Both production-mode builds with mock environment and both existing
  build artifact assertions passed. Stricter cross-site bundle composition
  remains D/A's separate release blocker.
- Local Chromium: five Module C mock browser scenarios passed, including
  the new booking/cancellation/inbox/history/workplace test. Its first
  attempt found an ambiguous accessible label; the bell label was fixed.
- Local Chromium intercepted chart privacy case: 1/1 passed (delivered and
  missed signals). Not Google Chrome or hosted Realtime verification.
- Database tests were not repeated in this batch; SQL and migration
  digests are unchanged. Earlier database results belong to the reviewed
  Phase 3.4H baseline, not a new database run.

The Windows feature branch must still be synchronized to the approved
baseline and the patch applied and verified there before local commit.

## Phase 3.6C | Appointment navigation and safe closure — batch 2 | 2026-12-21

Fatima verified batch 1 on Windows: 270 Vitest, 111 standalone C/booking
Node tests, typecheck, ESLint and both builds/artifact checks passed.
The local batch 1 commit is 6c811b2d5d82fc80953d6850e62888fd764d2f46.
This patch is based on that exact content, not a new integration baseline.

- Request chart access directly from a scoped appointment detail, or from
  the clearer My patients list. The existing half-open appointment window
  helper governs both routes; navigation itself never grants a chart.
- Preserve unresolved bookings from earlier Karachi calendar days in a
  Needs outcome tab. Finished/cancelled/no-show visits remain history.
  Expired bookings do not reacquire clinical access when resolving outcomes.
- After an unconfirmed outcome/cancellation, block further row actions
  until the integrated schedule refresh succeeds.
- Pin initial appointment grant requests to the expected doctor identity.
  Explicit End access and Switch access conceal records and stop local
  chart monitoring immediately. An unconfirmed closure shows a retry
  screen; a late response after navigating away cannot reopen the chart or
  navigate the new view. Unmount requests best-effort closure, without a
  duplicate while a close is already pending.

No grant, idle time, revision interval, RPC name, database draft or shared
route map was changed. This batch does not add live authorization services.
The current mock Portal still does not fabricate clinical records. A
failure/timeout during a closure leaves its server status unconfirmed;
client concealment is not a guarantee of database revocation. A remains
responsible for enforcing grant expiry, closure and recovery. B/A report,
emergency and prescription eligibility interfaces are still required.

Local isolated verification (Linux, Node 24.24.0, unchanged lockfile):
275/275 Vitest (38 files), 112/112 standalone C/booking Node tests, strict
TypeScript, ESLint, both builds and 2/2 existing artifact checks passed.
Six mock Portal Chromium scenarios and the intercepted chart-privacy
scenario passed. The first new browser attempt hit the expected login
inactivity boundary after a simulated day jump; the test was corrected to
sign out and sign in at the new simulated time, without weakening guards.
No hosted services were contacted. PostgreSQL was not rerun; all SQL
drafts and scheduling serialization remain unchanged. Deployment,
stronger site-bundle isolation and full live service checks remain gated.

## Phase 3.6C — independent transport/enrollment preparation (2026-12-22)

Based on the preserved source corresponding to pushed Module C `dac68be`
(after `6c811b2`), not on the older ae4a58c security candidate. The original
notification, history, navigation and confirmed closure implementation and
regressions are retained. No shared contracts, data composition, SQL drafts,
migrations, A/B/D source, or public routes were modified.

- Prepare the scoped doctor attachment metadata and signed URL transport for
  the injected authenticated Portal client. Reject malformed UUIDs, missing
  scope and untrusted URLs; check identity/workplace and expiry before and after
  transport calls. Separate ordinary appointment access from lookup/emergency.
- Prepare optional `AppointmentChart.reportService` binding. The current Portal
  does not inject it, so doctor file access remains disabled. Retain B/A server
  gating, never fallback to patient access. Validate the reviewed conservative
  signer expiry bound (65s including allowance) and limit local preview to 60s
  from the request start or any earlier session/record deadline.
- Construct a separate evidence-only staging DTO matching A's handoff. Email and
  password never reach staging, and completion receives no files/credentials.
  Confirmed Auth, approved directory, evidence scanning and server enrollment
  remain prerequisite gates; live public registration remains unavailable.
- Add regressions for invalid scope, aborted/expired and late signer responses,
  default-disabled chart, chart invalidation during sign, and evidence payloads.
  No inactivity renewal, emergency access expansion, live prescription safety
  claim, P1/P2 or AI feature was introduced.

Independent Linux/Node 24.24.0 verification on the local snapshot: 121/121 C and
booking Node tests; 277/277 Vitest tests in 38 files; strict types, ESLint,
Portal/Admin builds and 2/2 existing artifact checks passed. The original
standard build isolation tests do not replace D's stricter bundle audit.
Release guard command attempted 4 cases, all failed during browser startup
(missing Playwright Chromium executable; no release assertions executed).
No new browser or combined SQL/hosted results are claimed. No C SQL source was changed. The
previous candidate's 33 disposable appointment checks and 500 concurrency
races passed for that candidate; the attachment SQL defects remain open.

Next gate: Zayan provides corrected combined candidate preserving both C
commits, then A/B confirm exact-grant logic, default-off ticket issuance,
expiry and eligible upload bucket mapping. Perform combined tests, Deno and
approved disposable Supabase verification; only then consider enabling
protected file access or enrollment. Hand the prepared C patch to Zayan for
review, not direct integration or deployment.

## Phase 3.8C — verified professional profile and workplace selection

Based on our already-published Phase 3.8A commit
`83eff0d866d5d4659016dbaaa3fb4ae71a29f2d2`; isolated on
`feature/phase38-ac-services`, not a change to `review/phase37-combined`.

- Added the minimal self-scoped doctor workspace RPC and proposed migration
  `20261222144000_c_doctor_workspace.sql`. A's active-login/account/role and
  professional/workplace privilege checks are authoritative.
- Real doctor profile and workplace switcher use authenticated read data;
  professional registration details are projected without evidence paths.
  Missing details are shown as not recorded; locked applications are listed
  without switching access. Pending clinic applicants can view their status,
  and only the current approved active clinic gets appointment tools.
- Reused D's existing affiliation, invitation and clinic request mutations.
  Scoped read/action adapter verifies before and after asynchronous calls.
  No new write grants, shared contract changes or clinical content exposure.
- Preserved registration, emergency and report-download gates; four existing
  C SQL drafts are unchanged. The live doctor workspace fails closed unless
  the new read RPC is available. Coordinate provisional migration version and
  pending A enrollment/emergency, B reports and D admin dependencies before
  integration. See `src/areas/doctor/backend/PHASE38C_WORKSPACE_HANDOFF.md`.

Actual checks: strict types and ESLint passed; 336/336 Vitest across 47 files;
121/121 standalone C/booking Node tests; both production builds, 4/4 artifact
assertions and 2/2 strict bundle isolation passed. Disposable rehearsal
applied 35 SQL inputs and passed all 13 groups including new C/A regressions,
booking and report-ticket races; 41/41 public tables retained RLS and the
doctor download gate was off afterward. An initial SQL test fixture syntax
error was corrected and the full rehearsal rerun. Six mock browser cases
failed at launch because this Linux environment lacks the Chromium binary;
no browser assertions executed. New intercepted profile and updated chart
privacy cases not run here. Windows browser verification remains required.
No hosted database changes, deployment, P1/P2/AI or automatic merging.

## Phase 3.8R-C — exact appointment-bound clinical actions

Based on the published A/C branch tip
`3f53e5e2c12e9b77db9a62a6d2213f264e5f1089`, with no teammate-branch merge.

- Proposed additive C migration `20261222144100_c_appointment_clinical_actions.sql`
  uses A's authoritative appointment grant and B's canonical record writer,
  preserving roles, workplace, patient identity, visibility and audit. The
  chart uses the exact session for consultation, diagnosis, report review
  and medication reads; an old chart cannot silently use another grant.
  Existing shared RPC signatures and applied migration sources are unchanged.
- Private and cross-patient review targets are denied; original source
  payload/attachments remain unchanged. A confirmed review refreshes the
  clinical view; requests do not renew inactivity. The Portal has no legacy
  fallback if the proposed migration is missing.
- The chart cannot extend its original grant deadline; original prescription
  writes/demo safety eligibility, doctor downloads, live enrollment,
  emergency read/identity and P1/P2/AI gates remain unchanged or disabled.
  Unconfirmed allergies and the absent ICD catalogue are labelled accurately.
- See `src/areas/doctor/backend/PHASE38RC_CLINICAL_HANDOFF.md` for proposed
  version reservation, dependencies and limitations. Exact-grant guarantees
  refer to the new chart path, not all legacy API consumers.

Actual local verification (Linux / Node 24.24.0): strict TypeScript and
ESLint passed; 339/339 Vitest (47 files), including 41/41 focused chart and
adapter cases; 122/122 doctor/booking Node; both production builds,
4/4 artifact assertions and 2/2 strict site isolation passed. The complete
disposable integration rehearsal applied 36 inputs; 14/14 groups passed,
including the new same-patient multiple-grant, wrong-patient/private
report, expiry and role denial fixture, with RLS enabled on 41/41 public
tables and doctor downloads disabled afterward. Standalone PostgreSQL
33/33 groups, including all 500 scheduling races, passed. SQL tests used
synthetic Auth/Storage fixtures, not a real hosted Supabase service.
An initial test-only type narrowing issue and ambiguous status-selector
failure were corrected and the checks rerun. Offline installation of the
nested test dependencies was unavailable; reused the already installed
dependencies from an earlier checkout with the byte-identical lockfile.
Release checks failed 4/4 at Chromium startup (missing browser executable);
no browser assertions ran. Windows browser verification remains required.
Tailwind still reports the existing nested dependency warning.

Review-ready for this C increment; full P0 release remains blocked by A/B
enrollment and emergency services, canonical allergies, fictional prescription
eligibility, file transport approval, ICD catalogue and combined branch review.
No hosted migration, deploy, push, or shared integration merge here.

## Phase 3.8RC — confirmed doctor enrollment continuation

Based on `0661bde220f86b6ac599c45023503850de2bdfd8`.
C has prepared the post-confirmation doctor enrollment form and adapter:
the verified email and canonical phone are read-only, credentials never
enter the evidence payload, and switching account, login or identity clears
entered details and selected files. The C adapter rechecks confirmed context
before staging, before grant consumption, and before exposing a pending
receipt. It validates the approved hospital directory snapshot and all
three evidence files without inventing a new authentication or approval
system. This is a C-local proposed continuation, not an enabled live route.
The old photo-only proposal in the onboarding handoff is superseded by
the agreed professional number, licence, degree and photo requirements.

Actual verification: strict TypeScript, ESLint, 342/342 Vitest (48 files),
126/126 doctor/booking Node, both production builds, 4/4 artifact assertions
and 2/2 strict site isolation passed. A test-only tuple typing error was
corrected before the successful full rerun. The existing Tailwind warning
remains. No SQL changed; SQL, browser and hosted verification were not rerun
for this increment. All tests used fictional data and local simulations.
See ONBOARDING_INTEGRATION.md for A's confirmed Auth/identity getter, safe
directory and enrollment activation dependency. No public live enrollment
or doctor download flag changed; no hosted operation, push or shared merge.

## Phase 3.9C — hospital booking updates and emergency revalidation

From the published combined baseline `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`.
Added proposed migration `20261222153000_c_hospital_booking_updates.sql`,
a private transactional hospital-scoped event store and authenticated
metadata-only feed/list acknowledgement adapter. No patient identity, booking
identifier or clinical content is returned. D's UI integration and A's
review remain pending; no user-wide notifications were broadened.
Emergency record details are revalidated before and after loading, preserving
the earlier grant expiry and failing closed on unconfirmed content; live A/B
emergency interfaces remain required. See `docs/PHASE39C_HANDOFF.md`.

Local results: 351/351 Vitest, 128/128 Node, ESLint passed; disposable SQL
rehearsal 38 inputs and 16/16 groups, 41/41 public tables RLS enabled, booking
and ticket contention passed, doctor download gate disabled. Typecheck could
not complete because the existing D pdfjs-dist package is unavailable here
(two diagnostics in evidencePdf.ts); full typecheck, production builds and
strict bundle checks must be rerun in the dependency-complete Windows
checkout. Browser, Deno and hosted checks not run. No prior migration edits,
hosted changes, shared merge, push, deployment or new live gate activation.

## Phase 3.9 combined review

Preserved all four owner tips on a separate review candidate. Fixed the
A/C emergency-open receipt to use the confirmed patient reference rather
than the scan reference and restored the Admin-only C feed RPC transport.
D feed is composed with C's scoped service. Proposed additive 154000
suppresses duplicate/unscoped new A hospital fanout; A/D approval required.
No prior migration changed and no live gate enabled. See
`docs/PHASE39_COMBINED_REVIEW.md` for remaining owner blockers.
Combined checks: 377/377 Vitest, 128/128 Node, lint and Portal build passed.
43 local SQL inputs applied; 17 groups passed and 2 failed (B registration
and separate B emergency fixture). Typecheck blocked by missing PDF
dependency. Admin build/isolation, browser and Deno unverified. This
candidate is blocked for release; no hosted changes.

## Phase 3.9R-C — confirmed clinical continuations

Created from `7b2541ffc65da888000c336877124480b22c89b8`.
Composed A confirmed doctor enrollment context and staged evidence service
with the C registration adapter, rechecking identity, policy version and
approved directory. Added Portal-only B emergency reader composition with
A session state/actions, exact grant/patient/workplace binding, before/after
authorization and durable metadata-only closure/outcome handling. Existing
emergency UI hides expired outcome submission. A/B live verification,
identity/recovery and confirmed Auth continuation remain outstanding; no live
route was activated. See `docs/PHASE39RC_HANDOFF.md`.

Actual local checks: full Vitest 390/390 (60 files); new focused 13/13
(included); doctor/booking Node 128/128; lint and Portal build passed.
A test-only optional tuple access diagnostic was fixed and focused tests
and typecheck rerun. Strict typecheck still reports only the two existing
missing pdfjs-dist diagnostics in D's evidence renderer. Admin build,
artifact checks, strict site isolation, browser and Deno checks not run
here. Full Windows build verification required. No migration changes,
so known combined B SQL failures still stand; SQL not rerun this increment.
No hosted changes, push, deployment or shared merge.

## Phase 3.9R-C emergency/enrollment Portal wiring

Correction branch `feature/phase39r-c-emergency-enrollment`, based on
`01e87bd7d041a29557c45784240ba4960770f2ef`; A contract ref
`9a1ccd6f3a8bb5e952e1f6917a17999fb9275c65`.

Portal emergency access now calls A's confirmed-phone identity matcher and
clears the patient phone when matching settles. Recovery calls A's
`a_recover_emergency`; active sessions bind the server-confirmed patient
reference and original expiry before B reads. Closed recovery returns only
outcome metadata, and closed sessions cannot load clinical details. The
verified hospital doctor route now mounts the C emergency view with A/B
services, and the private step uses A's password confirmation dialog.
Doctor registration now obtains A's confirmed Auth identity and safe
directory before rendering the password-free professional enrollment form.
Routes remain gated if approved services or verified context are unavailable.

Focused coverage includes successful match/recovery, expired recovery, wrong
workplace, revoked doctor context, stale responses, closed-session record
denial and confirmed doctor continuation. Full `npm run check` passed:
TypeScript, ESLint, 394/394 Vitest, Portal and Admin builds, and 4/4 build
isolation checks; final lint emitted no warnings. Live hosted Auth, PostgREST, Storage, scanner and
scheduled cleanup remain unverified. No migration, shared merge or deployment.

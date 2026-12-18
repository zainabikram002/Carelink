# CareLink | Fatima | Module C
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

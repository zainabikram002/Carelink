# Module C Phase 2.6 handoff

## Scoped scheduling for Ayesha

Import createHospitalSchedule from src/areas/booking. Pass api.auth,
a BookingBackend, the current hospital admin user ID and hospital ID.
Use A's mockBooking or createBookingBackend(bookingRpc) in live mode.
The adapter checks auth and workplace before and after each call.

- listSlots(doctorId) returns the current hospital's future slots.
- listAppointments() returns id, slotId, doctorId, status, startsAt,
  endsAt and the constant patientLabel Masked. No clinical data or names.
- manageSlot(op, slot) accepts create, edit or delete. Supply a stable UUID
  as slot.id, doctorId, locationId, startsAt and endsAt. Retain D's existing
  creation action if using server-issued IDs.
- cancel(id, reason) returns only the checked ID and cancelled status.

The live transport requires the approved C appointments migration. Do not
mount raw patient lists in admin views. Appointment and signup routes still
need authenticated providers. Bind createDoctorRegistration to a trusted
stage implementation plus A's completeDoctorEnrollment once available.

## Phase 2.5 historical context

Reviewed C eb65b10 against A d9e54f7 plus local A 7c2ec44 and faf9282,
B dfcb539 (code unchanged from 29d9404) and D 6337043. Use mock mode. Live release remains blocked.
A must submit its local changes separately. Do not apply the drafts to hosted Supabase.

## Migration reservations

| Reserved version | Source draft | Gate |
| --- | --- | --- |
| 20261219123000_c_doctor_registration.sql | doctor/backend/c_doctor_registration.sql | A/D trusted signup bridge and agreed receipt/profile |
| 20261219124000_c_appointments.sql | booking/backend/c_appointments.sql | A booking context/event present; A directory present, verify with real provider data |
| 20261219125000_c_clinical.sql | doctor/backend/c_clinical.sql | A clinical context/event present; B clinical write/visibility/stop/review and fictional-allergy bridges |
| 20261219130000_c_patient_read.sql | doctor/backend/c_patient_read.sql | A chart permissions and event support; B scoped complete details; keep summary export P1 gated |
| 20261219131000_c_reschedule.sql | booking/backend/c_reschedule.sql | P1 hold, depends on appointments and A events |
| 20261219132000_c_demo_safety_p1.sql | doctor/backend/c_demo_safety_p1.sql | P1 hold, depends on clinical; fictional only |

## Registration and server responsibilities

Pass createDoctorRegistration(service) as DoctorOnboarding.register.
stage(input) is the trusted enrollment boundary. Use Auth for credentials,
verify identity and phone, normalize registration number and E.164 phone,
inspect photo, licence and degree in private quarantine, check size, content,
ownership and consent, and stage an expiring A grant. Never serialize this
input as RPC arguments. A must still supply this service and private upload
policy. No live registration should be enabled until then.

complete(payload) must authenticate the grant owner server-side. Only that
service calls register_doctor(payload jsonb). The allowlist contains enrollmentId,
qualification, specialty, numeric yearsExperience, verificationConsent,
workplace and hospital-only hospitalId and department. A consumes the grant
once via c_prepare_doctor_registration(payload jsonb). D creates a pending
hospital request via carelink_private.d_enroll_affiliation. A 121500 fixes
the private schema reference. Only pending verification is accepted.

## Backend and data composition

A provides c_booking_context() and c_bookable_providers() returning JSONB,
and c_booking_event(text,jsonb) for appointment events. Use createBookingBackend
with the signed-in RPC transport. Pass the authenticated B patient ID.
Hospital slot operations use manage_hospital_slots(op,payload) with the scoped
location and doctor IDs. A injects workspace auth into mockC. Mock data
does not persist across sites.

For charts call createScopedPatientReads(api, route, ctx, doctorUserId, rpc).
The chart and detail RPCs require patient_id and session_id, plus record_id
for detail. A c_clinical_context(patient uuid, permission text) supports
chart_read and report_read via an active appointment. Match the returned
sessionId, patientId, workplaceId and expiry. Audit via c_clinical_event
(action text,payload jsonb) with patient.chart_read or patient.record_read
and matching patientId, sessionId and recordId for detail. Separate emergency
access remains mandatory. Summary RPCs stay revoked.

B must implement these internal helpers. Restrict access to authorized server
workflows and recheck record ownership, session, visibility and status.
Never use the disposable SQL fixtures for deployment.

| Required B function | Returns |
| --- | --- |
| c_doctor_shared_details(patient UUID, session UUID, workplace UUID) | JSONB array of active shared details |
| c_clinical_visible_record(UUID) | boolean |
| c_demo_allergy_tags(UUID) | JSONB, fictional data only |
| c_clinical_write_record(UUID,text,JSONB,JSONB) | UUID |
| c_clinical_stop_record(UUID,text) | void |
| c_clinical_report_target(UUID) | JSONB |
| c_clinical_mark_reviewed(UUID,UUID) | void |

The read DTO is an array of {record, facts}. Validate record.id, patientId,
sessionId, active status, shared visibility, kind, source, title, date and
optional bodyRegion against c_patient_read.sql. Reject duplicate IDs.
The report target must return eligible and patientId for an authorized
active shared report. Recheck eligibility under lock before changing review
metadata. Confirm upload eligibility and file transport before enablement.
B's listDoctorTimeline mock cannot authorize live chart access.
Clinical bridge: createScopedClinicalPort(api, route, ctx, doctorUserId, rpc)
dispatches consultation/diagnosis to B's createMedicalRecord with the
shared Workplace shape, and the existing clinical RPCs for safety/save/
list/stop/review. It checks the current doctor, workplace, route type,
patient and expiry before/after requests. Server authorization remains
mandatory. C's existing createPatientReadPort requires B shared details; no fake records. A must provide route discovery,
touch/close and session recovery. openBookedAppointment(api, bookingId,
patientId, ctx) consumes A's existing requestAccess appointment reference,
validates returned patient, doctor, scope, context and expiry. Automatic
eligibility begins 24h before scheduled start; opening is on demand.
Server determines end, idle timeout, and authored record visibility.
A's current implementation rejects reopening an already active session;
recover the existing session instead of blindly retrying.

Emergency bridge: createSharedEmergencyPort(actions, reads) consumes
A's doctorEmergencyActions (including secure private reauthentication and
outcome submission). Owner-supplied identity matching and authorized
session-view readers are required; no fake summary or clinical data.
Keep staged summary → justified shared → justified, reauthenticated
specific private category and two-hour expiry. Full shared reports and
permitted private category records are shown only once the server grants
those levels. A/B must supply emergency record detail and protected file
access; A/D own alerts, accountability and audit projections.

## Route and props handoff (Ayesha, Zainab)

All component and props exports are typed, no shared route edits.
Import from src/areas/doctor or src/areas/booking (index.ts).
Use existing A RequireRole, actual auth/workplace, and D shared layout.
Remount scoped screens and clear protected state on any identity/context
change. Do not pass demo props into live routes.

| Existing route | Export / props type | Required inputs |
| --- | --- | --- |
| /signup/doctor | DoctorOnboarding / DoctorOnboardingProps | hospitals, directoryState, reloadDirectory, register (A secure enrollment), onSignIn, mode |
| /app/doctor | DoctorDashboard / DoctorDashboardProps | state (DoctorDay), navigate, retry, recordOutcome, canEditClinic; cancelAppointment recommended, optional lookupEnabled (false), notificationCount |
| /app/doctor/schedule | DoctorSchedule / DoctorScheduleProps | same as dashboard; focusAppointmentId optional |
| /app/doctor/patients | MyPatients / MyPatientsProps | workplaceId/name, retry, switchAccess, authorized routes state, open(routeId) |
| /app/doctor/patients/:id | ClinicalRecords / ClinicalRecordsProps | workplaceId/name, retry/switchAccess, chart state, expectedPatientId/sessionId, endSession, review; optional authorized record detail/file and clinical actions ports |
| /app/doctor/emergency | EmergencyAccess / EmergencyAccessProps | api (EmergencyPort), contextKey, workplaceId/name, eligible, privateCategories, mode, recoverSession, optional existing/QR/record readers |
| /app/doctor/profile and /app/doctor/clinic | DoctorProfessionalProfile / DoctorProfessionalProfileProps | api (D approved reads and mutation port), contextKey, mode, view, optional status callback and approved clinic appointment times |
| /app/patient/appointments | PatientAppointments / PatientAppointmentsProps | api (BookingBackend), authenticated patientId, contextKey, mode, initialView='appointments' |
| /app/book/* | PatientAppointments / PatientAppointmentsProps | same, initialView='book' |

Zainab: link patient appointments to /app/patient/appointments and booking
CTA to /app/book (existing approved /app/book/* prefix). Do not duplicate
booking state. Pass the authenticated PatientProfile.id from B, not userId.
Ayesha: no doctor registration menu in protected dashboard, no assistant
menu, no availability tab for hospital doctors, private clinic only
if the current doctor's clinic exists. Use createSharedDoctorProfilePort
to dispatch existing D affiliation/application RPCs via D's adapter. Keep
lookup, body map, summary PDF, corrections, handover, reschedule and
optional safety extensions gated until agreed P0 passes. Do not supply
optional summary/body-map props while gated. No additional websites.

## Verification

See docs/PROGRESS_C.md for measured results. Keep P1 and P2 disabled.

## Phase 3.4A | Pre-integration handoff

The local Portal uses A's SessionProvider and D's existing route map.
The doctor chooses a verified mock practice through switchRoleContext.
After switching, the provider verifies the returned login, workplace and
role and clears queries. Demo profile requests go through D. Local receipts
are display-only and cannot grant access. The directory is fixture-based
and cannot reflect concurrent D approvals without a shared read service.

The patient booking route uses B's authenticated profile id. The A+D+C
preview can fall back to A's authenticated fictional patient fixture only
on a pending mock adapter. D can call hospitalSchedule() in src/data/c-portal.ts
for masked listings and scoped slot operations. D retains its admin screen.

The clinical :id is an appointment identifier. The route checks the current
workplace listing and time window. Only an explicit request can obtain an
A-issued grant. Live records, consultations, diagnoses, medications and
reviews use the scoped ports. A URL alone never supplies a grant. Leaving
the chart attempts to end the grant. Server expiration remains authoritative.
Do not enable a mock chart, live registration, prescription demo, emergency
content or file downloads by substituting sample data for missing services.

- A and D need verified live doctor profile, approved workplace and hospital
  directory reads. Live booking needs an active role and the approved SQL.
- A must provide trusted evidence staging and ownership confirmation before
  live onboarding. The demo receipt creates no account or verification grant.
- A and B must confirm identity matching, emergency state and authorized
  detail/file transport, session recovery and fictional formulary eligibility.
  The prescription demo remains off until the allowlist is approved.
- B should confirm navigation to /app/patient/appointments and /app/book.
  Preserve B registration, patient and lab screens in mountAccess.tsx and
  both teams' assertions in auth.spec.ts and d-admin.spec.ts in Phase 3.4B.

Keep SQL in draft form until review and migration history confirmation.
The local rehearsal applied these sources in the following reserved order.

| Source under src/areas | Reserved migration |
| --- | --- |
| doctor/backend/c_doctor_registration.sql | 20261219123000_c_doctor_registration.sql |
| booking/backend/c_appointments.sql | 20261219124000_c_appointments.sql |
| doctor/backend/c_clinical.sql | 20261219125000_c_clinical.sql |
| doctor/backend/c_patient_read.sql | 20261219130000_c_patient_read.sql |

Hold 131000 and 132000. Neither draft is in the P0 rehearsal or enabled in the Portal.

## Phase 3.4B | Integrated A+D+B baseline

This supersedes the temporary patient identity fallback in 3.4A. B's
authenticated profile is mandatory for all booking views. Both registration
screens use the common Portal frame. The appointment route is reachable
from B's dashboard and returns to that dashboard after a booking. Chrome
verified the booking and cancellation rules and wrong-role denial.

The four draft filenames above passed a disposable ordered migration
rehearsal. Reconfirm history and get review before promoting them into
supabase/migrations. Do not run both draft and promoted copies.
The live-service limitations noted above remain open.

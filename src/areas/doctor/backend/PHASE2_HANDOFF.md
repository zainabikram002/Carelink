# Module C / Phase 2 handoff — Fatima

## A1 decision and release boundary

AGREED — Fatima. Official foundation: 1e1314d0d537f126305fc4802bdd247843ae03fb.
The supplied post-merge archive identifies HEAD as
8ffdef45746b935d580f2b189a77ed719cd96906. This patch is based on that archive.
It changes C-owned source and tests only, plus this C progress/handoff. It is
not a merge to integration/team, is not a migration deployment, and does
not create tables in the shared project. Keep VITE_DATA_MODE=mock.
The archive does not include teammates' latest B/D branches or Git history,
so ancestry/remote SHA must be rechecked on Fatima's actual local branch.

Status: BLOCKED for full Phase 2 integrated review, not for the C-only fixes.
Do not push, merge, deploy or start Phase 3. Commit the reviewed patch locally.

## Migration reservation / ordering (Zayan)

A keeps all existing versions. B's first migration moves to 20261219090500;
the other seven B versions remain. D moves its unapplied migration to
20261219120500. Reserve the following exact versions; do not promote C draft
files to supabase/migrations until A confirms dependencies and contracts.
Never copy the temporary test fixture into a migration.

| Reserved version | Source draft | Gate |
| --- | --- | --- |
| 20261219123000_c_doctor_registration.sql | doctor/backend/c_doctor_registration.sql | A/D trusted signup bridge and agreed receipt/profile |
| 20261219124000_c_appointments.sql | booking/backend/c_appointments.sql | A booking context/event present; D approved provider-directory bridge |
| 20261219125000_c_clinical.sql | doctor/backend/c_clinical.sql | A clinical context/event present; B clinical write/visibility/stop/review and fictional-allergy bridges |
| 20261219130000_c_patient_read.sql | doctor/backend/c_patient_read.sql | A chart permissions and event support; B scoped complete details; keep summary export P1 gated |
| 20261219131000_c_reschedule.sql | booking/backend/c_reschedule.sql | P1 hold, depends on appointments and A events |
| 20261219132000_c_demo_safety_p1.sql | doctor/backend/c_demo_safety_p1.sql | P1 hold, depends on clinical; fictional only |

Confirmed by inspecting baseline A, NOT by running a live migration:
- A's 20261219050000 provides c_booking_context() and
  c_booking_event(text,jsonb), uses canonical appointments/appointment_slots,
  opens appointment access using the booking UUID, applies +/-24h and closes
  linked sessions on cancellation/completion/no-show. A's existing event
  projects patient + doctor generic notification on every booking status;
  agree recipient rules (own actions, hospital activity) before final tests.
- A's 20261219090000 provides c_clinical_context(uuid,text) and
  c_clinical_event(text,jsonb). **Incompatibility:** the current A context
  accepts only medications_read/clinical_write, whereas C chart draft
  requires chart_read/report_read/medical_summary_preview/medical_summary_export.
  A's event function also rejects patient.chart_read, patient.record_read,
  patient.summary_preview and patient.summary_export_authorized. These
  must be agreed and resolved using a new, unapplied owner migration; do
  not rewrite applied A SQL. P1 summary RPC grants must remain gated.
- Missing c_prepare_doctor_registration(jsonb) (trusted service enrollment),
  c_bookable_providers() (D profile/approved workplace directory),
  c_demo_allergy_tags(uuid), c_clinical_write_record(uuid,text,jsonb,jsonb),
  c_clinical_visible_record(uuid), c_clinical_stop_record(uuid,text),
  c_clinical_report_target(uuid), c_clinical_mark_reviewed(uuid,uuid),
  c_doctor_shared_details(uuid,uuid,uuid). Confirm all against actual B/D
  revisions with permission, locking, identity, provenance and audit tests.
- c_booking_event currently derives actor from server context; do not
  trust a caller actor. Existing D activity and A notification ownership
  stays unchanged. Separate hospital admin cancellation activity remains
  an integration check, not a new C admin API.

## Shared data composition (Zayan)

C owns src/data/supabase/c.ts and src/data/mock/c.ts. The Supabase adapter
uses the signed-in client and existing RPC names, maps returned C DTOs to
the shared contract, fails on unexpected receipts, and preserves known
errors including SLOT_TAKEN and SAFETY_OVERRIDE_REQUIRED. It does not
simulate success or silently fall back to mock. It has not been called
against shared Supabase. Registration/lookup/handovers/reschedule/episodes/
corrections remain gated or require owner decisions.

For mock workspace composition:
  const modules = createMockCWorkspace(auth)
  // supply ...modules.api to the existing A composition; inject
  // modules.booking into patient/doctor/hospital booking UI from one
  // workspace instance, NOT a new mock instance per screen.
A's factory currently invokes mockC() without auth. Replace that only in
A's reviewed composition; C did not edit it. Without injected auth, C
protected requests fail UNAUTHENTICATED. Signed-in mock booking uses the
shared fictional fixture IDs and the same in-memory store across switches
inside one workspace. Mock clinical methods reject pending until connected
to B's shared mock record state; no second clinical data store. Connecting
A's access and notification event projection to C, and sharing booking
state across the two separate sites, still require A/D ownership. In-
memory same-workspace tests do NOT demonstrate cross-site persistence.

For live booking UI, C exports createBookingBackend(rpc) from
src/areas/booking. Use the same authenticated client from A. Rich slot/list
RPCs are defined in the C draft, not yet deployed. A patient ID must come
from B's authenticated profile, not an editable input.

Registration discrepancy to resolve BEFORE enabling:
Shared DoctorRegistration requires registrationNumber, licencePath,
degreePath and password, whereas agreed C signup collects a profile photo,
qualification, specialty, experience and optional affiliation, not PMDC
or additional document uploads. A must approve secure signup input and
receipt mapping, including trusted file ingestion and pending decisions.
Do not fill bogus document fields; don't send passwords or file bytes to
register_doctor RPC. C register_doctor is service-role-only; the portal
must call A's secure enrollment service. No browser service-role key.
A/D supply the hospital directory, current profile and approval decisions.

Clinical bridge: createScopedClinicalPort(api, route, ctx, doctorUserId, rpc)
dispatches consultation/diagnosis to B's createMedicalRecord with the
shared Workplace shape, and the existing clinical RPCs for safety/save/
list/stop/review. It checks the current doctor, workplace, route type,
patient and expiry before/after requests. Server authorization remains
mandatory. C's existing createPatientReadPort requires the pending
chart-read bridge above; no fake records. A must provide route discovery,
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

## Tests and outstanding checks

Strict patch reviewed/applied only C files. Strict shared tsconfig unchanged.
The checked archive lacks Git history, so historical commit-pinned team
release checks should be run by A with the actual full merged repository.
See docs/PROGRESS_C.md for measured test results and known failing shared
assertion. No shared test modified. Do not advertise end-to-end live readiness.

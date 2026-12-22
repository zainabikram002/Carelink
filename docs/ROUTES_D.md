# Phase 3.6D · Administration handoff

Baseline bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6 includes B and C. The Phase 3.2 table below is historical. The 13 Portal mappings in src/areas/shared/PortalRoutes.tsx and A's role and site guards stay authoritative.

| Administration path | Scope and behavior |
| --- | --- |
| /hospital and /hospital/schedules | Active hospital_admin, current hospital only. Both dashboard implementations mount Schedule with approved, licensed doctors. The overview shows Karachi-day appointments excluding cancellations, plus future unoccupied slots. |
| /hospital/affiliations | Invitations and decisions for this hospital. An approval never grants a licence. |
| /admin and /admin/verification | main_admin only. The live queue accepts kind=doctor, hospital, laboratory or clinic. The live plural hospitals path redirects to /admin/hospital. |
| /admin/hospital and /admin/laboratory | Live directories and staff assignment for approved active organizations. Verification links select the corresponding queue. Organization status changes still need an authorized API. |
| /admin/people and /admin/flags | Live account actions with reasons, A's password confirmation for suspension, investigation notes. |
| /admin/audit | Platform emergency metadata, review and audit integrity. No access to clinical charts. |

Mock organization and people placeholders do not provide live administration. Do not substitute simulated writes. Policies, evidence preview and organization suspension require A coordination. Keep P1/P2 and AI off.

## Schedule contract and refresh

Use hospitalSchedule() from src/data/c-portal.ts for both modes. C binds the current user and hospital, checks scope around calls and strips clinical fields. D joins by slotId and sends ISO times from Karachi inputs. An occupied slot requires confirmed cancellation with a reason before deletion. C owns overlap checks, write serialization, patient and doctor notifications and session closure.

The active schedule and overview refetch while visible every 15 seconds, on focus/reconnect and after writes. Booking changes trigger a generic local toast. The live provider queue refreshes every 30 seconds. Confirm the read and audit budget with A/C before rollout. These are screen updates, not durable delivery. Request a hospital-scoped event from A/C for booking, cancellation and outcome changes. Recheck recipient status and workplace server-side. Send no patient, reason or clinical payload. Invalidate the scoped lists only. Never use the chart or platform emergency feed for scheduling.

# Phase 3.2 routing and registration handoff

A+D now includes the approved integration/team baseline 4a858620ea3cb716d5fff9fad1a8208b044dc6bc. Landing and both administration dashboards are mounted. The table lists the named target exports for the remaining screens. B and C files are absent from this PR.

| Site and path | Component and import path | Access and required props |
| --- | --- | --- |
| Portal / | Landing from src/areas/public/Landing.tsx | Public, no props, links to /signin |
| Portal /signup/patient | PatientRegistration from src/areas/patient/PatientRegistration.tsx | Public, no props |
| Portal /signup/doctor | DoctorOnboarding from src/areas/doctor/index.ts | Public, hospitals, directoryState, reloadDirectory, register, onSignIn, mode |
| Portal /app/patient/* | PatientWorkspace from src/areas/patient/PatientWorkspace.tsx | patient, no props |
| Portal /app/patient/appointments | PatientAppointments from src/areas/booking/index.ts | patient, api, patientId, contextKey, mode, initialView="appointments" |
| Portal /app/book/* | PatientAppointments from src/areas/booking/index.ts | patient, same props with initialView="book" |
| Portal /app/doctor and /app/doctor/schedule | DoctorDashboard and DoctorSchedule from src/areas/doctor/index.ts | doctor, state, navigate, retry, recordOutcome, canEditClinic |
| Portal /app/doctor/patients | MyPatients from src/areas/doctor/index.ts | doctor, workplaceId, workplace, retry, switchAccess, routes, open |
| Portal /app/doctor/patients/:id | ClinicalRecords from src/areas/doctor/index.ts | doctor, workplaceId, workplace, retry, switchAccess, chart, expectedPatientId, expectedSessionId, endSession, review |
| Portal /app/doctor/emergency | EmergencyAccess from src/areas/doctor/index.ts | doctor, api, contextKey, workplaceId, workplace, eligible, privateCategories, mode, recoverSession |
| Portal /app/doctor/profile and /app/doctor/clinic | DoctorProfessionalProfile from src/areas/doctor/index.ts | doctor, api, contextKey, mode, view set to profile or clinic |
| Portal /lab/* | LaboratoryPortal from src/areas/lab/LaboratoryPortal.tsx | lab_staff, no props |
| Administration /hospital/* | Dashboard from src/areas/shared/Dashboard.tsx | hospital_admin, active hospital context, no props |
| Administration /admin/* | Dashboard from src/areas/shared/Dashboard.tsx | main_admin, no props |

## Wiring for A, B and C

src/auth/mountAccess.tsx calls portalRoutes(portalScreens) only on Portal. The two registration routes show A's SignIn registration pending message. The other eleven render SignedIn behind RequireRole, preserving session switching and logout. No patient, clinical or booking data is loaded by placeholders. The appointments route outranks the patient wildcard. Unknown doctor paths use the unavailable screen.

When the owning PRs land, replace the corresponding PortalScreens entries with typed elements. Keep data reads inside guarded wrappers. Move full workspace layouts outside the auth-page container at that point, keeping the same route factory, sign-in, fallback and site separation. Avoid nesting another router.

For registration C exports createDoctorRegistration(service) with EnrollmentService. The trusted staging service must validate evidence. For patient charts, use createScopedPatientReads with server-authorized session and workplace. The URL alone never authorizes a chart. EmergencyAccess requires createSharedEmergencyPort and eligibility from A. Use createSharedDoctorProfilePort(api.affiliations, reads) for profile and clinic. Clear patient state on every context change. A owns workplace selection and session recovery.


- Keep A's BrowserRouter, SessionProvider, sign-out and RequireRole in src/auth/mountAccess.tsx. Portal / renders Landing and links to /signin. Administration / and /signin show staff sign-in only. Match role and site before rendering. Keep the unavailable fallback. Avoid duplicate wildcard registrations.
- B needs React Router links, its patient.css imports, shared services and QueryClientProvider. Do not mount the preview MemoryRouter. PatientWorkspace links to /app/patient/appointments. Register the exact sibling route so it outranks the wildcard. Preserve B's other nested links. Zainab's createModuleBMock is present.
- C needs a wrapper. Use DoctorOnboardingProps with a verified directory, registration adapter and onSignIn returning to /signin. For booking pass a stable C BookingBackend with listSlots and listAppointments. The narrower shared api.booking lacks those reads. Derive patientId from authenticated patient context. Change contextKey on login or context switch and remount on view change. Use mock or supabase mode consistently.
- Map doctor navigation to schedule, patients, authorized availability, notifications and A's context switch. Keep lookup gated. Supply DoctorDashboardProps or DoctorScheduleProps with loading, denied, error or ready day state. Refetch after recording an outcome. Other screens require C's scoped ports and wrappers before enabling them. Do not pass clinical ports into admin routes.
- Hospital schedules use the active session hospital and approved, verified queue rows. D calls api.booking.manageHospitalSlots('create', {doctorId, locationId, startsAt, endsAt}). C must supply the adapter and server authorization. The local placeholder disables creation. Request scoped slot IDs and times, booking IDs/status and masked names only for editing, deletion and cancellation. Never use a patient or clinical feed as a substitute.
- A's composer passes auth and site to D, binds B to the active session and creates a single C store when available. Keep both A and D exports in src/data/index.ts and the admin-only D adapter in src/data/supabase/index.ts.

## Phase 3.2 scheduling handoff

C e175b62 now exports createHospitalSchedule from src/areas/booking/index.ts. Use mockBooking in development or createBookingBackend(bookingRpc) for Supabase. Pass api.auth, that backend, the current admin user ID and active hospital ID to createHospitalSchedule. Recreate on account or workplace change. Use listSlots, listAppointments, manageSlot and cancel. Never render raw booking rows. The scoped adapter returns masked metadata.

A separate A+D+C snapshot passed strict typing and 15 scheduling and adapter checks. This PR still uses local fictional schedules for demos. The live creator stays unavailable with pendingC. Connect the scoped schedule after C merges. No live bookings were changed.

## Historical Phase 2.6 rehearsal (before C's scoped adapter)

An isolated copy combined D with B and C source exports and A's latest composer. Strict TypeScript passed. At 390px Chromium rendered 18 expected pages or restricted states and three cross-role denials with no horizontal overflow. B screens used their mock services. PatientAppointments used C's mock BookingBackend with A auth. Doctor day, directory and profile used synthetic props. Registration submission was disabled. The chart used a denied state and emergency access used an ineligible workplace. These checks do not establish clinical access or live data integration.

D's SlotCreator passed a separate test using A's composer with C's mock adapter. Creation, editing and deleting a known slot succeeded. Another hospital and signed-out writes were rejected. C exposes manageHospitalSlots and cancelAppointment(id, reason). There is no separate edit RPC needed. Its internal BookingBackend has listSlots and listAppointments, but the shared ModuleC booking surface lacks admin-safe reads. C should expose scoped open and booked slot IDs, times, status, booking IDs and masked labels without clinical fields. Confirm full edit payloads and cancellation permission for the active hospital. Do not enable those controls by guessing IDs.

## Registration handoff for Zayan

Signature: `carelink_private.d_enroll_affiliation(doctor_id uuid, hospital_id uuid, department text) returns uuid`.

A's corrective migration 20261219121500 now invokes D's private helper after D 20261219120500 and A 20261219121000. The current migrations passed the disposable enrollment test unchanged.

Use the same migration owner for A's trusted SECURITY DEFINER transaction and D's SECURITY INVOKER helper. No extra grants are needed under that owner. The effective caller needs USAGE on carelink_private and EXECUTE on the function, underlying table and row-lock privileges, applicable RLS authorization and execution rights on public.log_audit and public.notify. Do not grant direct execution to PUBLIC, anon, authenticated or service_role.

After server validation pass the newly inserted doctors.id, active approved hospitals.id and trimmed department (1–120 characters). The active profile must exist. Success returns the pending affiliation UUID, records affiliation.submit and notifies active hospital_admin assignments at that hospital. No licence, clinical session or access is granted. Invalid inputs raise VALIDATION_FAILED. An existing active request raises DUPLICATE_ACTIVE_REQUEST. Propagate errors so registration rolls back.

## Phase 3.6R-D · Entry points and ownership handoff

The app entry points now import only their own routes and pass them to D's SiteShell. The frame owns layout, the site mismatch check and shared sign-in and unavailable routes. The Portal keeps its 13 mappings, landing and development-only gallery. Admin maps only siteRoles.admin through RequireRole. Both use the original SessionProvider, SignIn and guards. The historical combined src/auth/mountAccess.tsx remains in A's tree but neither website calls it. Coordinate its retirement with A to avoid a second active router.

### Integration questions for Zayan and Fatima

- A owns SignIn, shared translations and Supabase composition. Split the sign-in illustration copy by site at compile time so the Portal never imports the Admin illustration text. Select Portal-only chart transports at build time in the live factory. Retain the runtime site gates, session clearing, server checks, D's site-scoped feed and C's Admin scheduling transport. Keep scripts/check-carelink-sites.mjs unchanged. Recheck both generated dependency graphs and the two release guards.
- A and C should confirm an audited Main Admin preview scoped to a verification request and a specific professional document, with expiry, revocation, permitted content types and explicit denial for other roles. No raw object paths, generic file viewer or clinical file access. The current application exposes no evidence link.
- A should confirm policy read, allowed keys and bounds, purpose-bound password confirmation and audited update support. The live /admin/policies page explains the gate without accepting any input. Organization status changes require a distinct approved operation. Individual suspension uses the existing target-bound confirmation only.
- C owns scheduling. D uses doctorId from approved affiliations, never the review row ID or login user ID. Hospital context is supplied by the active session. C's cancel uses the appointment ID and trimmed reason. A doctor outcome should clear the cancel action and update hospital metadata after refresh. Validate these assumptions with Fatima against a combined test backend. D polls and shows an in-page notice. A/C should define durable recipient filtering at the active hospital for booking, cancellation and outcome changes, including deduplication and revocation. No clinical details in notifications.

## Phase 3.7D scheduling handoff

- D exports named Schedule from src/areas/hospital/Schedule.tsx. Both hospital shells pass doctors: { id: string, name: string }[] and optional summary: boolean (true for /hospital, false for /hospital/schedules). LiveAdmin.eligible requires approved affiliation and licence. Supply row.doctorId matching C's doctor identifier, never the affiliation ID. A supplies the active hospital context.
- Import named hospitalSchedule from src/data/c-portal.ts and await hospitalSchedule() without arguments. C's createHospitalSchedule in src/areas/booking/backend/hospital.ts checks role, expiry, user and hospital before and after calls. Preserve the shared mockBooking store and live bookingRpc from src/data/index.ts.
- listSlots(doctorId) calls list_appointment_slots({doctor_id,location_id}). listAppointments() calls list_appointments({}) and projects id, slotId, doctorId, status, startsAt, endsAt and a Masked label. Require hospital scope on the server. No patient identity, purpose or clinical content in D.
- manageSlot(op, input) calls manage_hospital_slots({op,payload:input}) for create, edit or delete. Slot contains id, doctorId, locationId, startsAt and endsAt. Use UUIDs and ISO UTC timestamps, display in Karachi. Return the matching slot. C enforces collisions and booked-slot restrictions.
- cancel(id, reason) calls cancel_appointment({id,reason}) with 1–1000 trimmed characters. C verifies the same hospital and cancelled result. Invalidate scoped queries after mutations and refresh on focus, reconnect and every 15 seconds while visible. A/C must deliver persistent hospital-scoped booking events independently of this refresh.

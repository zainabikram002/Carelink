# Phase 2.6 routing and registration handoff

Rehearsal snapshots were A 417651d, B dfcb539 and C b17ef5a. File paths below start at repository root. Use named imports. These are proposed mounts after the initial feature PRs. The current D branch retains A's placeholders for B and C.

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

Use the exported PortalScreens type and portalRoutes(screens) from src/areas/shared/PortalRoutes.tsx. Supply the 13 screen elements from the owning modules. Render {site === 'portal' && portalRoutes(screens)} directly under Routes, outside the sign-in layout. Replace only the two signup placeholders, booking placeholder and portal role wildcard loop in the combined checkout. Keep landing, admin, sign-in and fallback routes. RequireRole wraps protected elements before they mount. Pass wrappers as elements so that no data reads occur before authorization.

For registration C exports createDoctorRegistration(service) with EnrollmentService. The trusted staging service must validate evidence. For patient charts, use createScopedPatientReads with server-authorized session and workplace. The URL alone never authorizes a chart. EmergencyAccess requires createSharedEmergencyPort and eligibility from A. Use createSharedDoctorProfilePort(api.affiliations, reads) for profile and clinic. Clear patient state on every context change. A owns workplace selection and session recovery.


- Keep A's BrowserRouter, SessionProvider, sign-out and RequireRole in src/auth/mountAccess.tsx. Portal / renders Landing and links to /signin. Administration / and /signin show staff sign-in only. Match role and site before rendering. Keep the unavailable fallback. Replace the appropriate SignedIn placeholders once imports exist. Avoid duplicate wildcard registrations.
- B needs React Router links, its patient.css imports, shared services and QueryClientProvider. Do not mount the preview MemoryRouter. PatientWorkspace links to /app/patient/appointments. Register the exact sibling route so it outranks the wildcard. Preserve B's other nested links. Zainab's createModuleBMock is present.
- C needs a wrapper. Use DoctorOnboardingProps with a verified directory, registration adapter and onSignIn returning to /signin. For booking pass a stable C BookingBackend with listSlots and listAppointments. The narrower shared api.booking lacks those reads. Derive patientId from authenticated patient context. Change contextKey on login or context switch and remount on view change. Use mock or supabase mode consistently.
- Map doctor navigation to schedule, patients, authorized availability, notifications and A's context switch. Keep lookup gated. Supply DoctorDashboardProps or DoctorScheduleProps with loading, denied, error or ready day state. Refetch after recording an outcome. Other screens require C's scoped ports and wrappers before enabling them. Do not pass clinical ports into admin routes.
- Hospital schedules use the active session hospital and approved, verified queue rows. D calls api.booking.manageHospitalSlots('create', {doctorId, locationId, startsAt, endsAt}). C must supply the adapter and server authorization. The local placeholder disables creation. Request scoped slot IDs and times, booking IDs/status and masked names only for editing, deletion and cancellation. Never use a patient or clinical feed as a substitute.
- Zayan owns final composition. Retain mockD(auth, site) in src/data/mock/index.ts. No shared composer or contract was edited here.

## Phase 2.6 rehearsal

An isolated copy combined D with B and C source exports and A's latest composer. Strict TypeScript passed. At 390px Chromium rendered 18 expected pages or restricted states and three cross-role denials with no horizontal overflow. B screens used their mock services. PatientAppointments used C's mock BookingBackend with A auth. Doctor day, directory and profile used synthetic props. Registration submission was disabled. The chart used a denied state and emergency access used an ineligible workplace. These checks do not establish clinical access or live data integration.

D's SlotCreator passed a separate test using A's composer with C's mock adapter. Creation, editing and deleting a known slot succeeded. Another hospital and signed-out writes were rejected. C exposes manageHospitalSlots and cancelAppointment(id, reason). There is no separate edit RPC needed. Its internal BookingBackend has listSlots and listAppointments, but the shared ModuleC booking surface lacks admin-safe reads. C should expose scoped open and booked slot IDs, times, status, booking IDs and masked labels without clinical fields. Confirm full edit payloads and cancellation permission for the active hospital. Do not enable those controls by guessing IDs.

## Registration handoff for Zayan

Signature: `carelink_private.d_enroll_affiliation(doctor_id uuid, hospital_id uuid, department text) returns uuid`.

A's corrective migration 20261219121500 now invokes D's private helper after D 20261219120500 and A 20261219121000. The current migrations passed the disposable enrollment test unchanged.

Use the same migration owner for A's trusted SECURITY DEFINER transaction and D's SECURITY INVOKER helper. No extra grants are needed under that owner. The effective caller needs USAGE on carelink_private and EXECUTE on the function, underlying table and row-lock privileges, applicable RLS authorization and execution rights on public.log_audit and public.notify. Do not grant direct execution to PUBLIC, anon, authenticated or service_role.

After server validation pass the newly inserted doctors.id, active approved hospitals.id and trimmed department (1–120 characters). The active profile must exist. Success returns the pending affiliation UUID, records affiliation.submit and notifies active hospital_admin assignments at that hospital. No licence, clinical session or access is granted. Invalid inputs raise VALIDATION_FAILED. An existing active request raises DUPLICATE_ACTIVE_REQUEST. Propagate errors so registration rolls back.

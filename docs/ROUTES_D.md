# Phase 2.5 routing and registration handoff

Rehearsal snapshots were A d9e54f7, B dfcb539 and C eb65b10. File paths below start at repository root. Use named imports. These are proposed mounts after the initial feature PRs. The current D branch retains A's placeholders for B and C.

| Site and path | Component and import path | Access and required props |
| --- | --- | --- |
| Portal /signup/patient | PatientRegistration from src/areas/patient/PatientRegistration.tsx | Public, no props |
| Portal /signup/doctor | DoctorOnboarding from src/areas/doctor/index.ts | Public, hospitals, directoryState, reloadDirectory, register, onSignIn, mode |
| Portal /app/patient/* | PatientWorkspace from src/areas/patient/PatientWorkspace.tsx | patient, no props |
| Portal /app/patient/appointments | PatientAppointments from src/areas/booking/index.ts | patient, api, patientId, contextKey, mode, initialView="appointments" |
| Portal /app/book/* | PatientAppointments from src/areas/booking/index.ts | patient, same props with initialView="book" |
| Portal /app/doctor/* | DoctorDashboard from src/areas/doctor/index.ts as index, DoctorSchedule for schedule | doctor, state, navigate, retry, recordOutcome, canEditClinic |
| Portal /lab/* | LaboratoryPortal from src/areas/lab/LaboratoryPortal.tsx | lab_staff, no props |
| Administration /hospital/* | Dashboard from src/areas/shared/Dashboard.tsx | hospital_admin, active hospital context, no props |
| Administration /admin/* | Dashboard from src/areas/shared/Dashboard.tsx | main_admin, no props |

## Wiring for A, B and C

- Keep A's BrowserRouter, SessionProvider, sign-out and RequireRole in src/auth/mountAccess.tsx. Portal / renders Landing and links to /signin. Administration / and /signin show staff sign-in only. Match role and site before rendering. Keep the unavailable fallback. Replace the appropriate SignedIn placeholders once imports exist. Avoid duplicate wildcard registrations.
- B needs React Router links, its patient.css imports, shared services and QueryClientProvider. Do not mount the preview MemoryRouter. PatientWorkspace links to /app/patient/appointments. Register the exact sibling route so it outranks the wildcard. Preserve B's other nested links. Zainab's createModuleBMock is present.
- C needs a wrapper. Use DoctorOnboardingProps with a verified directory, registration adapter and onSignIn returning to /signin. For booking pass a stable C BookingBackend with listSlots and listAppointments. The narrower shared api.booking lacks those reads. Derive patientId from authenticated patient context. Change contextKey on login or context switch and remount on view change. Use mock or supabase mode consistently.
- Map doctor navigation to schedule, patients, authorized availability, notifications and A's context switch. Keep lookup gated. Supply DoctorDashboardProps or DoctorScheduleProps with loading, denied, error or ready day state. Refetch after recording an outcome. Other screens require C's scoped ports and wrappers before enabling them. Do not pass clinical ports into admin routes.
- Hospital schedules use the active session hospital and approved, verified queue rows. D calls api.booking.manageHospitalSlots('create', {doctorId, locationId, startsAt, endsAt}). C must supply the adapter and server authorization. The local placeholder disables creation. Request scoped slot IDs and times, booking IDs/status and masked names only for editing, deletion and cancellation. Never use a patient or clinical feed as a substitute.
- Zayan owns final composition. Retain mockD(auth, site) in src/data/mock/index.ts. No shared composer or contract was edited here.

An isolated TypeScript export inspection and React Router matchRoutes check passed for all nine rows, including the appointments override. This checks symbol names and route selection only. Test the combined authenticated screens after integration.

## Registration handoff for Zayan

Signature: `carelink_private.d_enroll_affiliation(doctor_id uuid, hospital_id uuid, department text) returns uuid`.

D migration 20261219120500 precedes A 20261219121000. In public.c_prepare_doctor_registration change **both** the to_regprocedure lookup at line 71 and the dynamic SELECT at line 82 to carelink_private.d_enroll_affiliation. Keep the pending-row check. Do not create a public wrapper.

Use the same migration owner for A's trusted SECURITY DEFINER transaction and D's SECURITY INVOKER helper. No extra grants are needed under that owner. The effective caller needs USAGE on carelink_private and EXECUTE on the function, underlying table and row-lock privileges, applicable RLS authorization and execution rights on public.log_audit and public.notify. Do not grant direct execution to PUBLIC, anon, authenticated or service_role.

After server validation pass the newly inserted doctors.id, active approved hospitals.id and trimmed department (1–120 characters). The active profile must exist. Success returns the pending affiliation UUID, records affiliation.submit and notifies active hospital_admin assignments at that hospital. No licence, clinical session or access is granted. Invalid inputs raise VALIDATION_FAILED. An existing active request raises DUPLICATE_ACTIVE_REQUEST. Propagate errors so registration rolls back.

Disposable PostgreSQL rehearsal reproduced AFFILIATION_UNAVAILABLE with unmodified A. With only those two schema references changed in an isolated copy, registration returned pending and the matching affiliation existed. A's actual branch still needs that correction.

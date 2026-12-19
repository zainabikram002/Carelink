# Phase 2 handoff from Ayesha

The approved baseline already reserves these routes. Keep A's router, sign-in, site checks, session clearing and role guards. B and C screens remain placeholders in this checkout.

| Site | Path | Owner and screen |
| --- | --- | --- |
| Portal | / | D landing page links to /signin |
| Portal | /signin | A patient, doctor or laboratory sign-in |
| Portal | /signup/patient | B patient registration |
| Portal | /app/patient/* | B patient workspace |
| Portal | /lab/* | B laboratory workspace for lab_staff |
| Portal | /signup/doctor | C doctor registration |
| Portal | /app/doctor/* | C doctor workspace |
| Portal | /app/book/* | C booking for signed-in patients |
| Administration | / and /signin | A admin sign-in only |
| Administration | /hospital/* | D hospital overview and affiliations for the active hospital |
| Administration | /admin/* | D platform overview, verification, directories, flags and audit with emergency review |

## Zainab and Fatima

Please send the file path and export name of each route component when available on integration/team. Supply React components that can mount inside the existing router, with relative child routes. Use the current session and typed API, shared UI and loading, empty, denied and failure states. Keep registration public. Coordinate mounting with A. No new router, separate login or new shared contract is required.

Fatima, use api.affiliations for doctor applications, responses, withdrawals and invitation acceptance. Please confirm api.booking.manageHospitalSlots availability before the live hospital slot controls are enabled. This checkout still has C placeholders. Mock state is in memory and does not synchronize separate tabs or sites.

## Zayan

Preserve mockD(auth, site) in the shared mock composer. D's private helper carelink_private.d_enroll_affiliation(doctor_id uuid, hospital_id uuid, department text) returns the pending request UUID. Pass doctors.id and an approved active hospitals.id after creating the active profile and doctor. Validate the caller and derive the doctor in the trusted owner transaction. The helper is invoker-only, with no browser or service_role execute grant. It trims the department (1–120 characters), audits and notifies hospital admins. Confirm the caller and migration ordering before integration. No public RPC was added.

D uses A's reviewVerification, reviewEmergencyEvent and verifyAuditChain. Verify them together with real sessions in the later approved rehearsal. Keep the shared database unchanged for now.

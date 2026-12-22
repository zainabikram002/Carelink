# Doctor onboarding integration — C draft
F5, F6: UI and C-owned profile, using A's account/verification flow and D's
affiliation/clinic engine. Fatima requested the revised signup: no PMDC field
and no licence/degree document uploads. Only a profile photo is required;
private clinic registration is optional. This is a change from PRD v6 F5 and
must be reconciled with the team's shared contract before integration.
Do not create a new Auth system or approval engine.

## Frontend
- Render DoctorOnboarding in A's public signup shell. Pass a public safe
  hospital directory (active participating hospital UUIDs and names), not
  arbitrary user-entered organization IDs; register callback from A's trusted
  signup workflow; route back to sign-in after successful registration.
- Local screen validation is convenience only. Uses a 10 MB upload cap for the
  only file, a JPG/PNG profile photo. Server must inspect magic bytes,
  verify file size, scan/quarantine, enforce ownership and avoid public storage. Use fictional samples only during mock testing.
- DoctorProfessionalProfile at /app/doctor/profile, with view="clinic" at
  /app/doctor/clinic, in the existing doctor shell, including pending doctors
  with no clinical privileges. API context changes must remount the component.
- Connect getProfile to a server-scoped self-profile DTO and listHospitals to
  the shared safe directory. No direct table reads. Include A's verification
  status and D's request status/invitation metadata. Approved workplace
  switching and clinical privileges are A-owned. Reuse A's security controls.
- Adapt the five D RPC payload fields to the approved shared schemas. Adapter
  currently passes department, message, clinic name/address/phone and request
  identifiers as provisional fields. Do not implement D's state machine.
  No optimistic approval: refetch after successful or uncertain mutation.

## Registration backend
The public-facing registration flow is a trusted A-provided service, not a
direct unauthenticated SECURITY DEFINER database write. PRD calls
register_doctor(payload) public from the user's perspective; the draft holds
its RPC execution to service_role only as an explicit security decision,
pending A/team agreement. Never put a service-role key in browser code.
This design avoids accepting arbitrary doctor/user IDs or letting clients
write doctor privileges.

1. A validates public signup, handles email/account verification, rate limits,
   abuse controls, and secure Auth creation using the approved shared service.
   Password goes to Auth, never into a profile/RPC/database payload or logs.
2. A handles the private profile-photo upload and validation: size/magic bytes,
   upload ownership, file IDs, approved file path rules, quarantine checks,
   signed URL access only. Do not accept client storage paths or public URLs.
3. Trusted service builds allowlisted payload (professional fields, selected
   hospital/department or independent, verificationConsent=true, server-issued
   enrollment reference and validated profile-photo reference) and calls
   register_doctor(payload). No raw File objects, arbitrary approval/status
   fields, or plaintext passwords. Reconcile payload with A.
4. Required internal bridge public.c_prepare_doctor_registration(jsonb) must
   use and consume the one-time validated enrollment grant, verify identity
   and the photo reference, validate professional fields and canonical
   duplicate email/identity rules, check hospital status, create A's core doctor
   and role/profile with clinical privileges OFF and create a pending manual
   professional-verification item (existing licenceStatus contract name).
   Do not require PMDC numbers or licence/degree files in this revised flow.
   Manual professional verification must still use the team-approved evidence
   and review policy; a photo or self-declared qualification alone does not
   establish professional entitlement.
   For hospital signup, invoke the approved D workflow to create one pending
   affiliation. No direct duplication of D's state-transition rules. The bridge
   must write required audit/notification in the same DB transaction; returns
   {doctorId, licenceStatus:"pending", affiliationStatus:"pending" or
   "not_requested"} only. Restrict its EXECUTE to trusted function owner.
5. The draft C SQL creates doctor_profiles and stores qualification, specialty
   and experience, atomically with the bridge's relational writes. Add FK to
   A's canonical doctors ID and reconcile any duplicate profile columns.
   Confirm role/ownership and grants before moving SQL to migrations.
6. Auth and storage operations are outside this PostgreSQL transaction.
   A must implement enrollment reconciliation on failure, retry/idempotency,
   cleanup of orphaned accounts/files, and safe status recovery. The draft
   does not complete these tasks. Do not use it as a standalone signup service.

## Verification required before shared deployment
- Test pending independent and hospital accounts, exactly one manual verification item and
  correct separate affiliation item; no clinical privilege before both
  approvals as appropriate to active workplace. Independent/no-workplace
  registration creates no clinic application and no automatic privileges.
- Test denied anon/user direct RPC and direct profile writes/reads, invalid
  enrollment grants, unverified/foreign file refs/oversized or disguised
  uploads, duplicate accounts/email, revoked hospital and rollback on bridge
  failure. Verify audit, notification and cleanup after failed signup.
- Test pending profile read, invitation acceptance, request_info response,
  withdraw and clinic application; server owns all statuses.
- Check profile display and signup on mobile, keyboard and browser. The Node
  tests validate pure form logic and adapter arguments only.

## Phase 3.6C follow-up — evidence interface preparation (2026-12-22)

`createDoctorRegistration` now supplies an explicit `DoctorEvidenceInput` to
A's evidence staging port, matching the reviewed A adapter shape. The staging
payload contains normalized registration number, professional name/phone,
qualification, specialty, numeric experience, consent, workplace/department
when applicable, and the three evidence files. It never includes email or
password. Completion receives the opaque enrollment ID and the same bounded
professional fields only; no files or credentials. An independent doctor does
not send stale hospital/department fields. A verifies confirmed Auth ownership
and phone and consumes the grant; C requires the correct pending receipt.

Live registration is still disabled in `PortalEntry`. Do not mount this service
as a public signup substitute. A must first finish the confirmed Auth flow,
private evidence checks, rate limiting, scanning/quarantine and cleanup; D must
confirm review and the approved provider directory. C's mock remains mock-only.

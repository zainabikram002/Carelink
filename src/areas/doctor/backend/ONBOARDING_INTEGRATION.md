# Doctor onboarding integration — C draft
F5, F6: UI and C-owned profile, using A's account/verification flow and D's
affiliation/clinic engine. The approved registration contract requires PMDC/
professional registration number, licence evidence, degree evidence and profile
photo. Private clinic registration is optional. Earlier photo-only proposals
are superseded by the agreed F5 evidence contract.
Do not create a new Auth system or approval engine.

## Frontend
- Render DoctorOnboarding in A's public signup shell. Pass a public safe
  hospital directory (active participating hospital UUIDs and names), not
  arbitrary user-entered organization IDs; register callback from A's trusted
  signup workflow; route back to sign-in after successful registration.
- Local screen validation is convenience only. Uses a 3.5 MB cap per file: JPG/PNG profile photo and PDF/JPG/PNG licence and degree evidence. Server must inspect magic bytes,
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
2. A handles all three private evidence uploads and validation: size/magic bytes,
   upload ownership, file IDs, approved file path rules, quarantine checks,
   signed URL access only. Do not accept client storage paths or public URLs.
3. Trusted service builds allowlisted payload (professional fields, selected
   hospital/department or independent, verificationConsent=true, server-issued
   enrollment reference and validated evidence references) and calls
   register_doctor(payload). No raw File objects, arbitrary approval/status
   fields, or plaintext passwords. Reconcile payload with A.
4. Required internal bridge public.c_prepare_doctor_registration(jsonb) must
   use and consume the one-time validated enrollment grant, verify identity
   and all evidence references, validate professional fields and canonical
   duplicate email/identity rules, check hospital status, create A's core doctor
   and role/profile with clinical privileges OFF and create a pending manual
   professional-verification item (existing licenceStatus contract name).
   Require the professional registration number and licence/degree/photo evidence.
   Manual professional verification must use the team-approved evidence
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
payload contains normalized registration number and professional name,
qualification, specialty, numeric experience, consent, workplace/department
when applicable, and the three evidence files. It never includes email or
password. Completion receives the opaque enrollment ID and the same bounded
professional fields only; no files or credentials. An independent doctor does
not send stale hospital/department fields. A verifies confirmed Auth ownership
and email and consumes the grant; C requires the correct pending receipt.

The Portal route supports email account creation when the explicit Vite UI gate
and all three server enrollment gates are enabled. Supabase must require email
confirmation. The confirmation link returns to `/signup/doctor`; only a
confirmed, non-anonymous Auth identity can continue. The route never asks for a
phone number or SMS code. Auth account creation alone creates no CareLink role.
Evidence remains private, scanned, rate limited and bound to the same Auth user,
login and consent revision. Completion creates only a pending licence review;
hospital affiliation remains separately pending.

## Phase 3.8RC — confirmed identity continuation

The exported `DoctorOnboarding` component now supports a separate confirmed
identity mode instead of asking a confirmed Auth user to enter credentials
again. The caller must supply A's verified identity (user ID, stable opaque
login ID and confirmed email), the approved hospital
directory, and `createConfirmedDoctorRegistration(service, identity,
getConfirmedIdentity, hospitals)`. Do not supply a token as the login ID.
The getter must freshly establish the same confirmed Auth/login context;
return null on sign-out, unconfirmed identity or denial. A owns this source
and its authorization. The new C-local type is proposed for owner review,
not a frozen shared contract.

The confirmed form renders email read-only, no phone field and no password
fields, clears form and selected files on identity or login replacement, and
sends only professional data and evidence. The adapter checks the confirmed
email identity before staging, before completion and before publishing the
pending receipt. No user ID, login ID, email, password or raw token is forwarded
in the evidence staging/completion payloads. A's authenticated server-side
authorization and one-use enrollment grant remain authoritative; a client
recheck cannot undo a completion that already committed.

Keep the Vite and three Edge gates false until the database migration and
functions are deployed together and the hosted scanner is reachable. Set all
four gates true as one controlled rollout. Never infer licence approval from
email confirmation; the application remains pending until admin review.

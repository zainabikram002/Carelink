# Phase 3.9A — shared P0 interface handoff

Baseline: `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`
Branch: `feature/phase39-a`
Migration reservation: A `20261222150000–20261222150959`.

This is the first Phase 3.9A handoff so B, C and D can implement in parallel.
It records the concrete A proposal against current code. Owner approval is
still required where noted; live gates stay off until approval and disposable
integration verification.

## 1. Adult patient enrollment — A/B

**Portal auth step:** create the Auth identity through Supabase Auth, then
confirm email and phone. Do not create a CareLink profile or patient row until
both confirmations succeed. The enrollment request uses the confirmed bearer;
it never accepts `ownerId`, email, password, raw auth session ID, or a client
identity hash.

**A Edge boundary:** `POST /functions/v1/a-patient-enrollment`, with bearer
token, JSON content type, and UUID `Idempotency-Key` header. Body allowlist:

```ts
type AdultPatientEnrollment = {
  fullName: string; dateOfBirth: string; gender: string;
  identityType: 'cnic' | 'passport'; identityNumber: string;
  phone: string; address: string;
  emergencyContact: { name: string; relation: string; phone: string };
  consents: { terms: true; privacy: true; emergency: true };
}
```

`phone` must equal the confirmed Auth phone in canonical E.164 form. The
service rejects future DOBs, under-18 dates and B-Form; the SQL transaction
rechecks adulthood using the authoritative current Karachi date. Email is
derived from Auth. Password is handled only by Auth.

A normalizes CNIC by removing spaces/hyphens and requiring exactly 13 digits.
Passport uses Unicode NFKC, trim, uppercase, removal of formatting spaces and
hyphens, and an ASCII alphanumeric check (6–20 characters). A computes
HMAC-SHA-256 over `carelink:patient-identity:v1:<type>:<normalized>` using a
server-only key. Raw identity is never logged, stored, sent to PostgREST, or
included in idempotency data. B stores the digest plus key version `v1` and a
unique constraint.

**A/B review contract in 20261222155000_a_patient_registration.sql**

```sql
public.b_complete_patient_registration(
  p_owner_id uuid,                 -- derived by A from confirmed Auth
  p_request_id uuid,               -- Idempotency-Key, bound to p_owner_id
  p_identity_hash bytea,
  p_identity_hash_version text,    -- 'v1'
  p_request_fingerprint bytea,     -- 32-byte Edge HMAC
  p_registration jsonb,            -- allowlisted profile data; no raw ID
  p_consent_versions jsonb         -- exactly terms/privacy/emergency
) returns jsonb                    -- {patientId, carelinkId}
```

The service-role-only function replaces the four-argument version. The Edge
requires exactly the three true consent booleans and derives policy versions
from a_patient_enrollment_context. SQL locks current policy rows, applies
the Karachi age check and calls a_require_enrollment_consent_versions.
Missing policies fail with CONSENT_POLICY_UNAVAILABLE. A stale snapshot
fails with CONSENT_POLICY_CHANGED. No policies are seeded here.

The fingerprint is HMAC-SHA-256 with the UTF-8 bytes of the same server
key over UTF-8 JSON.stringify of this object, in the exact insertion order
shown. Both UUIDs and the 64-character hex identity digest are lowercase.

```ts
{
  ownerId, requestId, identityHashVersion: 'v1', identityHash,
  registration: {
    fullName, dateOfBirth, gender, identityType, phone, email, address,
    emergencyContact: { name, relation, phone },
    consents: { terms: true, privacy: true, emergency: true }
  },
  consentVersions: { terms, privacy, emergency }
}
```

Trim names, relation, address, email and gender. Lowercase email and gender.
Gender accepts female, male, other or prefer_not_to_say. DOB is YYYY-MM-DD.
Both phone numbers use E.164. SQL locks the Auth user and verifies both
confirmed contacts. One transaction inserts profile, patient, B details,
health profile, three consents, one active context-free patient role,
private receipt (including v1) and patient.registered audit event. It
grants no login or other role. A failed transaction leaves the confirmed
Auth identity available for a retry with the same key.

One committed receipt per owner binds the request UUID, fingerprint and
a separate SQL digest of the actual version, identity digest, registration
and policy versions. The same valid request returns the original
{patientId, carelinkId} with no new writes. A changed fingerprint or changed
valid payload under that key returns IDEMPOTENCY_CONFLICT, including when
the Edge has fetched newer versions after commitment. A new key for an
enrolled owner or a duplicate identity gives REGISTRATION_UNAVAILABLE.
Never silently accept new terms or retry conflicts automatically.
A's separate rate RPC counts up to five attempts per owner per rolling
hour, including reused uncommitted keys. The committed key can still
reach the receipt checks. Rate denial returns false so its audit persists.

Review-only on 7b2541f. Zainab and the coordinator should confirm the
payload, migration slot and policy presentation before activation. Keep
adult enrollment and guardian/minor signup disabled. Hosted Auth,
PostgREST and end-user consent presentation remain unverified.

## 2. Confirmed doctor enrollment and evidence — A/C

The existing C `ConfirmedDoctorIdentity` contract remains:

```ts
{ userId: UUID; loginId: UUID; email: string; phone: string } // read-only
```

A supplies it through `GET /functions/v1/a-doctor-enrollment-context` using
the current bearer. `userId`, `email`, confirmed E.164 `phone`, and Auth
`session_id` (`loginId`) are derived from the verified JWT/Auth user. The
response also contains a safe, current list of active approved hospitals
`[{id,name}]` and the current doctor-verification consent version. It returns
no evidence path, auth token, password or client-selected identity. The Edge
handler checks email and phone confirmation on every request. C should remount
the form if this context changes.

Evidence intake remains `POST /functions/v1/a-doctor-enrollment` multipart:
`professionalNumber`, `professionalName`, confirmed `phone`, qualification,
specialty, yearsExperience, verificationConsent, workplace, optional hospital
and department, and exactly `licence`, `degree`, `photo` files. Existing A
server checks bearer confirmation, E.164 phone equality, allowlisted fields,
10 MiB caps, MIME/signatures, private owner-prefixed paths and one-use staged
receipt. It returns `{enrollmentId}`; completion sends only that receipt and
allowlisted professional fields to A's trusted transaction. No raw files,
password or email is sent to PostgREST.

**Fatima integration request:** consume the context endpoint for the readonly
identity and safe hospital list, preserve the staged receipt flow, and keep
`CARELINK_DOCTOR_ENROLLMENT_ENABLED=false`. A will add per-owner request
throttling, quarantine/scanner status and orphan cleanup interfaces before
activation. No signed evidence preview or doctor report-download gate is
enabled by this contract.

## 3. Main Admin operations — A/D

All privileged writes use a single action-bound reauthentication envelope.
The browser never calls a service-role RPC and never sends a free-standing
“reauthenticated” flag.

```ts
type AdminOperation =
  | { kind:'organization_status'; organizationType:'hospital'|'laboratory';
      organizationId:UUID; expectedStatus:'active'|'suspended';
      status:'active'|'suspended'; reason:string }
  | { kind:'policy_version'; policyType:'terms'|'privacy'|'emergency';
      expectedVersion:string|null; version:string; contentSha256:string; reason:string }
  | { kind:'investigation_close'; flagId:UUID; expectedResolvedAt:null;
      reason:string }

Authenticated Admin-site RPC `a_prepare_admin_operation(p_operation jsonb)`
creates the challenge. The UI then calls `a-login-guard` with
`{site:'admin',role:'main_admin',email,password,confirmAdminOperation:operationId}`.
That Edge flow creates a fresh same-user Auth session and calls the service-only
`a_confirm_admin_operation(current_login,fresh_login,operation_id)` RPC. There is
no arbitrary operation endpoint and no browser service-role call.
```

The Edge handler verifies the current bearer and active Main Admin login,
prepares a five-minute one-use challenge bound to actor, login, operation
kind, target, expected current value and canonical operation hash, then
reauthenticates the same Auth user with the supplied password. A final
service-only transaction consumes a fresh Auth session, compares the bound
operation and expected state, applies the mutation, closes affected sessions
for organization suspension, appends audit/investigation history, and returns
only a sanitized result. Replays, stale state, changed targets, wrong site,
wrong role and expired challenges fail closed.

Read interfaces for D are `a_admin_get_operation_policies()` and
`a_admin_get_investigation(flag_id)`, Main Admin-only and metadata-only.
The setting allowlist and numeric ranges must come from the PRD; A will not
accept arbitrary keys or invent settings. Hospital Admin gets no policy,
investigation or global organization-control access. D should wire the
existing organization directory and investigation screens to these typed
interfaces; old account-level suspension remains separate.

## 4. Emergency patient, session and notification scope — A/B/C/D

Patient identity comes only from A's resolved, short-lived, one-use QR
reference, bound to the current doctor login and selected workplace. C sends
the reference to the A emergency-open Edge endpoint; it never sends a patient
UUID or CareLink ID as authority. The QR reference opens no record by itself.

B derives each record's patient and category from the stored record, then
calls the A internal guard with the exact tuple:

```sql
carelink_private.a_emergency_category_allowed(
  p_session_id uuid, p_patient_id uuid, p_workplace_id uuid, p_category text
) returns boolean
```

A checks current doctor login, exact open emergency session/login/patient/
workplace, usable deadline, account/licence/workplace privileges, and the
stored session scope. `shared` is limited to the approved emergency summary
projection. `private` requires equality with the category stored after the
fresh-password expansion. B must not accept a category from browser input or
use a QR reference as record authority. B owns record-to-category mapping and
rechecks this helper for each read; attachments remain denied absent a
separate approved A/B file interface.

Permitted emergency notifications: the patient account, eligible Main Admins,
and active Hospital Admin accounts for exactly the hospital in the bound
emergency session. No clinic-wide, all-hospital, doctor-self, contact-phone,
or unverified emergency-contact recipient. Recipient rows are derived inside
the transaction from active assignments and organization/account status.
Messages carry only generic event type, event ID and workplace label; no
patient identity, reason, category or clinical data. `notify` uses
`emergency:<event-id>:<recipient-user-id>` idempotency keys. SMS/email contact
delivery is excluded until B verifies contact-account ownership and the team
approves a separate provider and consent contract.

## 5. Durable hospital booking notifications — A/C/D

C continues to call the transactional A-owned `c_booking_event(action,
payload)` bridge from booking mutations. A re-reads the appointment and
derives patient, doctor, hospital and actor from server records/current login;
payload IDs are consistency assertions only. Delivery happens in the same
transaction, so notification/audit failure rolls back the booking mutation.

For hospital appointments only, A targets active `hospital_admin` role
assignments whose `context_id` equals the appointment hospital and whose
profile and hospital are active. No clinic notifications. `booked`,
`cancelled`, `completed`, `no_show` and reschedule replacement events use
deterministic per-recipient keys:
`booking:<event-kind>:<appointment-id>:<recipient-user-id>`. Rescheduling
notifies once against the replacement appointment; the old cancellation is
suppressed when it has `rescheduledTo`. Actor is not notified about their own
participant event. Hospital admins receive safe appointment metadata for
their own hospital only. Bodies never include patient ID/name, visit purpose,
cancellation reason or clinical data.

D consumes a hospital-scoped list/read API. Every read and mark-read checks
the current active hospital role and resolves the notification's appointment
to the same hospital. Generic user inbox access is not a substitute for this
tenant filter. Notifications persist in the existing `public.notifications`
table and can use its existing Realtime publication as a refresh signal.

## Proposed migration dependency order

Existing reviewed base and C P0 drafts first; then Phase 3.8 A activity and
evidence confirmation, B report-ticket sources, D admin, C doctor workspace
and clinical-action migrations. Phase 3.9 A `20261222150000` adds policy
versions, current-version guard, and A operation/event helpers after the C
appointment tables exist. B's patient transaction migration must be ordered
after `150000` once Zainab confirms its slot. Keep later A migrations within
`20261222150001–22150959`; do not edit any prior migration. Rehearse the full
ordered list on disposable PostgreSQL before requesting integration.

## Immediate owner actions

- **Zainab:** review and accept/revise the adult B RPC signature, identity
  normalization, hash-version column, policy guard, and idempotency rules.
- **Fatima:** confirm the A doctor-context response and consume it in the
  confirmed onboarding adapter; keep live enrollment gated.
- **Ayesha:** review the AdminOperation variants, exact reauth flow, setting
  key allowlist source, investigation closure semantics and hospital inbox
  scope. Start UI adapters against these DTOs behind disabled live writes.
- **Fatima/Ayesha:** confirm event wording and participant delivery policy;
  A implements hospital recipient filtering/idempotency in the transaction.
- **All owners:** review emergency record-category mapping and recipient
  allowlist. Do not enable emergency record reads or contact delivery before
  B/C/D confirmation.

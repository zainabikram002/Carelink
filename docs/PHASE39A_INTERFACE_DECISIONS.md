# Phase 3.9A â€” shared P0 interface handoff

Baseline: `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`
Branch: `feature/phase39-a`
Migration reservation: A `20261222150000â€“20261222150959`.

This is the first Phase 3.9A handoff so B, C and D can implement in parallel.
It records the concrete A proposal against current code. Owner approval is
still required where noted; live gates stay off until approval and disposable
integration verification.

## 1. Adult patient enrollment â€” A/B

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
hyphens, and an ASCII alphanumeric check (6â€“20 characters). A computes
HMAC-SHA-256 over `carelink:patient-identity:v1:<type>:<normalized>` using a
server-only key. Raw identity is never logged, stored, sent to PostgREST, or
included in idempotency data. B stores the digest plus key version `v1` and a
unique constraint.

**B transaction proposed signature:**

```sql
public.b_complete_patient_registration(
  p_owner_id uuid,                 -- derived by A from confirmed Auth
  p_request_id uuid,               -- Idempotency-Key, bound to p_owner_id
  p_identity_hash bytea,
  p_identity_hash_version text,    -- 'v1'
  p_request_fingerprint bytea,     -- HMAC of canonical identity/profile/consents
  p_registration jsonb,            -- allowlisted profile data; no raw ID
  p_consent_versions jsonb         -- exactly terms/privacy/emergency
) returns jsonb                    -- {patientId, carelinkId}
```

The RPC is service-role-only and atomic. It creates the profile, patient,
patient details, and three versioned consent rows together. It calls
`carelink_private.a_require_enrollment_consent_versions(jsonb)` in the same
transaction so a stale policy version cannot commit. A supplies the active
versions from the authoritative A policy table; the browser does not select
versions. B must reject missing/extra consent keys and non-current versions.

Retry contract: `(owner_id, request_id)` is unique. Replaying the same request
returns the original `{patientId, carelinkId}`. Reusing the key with a
different request fingerprint returns `IDEMPOTENCY_CONFLICT`. An identity
digest already owned by a different account returns generic
`REGISTRATION_UNAVAILABLE`, without confirming that an account exists. A
database failure leaves the confirmed Auth identity available for retry with
the same key. Minor/guardian registration remains disabled.

**Owner confirmation required from Zainab:** B-form/passport policy and
canonicalization, digest version storage, exact transactional columns, and
whether B accepts the internal A policy guard. Proposed B migration must follow
A's `150000` helper; coordinate B's next free version before creating it.

## 2. Confirmed doctor enrollment and evidence â€” A/C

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

## 3. Main Admin operations â€” A/D

All privileged writes use a single action-bound reauthentication envelope.
The browser never calls a service-role RPC and never sends a free-standing
â€œreauthenticatedâ€ flag.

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

## 4. Emergency patient, session and notification scope â€” A/B/C/D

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

## 5. Durable hospital booking updates — C/D, reviewed by A

C owns the durable hospital feed in proposed migration
`20261222153000_c_hospital_booking_updates.sql`. A will not add a second
hospital booking notification trigger or reuse the generic user inbox for
this feed. C derives event and hospital from the canonical appointment row;
the same transaction inserts a metadata-only event for each currently
authorized hospital admin. Clinics are excluded. Recipient/event uniqueness
provides idempotency, and newly assigned admins receive no historical backfill.

D's adapter is `hospitalBookingUpdates()` from `src/data/c-portal.ts`. It
returns `list(beforeId?) -> {hospitalId,updates,hasMore}` with updates limited
to `{id,type,createdAt,read}`, and `markRead(id)`. SQL RPCs are
`c_list_hospital_booking_updates(p_before uuid|null)` and
`c_mark_hospital_booking_update_read(p_id uuid)`. Neither accepts caller
selected hospital, user, appointment or patient IDs. Server-side active
hospital-role/context checks remain authoritative; revoked assignments cannot
read old events. D should acknowledge only on explicit user action.

A approves this as the single hospital booking-update implementation for
integration, subject to isolated PostgreSQL execution against A's Phase 3.9
migrations and D's Admin-site/site-isolation review. In-app persistence is
provided; push, email, SMS, realtime delivery and retention/pruning are not
part of this interface. The Admin UI must poll or use an independently
verified refresh signal.
## Proposed migration dependency order

Apply the reviewed baseline and Phase 3.8 migrations first, followed by Phase
3.9 A `20261222150000` enrollment policy guard, `20261222150100` Main Admin
reauthentication, and `20261222150200` emergency authorization/recipients. C's
`20261222153000_c_hospital_booking_updates.sql` owns the persistent hospital
booking feed and follows the A migrations. B's patient transaction migration
must follow `150000` after Zainab confirms its reserved version. Rehearse the
full ordered list on disposable PostgreSQL; do not register hosted migrations.
## Immediate owner actions

- **Zainab:** review and accept/revise the adult B RPC signature, identity
  normalization, hash-version column, policy guard, and idempotency rules.
- **Fatima:** confirm the A doctor-context response and consume it in the
  confirmed onboarding adapter; keep live enrollment gated.
- **Ayesha:** review the AdminOperation variants, exact reauth flow, setting
  key allowlist source, investigation closure semantics and hospital inbox
  scope. Start UI adapters against these DTOs behind disabled live writes.
- **Fatima/Ayesha:** review C's durable hospital feed retention, polling,
  Admin-site composition and UI integration. A does not duplicate the feed.
- **All owners:** review emergency record-category mapping and recipient
  allowlist. Do not enable emergency record reads or contact delivery before
  B/C/D confirmation.

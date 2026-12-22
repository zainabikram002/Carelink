# Phase 3.9A confirmed A interfaces

Branch: `feature/phase39-a`
A baseline: `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`
Initial A implementation: `214d1d908923b495a7503f3fc890c3ff8742201f`
Contract/ownership clarification: this follow-up commit.
Status: A-side contracts and C booking feed review; owner integration and SQL rehearsal remain pending.

## 1. Organization suspension and reactivation

Use `AdminOperation` through the Main Admin authorization path in section 2:

```ts
{
  kind: 'organization_status',
  organizationType: 'hospital' | 'laboratory',
  organizationId: UUID,
  expectedStatus: 'active' | 'suspended',
  status: 'active' | 'suspended',
  reason: string,
}
```

`a_prepare_admin_operation(p_operation jsonb)` requires the current active
Main Admin login on the Admin site and validates the exact transition. A
five-minute, one-use operation challenge binds the actor, current login,
payload hash and expected old state. Completion checks the same active login
and a fresh same-user password-authenticated login in one service-only
`a_confirm_admin_operation(current_login uuid, fresh_login uuid,
operation_id uuid)` transaction. A stale state or replay fails closed.

Suspension changes only the target hospital/laboratory status, writes an
investigation note and audit entry, and ends logins and patient-access sessions
bound to that organization. Reactivation restores the organization status;
it does not create, activate or broaden any user role assignment. Existing
membership and verification requirements continue to gate access. Hospital
Admin may not invoke organization-wide suspension/reactivation.

## 2. Administrative policy reauthentication

Only explicit versioned enrollment-policy publication is in this A interface;
arbitrary platform settings are not accepted. Supported operation:

```ts
{
  kind: 'policy_version',
  policyType: 'terms' | 'privacy' | 'emergency',
  expectedVersion: string | null,
  version: string,
  contentSha256: string, // lowercase SHA-256 hex of the authoritative policy content
  reason: string,
}
```

Reads use Main Admin-only `a_admin_get_operation_policies()`. Prepare with
`a_prepare_admin_operation({p_operation})`; then pass the returned
`operationId` and password to `a-login-guard`:

```json
{"site":"admin","role":"main_admin","email":"â€¦","password":"â€¦",
 "confirmAdminOperation":"<operationId>"}
```

The login guard verifies the current bearer, freshly authenticates that same
Auth identity, and calls service-only `a_confirm_admin_operation` with the
current and fresh login IDs. The operation is atomically consumed, compares
the exact expected version, audits the change, and returns a sanitized result.
The browser cannot call the service RPC or provide a reauthenticated flag.
Policy contents are not stored by this migration; the policy publication
owner must make the content available at the authoritative URL and ensure its
hash matches before asking Main Admin to publish the version.

## 3. Security flag history and closure

Main Admin reads one flag through
`a_admin_get_investigation(p_flag_id uuid)`. It returns flag identity/type,
entity reference, created/updated/resolved timestamps, resolver ID and its
ordered investigation-note history. It returns security metadata, not
clinical record content. Main Admin-only `a_admin_get_operation_policies()`
returns current policy type/version/hash/timestamp metadata.

Closure uses the same action-bound reauthentication flow:

```ts
{ kind: 'investigation_close', flagId: UUID,
  expectedResolvedAt: null, reason: string }
```

The transaction locks and closes only an unresolved flag, appends the reason
as an investigation note, and records the audit event. A resolved flag,
stale state, invalid target or replay fails. There is no arbitrary status edit
or deletion interface. History is the flag plus its ordered notes and audit
event; callers do not get access to private clinical content attached to a
referenced entity.

## 4. Adult patient enrollment

Portal-only `POST /functions/v1/a-patient-enrollment` accepts a confirmed
Auth bearer, UUID `Idempotency-Key`, and the allowlisted registration body
documented in `PHASE39A_INTERFACE_DECISIONS.md`. The confirmed Auth user ID,
email and E.164 phone are derived by A. The phone must match the confirmed
Auth phone. Adult age is checked by A using the Asia/Karachi date and again
inside the transaction. CNIC/passport is normalized server-side and only a
versioned HMAC digest and per-request fingerprint are sent to B; raw identity
is not sent to PostgREST. Consent versions come from the A policy table. The
browser cannot choose owner, email, hash or policy version.

The exact proposed service transaction boundary is:

```sql
public.b_complete_patient_registration(
  p_owner_id uuid,
  p_request_id uuid,
  p_identity_hash bytea,
  p_identity_hash_version text, -- 'v1'
  p_request_fingerprint bytea,
  p_registration jsonb,         -- allowlisted profile fields; no raw ID
  p_consent_versions jsonb      -- exactly terms, privacy, emergency
) returns jsonb                -- {patientId, carelinkId}
```

It must be service-role-only and atomic, call
`carelink_private.a_require_enrollment_consent_versions(p_versions)` in the
same transaction, and enforce unique `(owner_id, request_id)` plus unique
identity digest. Same key and fingerprint returns the original IDs; same key
with another fingerprint returns `IDEMPOTENCY_CONFLICT`. A duplicate identity
owned by another account returns generic `REGISTRATION_UNAVAILABLE`. Minor
and guardian enrollment remain disabled.

This signature and behavior are A's concrete proposal, not yet an accepted B
contract. Zainab must confirm the B schema, digest uniqueness/storage,
canonicalization, consent rows, and this exact transaction signature before
implementing or enabling the B RPC. The Edge gate remains off.

## 5. Doctor enrollment identity continuation and evidence

Portal-only `GET /functions/v1/a-doctor-enrollment-context` uses the active
confirmed Auth bearer. Its response is:

```ts
{
  identity: { userId: UUID; loginId: UUID; email: string; phone: E164 },
  hospitals: Array<{ id: UUID; name: string }>,
  consentVersion: string,
}
```

Every identity field comes from verified Auth/JWT state; the hospital list is
server-selected and limited to active approved hospitals. C treats all values
as read-only, reloads on identity/session changes, and submits no client
owner ID. This is the continuation identity for Fatima's doctor enrollment,
not a doctor profile or licence approval.

Evidence intake remains the existing default-off
`POST /functions/v1/a-doctor-enrollment` staging flow: multipart allowlist,
private owner-prefixed storage, MIME/signature/size checks and a one-use
receipt. Completion submits the receipt, not raw files, to the trusted A
transaction. Before activation A/C still need to finish owner-bound rate
limits, quarantine/scanner result, orphan cleanup/retention and disposable
Auth/Storage/SQL verification. Fatima must confirm adapter integration. No
doctor download or live enrollment is enabled.

## 6. Emergency authorization and recipients

Patient identity comes from A's short-lived one-use QR resolution bound to
the current verified doctor login and selected workplace. The QR reference
alone grants no record access. B derives patient and category from each
stored row and calls:

```sql
carelink_private.a_emergency_category_allowed(
  p_session_id uuid, p_patient_id uuid, p_workplace_id uuid, p_category text
) returns boolean
```

A requires the exact usable emergency session, doctor login, patient,
hospital/workplace and active authorized doctor context. Shared scope permits
only B's approved emergency summary projection and B must additionally check
the row's shared visibility. Private scope requires the row-derived category
to equal the category stored after fresh-password expansion. B must not
accept patient or category authority from browser input. Attachments remain
denied without a separate approved interface.

Permitted notification recipients are the patient account, eligible Main
Admins (existing A emergency fanout), and currently active Hospital Admins
assigned to the exact hospital in the emergency session (new A trigger).
No clinic-wide/all-hospital, doctor-self, contact-phone or unverified contact
recipient is allowed. C's client refresh/revalidation is defense in depth and
does not replace this B server authorization. B and D must integrate and
verify the helper, emergency summary shape and feed before enabling reads.

## 7. C hospital booking update review

Reviewed Fatima's `feature/phase39-c` handoff and migration at
`4f66a0dbf6168a2b7c64de0b893171453df44869`. A approves C's
`20261222153000_c_hospital_booking_updates.sql` as the single persistent
hospital booking feed; A's duplicate hospital-booking trigger has been
removed. C writes per-recipient events transactionally from canonical
appointments, excludes clinics, restricts recipients to active authorized
hospital admins, and uses recipient/appointment/event uniqueness. D reads and
acknowledges only through the scoped C RPCs and adapter. The payload excludes
patient and appointment IDs. No historical backfill is intended.

Before merge/activation, rehearse C after A's Phase 3.9 migrations in one
disposable PostgreSQL sequence; confirm D Admin-site strict isolation and
review event retention/pruning and polling behavior. This is in-app durable
delivery only, without push, SMS, email or verified realtime delivery. Do not
add a parallel A hospital notification path.

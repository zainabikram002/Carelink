# Phase 3.9R-A shared interface handoff

Baseline `review/phase39-combined` at `7b2541ffc65da888000c336877124480b22c89b8`.
Branch `feature/phase39r-a`. A reserved 20261222155000 through 20261222155959.
This review replaces A's earlier proposals. Keep live gates disabled.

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
  consentVersions: Readonly<{ terms: string; privacy: string; emergency: string }>;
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

**A accepts B's seven-argument transaction at 95d690be59a3c43246bfd2be52a9ce4a2598ea81.**

B's 156000 owns the transaction, including the single active, context-free
patient role. A's 155000 only retires grants on the old overload, locks
policy rows and fixes rate checks. The previous standalone A registration
patch is superseded. Do not apply that patch alongside these branches.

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

The service-role-only function supersedes the revoked four-argument version. The Edge
requires three true decisions and the exact versions shown with those decisions.
The Portal takes the tuple from the same source as the displayed documents.
Missing, extra or malformed version fields fail with VALIDATION_FAILED (400).
After authentication, contact and rate checks, Edge compares all three strings
without normalization against a_patient_enrollment_context. A mismatch returns
CONSENT_POLICY_CHANGED (409) before registration. Clear the decisions, reload
the current documents and collect fresh consent. Never retry automatically.
Only matching server versions enter the existing fingerprint and RPC. No
consent fields are added to p_registration. SQL locks current policy rows, applies
the Karachi age check and calls a_require_enrollment_consent_versions.
Missing policies fail with CONSENT_POLICY_UNAVAILABLE. A stale snapshot
fails with CONSENT_POLICY_CHANGED. No policies are seeded here.

The fingerprint is HMAC-SHA-256 with the UTF-8 bytes of the same server
key over UTF-8 JSON.stringify of this object, in the exact insertion order
shown. The identity digest is 64 lowercase hex characters. Owner and request
UUIDs form the database key separately. Neither UUID nor the hash version
is an extra JSON field in the MAC.

```ts
{
  identityHash,
  registration: {
    fullName, dateOfBirth, gender, identityType, phone, email, address,
    emergencyContact: { name, relation, phone }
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

B compares both digests, hash version, exact registration JSON and consent
version JSON under the owner/request key. An exact retry returns the original
IDs without duplicate writes. Changed valid data, a changed identity under
the same key, a new key for an existing owner or freshly fetched changed
versions produce IDEMPOTENCY_CONFLICT. A stale snapshot at commit produces
CONSENT_POLICY_CHANGED. A duplicate identity across owners gives
REGISTRATION_UNAVAILABLE. Never silently accept new terms or automatically
retry conflicts. A permits five pre-enrollment attempts per owner per rolling
hour, counting repeated keys. A previously seen key for an active patient can
reach B's retry comparison. Suspended owners cannot use the Edge retry path.

Zainab should review B's duplicate retention of registration data and its
12-hex-character ID generator against the PRD's CL-XXXX-XXXX alphabet before
activation. The shared branch has no live enrollments to convert.

## 2. Confirmed doctor enrollment and evidence

Fatima's 01e87bd uses the existing getContext, stage and complete adapter.
The Portal can call continueConfirmed() with an existing confirmed Supabase
Auth session. It checks Auth against the server context and does not call
CareLink sign-in, create a role or return credentials. Re-mount the form if
the owner, session, directory or consent version changes. The public route
remains off. Initial Auth creation and confirmation UI are separate.

The context Edge passes the verified Auth owner and session to the service
RPC a_doctor_enrollment_context. The directory includes approved active
hospitals only. CARELINK_DOCTOR_CONSENT_VERSION must match the current row
in carelink_private.a_doctor_policy. No row or fallback text is supplied.
A reviewed content digest, matching displayed policy and live Auth proof
are required before rollout.

The adapter echoes expectedLoginId and consentVersion from the context.
The Edge derives the actual login from the verified bearer, reserves three
random paths and limits attempts to five per owner per hour. All three
files stay in memory until the same-project a-evidence-scan service returns
{clean:true, sha256} for each binary POST with an exact lowercase digest.
No scanner is provisioned here. Missing or mismatched verdicts stop upload.
Only clean files can reach private Storage. Stage and completion recheck
the current policy, both confirmed contacts and the exact live Auth session.
Completion uses the three-argument service RPC with p_login. Direct service
execution of the old completion and C register_doctor is revoked. C still
runs inside the verified transaction and returns pending review.

The separate service-only a-doctor-evidence-cleanup worker defaults off
(CARELINK_DOCTOR_CLEANUP_ENABLED). It deletes at most 20 uncommitted batches
older than one hour and acknowledges each after Storage success. No schedule
or remote resources were created. Scanner, Storage and cleanup require
provider testing before activation.

## 3. Main Admin actions

Ayesha's 092e486 uses supabaseA(client,'admin').adminOperations. Prepare
through a_prepare_admin_operation(p_operation). The reason is 8 to 1000
characters. Confirm via a-login-guard with confirmAdminOperation set to the
returned operationId and the same reviewer's password. A five-minute,
one-use challenge binds the current login, target, expected state and
operation hash. The distinct same-user password login must be created after
preparation, remain live and be under two minutes old. The service consumes
it on success. Check {ok:true, operationId, result} against the request.

| kind | Request fields beyond kind and reason | result |
| --- | --- | --- |
| organization_status | organizationType, organizationId, expectedStatus, status | organizationType, organizationId, status |
| investigation_close | flagId, expectedResolvedAt set to null | flagId, resolved true |
| platform_setting | key, expectedValue, value | key, value |
| policy_version | policyType, expectedVersion, version, contentSha256 | policyType, version |

Hospital and laboratory suspension ends affected sessions. Reactivation
does not restore them. Read a_admin_get_investigation(p_flag_id) as a flag
with ordered notes. D should discard author and entity IDs before caching.

getSettings() calls a_admin_get_operation_settings(). Only pre-provisioned
numeric keys appear. Proposed inclusive bounds cap each at the existing
limit. access_idle_minutes 1-15, emergency_minutes 1-120, evidence_mib 1-10,
login_attempts 1-5 per 15 minutes. Writes require exact expected values and
are audited. No keys are seeded. Runtime consumers still use fixed limits.
Keep numeric controls disabled pending owner approval and enforcement.
getPolicies() separately lists policy versions and hashes. Keep publication
disabled until authoritative content is verified.

## 4. Emergency identification and recovery

A verified Portal doctor in an active hospital can call
emergency.matchCareLinkId(id, confirmedPhone). C must request the complete
E.164 phone separately, pass it only to this matcher and discard it. The
RPC checks both the patient's active profile and confirmed Auth phone.
An ID alone fails. The fifth failed attempt per doctor in one rolling hour
flags the account and further matches are rate limited. The response only
contains an opaque patientRef and maskedRef. Like a QR scan, it expires in
five minutes, is bound to login and workplace and is consumed by a valid
emergency declaration. Neither reference provides clinical access.

Use emergency.recover(sessionId) for the same doctor and workplace. An
active session requires the same login and returns the server patientRef
for C's existing binding. A closed session yields only outcome metadata,
never a patientRef or clinical data. C must handle closed metadata separately.
The B private record helper now requires the authenticated login, exact
category, patient, hospital and recorded private reason. Keep the revised
B test fixture in this branch, which adds that reason and scopes audit checks.

## 5. Notification review

A approves 154000 on this baseline. It removes only the duplicate hospital
fanout triggers. Preserve C's private workplace-scoped booking feed and
participant paths. The verified 150200 source digest is
`ec50a5fb35cbdfc1e0fbf9451023ddba9b7b601284e73b26ce512f79467e00b4`.
Use the combined ledger. The older A-only digest is stale and its origin
is unconfirmed. The old source was not changed.

Hospital emergency delivery remains off. A and D should review a private
event feed with active Admin-site hospital membership checked on every
list and mark-read call, scoped to the current hospital and recipient.
Deduplicate by event, hospital and recipient. Return event ID, timestamp,
type and read state only. No public inbox fanout or clinical content.

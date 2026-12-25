# Phase 3.6R-A owner handoffs

**Baseline:** `bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6`
**Preserved A commit:** `e8ce846d3a00c9a711a4e39c0a717095a7a63fa3`
**Status:** API proposals and source review only. No shared contract is frozen
by this document.

## Fatima — doctor enrollment and clinical session consumer

The existing C port in `src/areas/doctor/backend/onboarding-port.ts` is:

```ts
type RegisterDoctor = (input: DoctorRegistrationInput) => Promise<RegistrationReceipt>
interface EnrollmentService {
  stage(input: DoctorRegistrationInput): Promise<{ enrollmentId: string }>
  complete(payload: {
    enrollmentId: string
    qualification: string
    specialty: string
    yearsExperience: number
    verificationConsent: true
    workplace: 'independent' | 'hospital'
    hospitalId?: string
    department?: string
  }): Promise<RegistrationReceipt>
}
type RegistrationReceipt = {
  licenceStatus: 'pending'
  affiliationStatus: 'pending' | 'not_requested'
}
```

`DoctorRegistrationInput` carries `registrationNumber` (PMDC/professional
registration number), `fullName`, `email`,
`phone`, `qualification`, `specialty`, `yearsExperience`, workplace and (for a
hospital request) `hospitalId`/`department`, `password`, `verificationConsent`,
and `documents: { photo: File; licence: File; degree: File }`. The password and
email are not copied into the evidence request or PostgREST payload. Supabase
Auth must already hold the matching confirmed identity; the Edge boundary checks
the bearer user, confirmed email/phone and exact E.164 phone match.

A's concrete Portal adapter is:

```ts
doctorEnrollment.stage(input: DoctorEvidenceInput): Promise<{ enrollmentId: string }>
doctorEnrollment.complete(payload: EnrollmentPayload): Promise<RegistrationReceipt>
```

The `EnrollmentPayload` shape is the `complete` payload above. `DoctorEvidenceInput`
is structurally compatible with C's input while intentionally excluding email
and password. Stage validates the professional number and fields, requires a
PDF/JPEG/PNG licence and degree plus JPEG/PNG photo, each at most 10 MiB, checks
file signatures, and stores opaque paths in the private `a-doctor-evidence`
bucket. Current evidence is not malware-scanned. An RPC failure triggers best
effort object deletion; a process crash can leave an orphan because no scheduled
orphan reaper exists. The service-only stage RPC grants a ten-minute receipt.
Completion is owner-bound and the C registration transaction deletes/consumes
the receipt once. The resulting licence and hospital affiliation are pending;
only Main Admin review can approve a professional licence. Enrollment remains
disabled until scanner/quarantine, rate limit, orphan reaper, C wiring and
isolated SQL/Storage verification are complete.

For actual appointment activity, call the existing A `touch_session(uuid)` only
after an explicit clinician action in the appointment UI or a clinical
operation. Do not call it from revision polling, Realtime events, timers,
background query refresh or focus/visibility checks. It updates idle activity
only for the current doctor's own usable session/login. The current API does
not distinguish a human click from a direct RPC call; if that stronger property
is required, agree on an action-bound A/C RPC before implementation. Appointment
hard expiry and outcome/closure must still end the session, and chart revision
reads do not renew it.

## Ayesha — verification evidence viewer and site bundles

`a-doctor-evidence` is an Admin-origin-only POST Edge Function. Request:

```ts
{ verificationId: string; kind: 'licence' | 'degree' | 'photo' }
```

Success response is `{ url: string; expiresInSeconds: 60 }`. The SQL resolver
requires a current Main Admin login in the Admin site, limits lookup to a
pending or information-requested verification, and audits
`verification.evidence_viewed`. Hospital Admins, doctors, unknown evidence
kinds, and other queues are denied. A signed URL cannot be revoked after issue;
the 60-second TTL limits that exposure. Keep browser storage access disabled,
responses `no-store`, and the evidence feature gate off pending isolated
verification.

A owns `src/data/index.ts`, `src/data/supabase/index.ts`, and
`src/data/supabase/client.ts` authentication and workspace composition. D owns
the route/shell and admin screens. Implemented site split: `data/index.ts`
loads `portal-workspace.ts` only in Portal mode and `admin-workspace.ts` only
in Admin mode. Both continue to use `clientFor(site)` and the separate
`carelink-portal-auth` / `carelink-admin-auth` storage keys. Portal composes
A+B+C+D shared services plus A chart revisions, Realtime signals and doctor
enrollment; Admin composes A+D and pending B/C contracts. Ayesha's route/shell
files were untouched. The original fixture/secret assertions in
`tests/build.test.mjs` remain intact; additional checks require chart and
enrollment markers in Portal and forbid Portal clinical markers in Admin.
The old D feature branch `src/data/index.ts` variant still removes A's 3.4H
chart exports and must be manually reconciled if that branch is integrated.

## Zainab — patient enrollment and clinical attachments

No guardian relationship exists in the current shared schema. Minor/guardian
registration therefore remains unavailable until B defines a guardian table,
verified adult/guardian identity semantics, consent authority and the transition
when a patient reaches adulthood. Do not synthesize guardian state in JSON or
fixtures and do not persist a raw identity number.

Proposed A/B patient interface, pending B approval:

```sql
public.a_complete_patient_enrollment(
  p_owner_id uuid,
  p_identity_hash bytea,
  p_registration jsonb,
  p_consent_versions jsonb
) returns jsonb

public.b_complete_patient_registration(
  p_owner_id uuid,
  p_identity_hash bytea,
  p_registration jsonb,
  p_consent_versions jsonb
) returns jsonb
```

Proposed Edge payload fields are `fullName`, `dateOfBirth`, `gender`,
`identityType`, `identityNumber`, `phone`, `address`, `emergencyContact` and
required `consents` (`terms`, `privacy`, `emergency` all true). Auth email/user
ID are derived from a confirmed bearer; password is handled only by Auth signup.
A normalizes the raw identity at the Edge boundary, HMACs
`identityType || normalized identity` with a server-only pepper, then sends only
the digest to the SQL transaction. `p_consent_versions` is a strict JSON object
with keys `terms`, `privacy`, `emergency` and the accepted policy version for
each. B creates profile, patient and `b_patient_details` rows, unique identity
binding and versioned consent rows. It returns only patient ID/CareLink ID.
Duplicate responses must not disclose whether another account exists. No raw
identity is persisted or logged. A failed database transaction leaves the
already-confirmed Auth user available for retry/recovery; all database writes
roll back together.

Minor enrollment is excluded: B's current schema has no guardian relation and
its current live Portal deliberately refuses a minor registration. Reject
under-18 users server-side until B approves guardian identity/account rules and
adult transition behavior. Zainab still needs to confirm identity normalization,
consent version names, duplicate/idempotent retry behavior and the exact B
service helper signature; this is an A proposal awaiting that owner reply.

B's fetched branch contains no new `122600` attachment migration. Its existing
`b_list_my_record_attachments(uuid)` and `b_get_my_attachment_location(uuid)`
are patient-owned; neither authorizes a doctor. C's proposed typed adapter in
`src/areas/doctor/backend/REPORT_FILE_INTEGRATION.md` is:

```ts
listAuthorizedAttachments(scope: {
  patientId: string; sessionId: string; workplaceId: string; recordId: string
}): Promise<Array<{ id: string; name: string; mime: string; size: number }>>
getSignedFileUrl(attachmentId: string): Promise<{ url: string; expiresAt: string }>
```

For each listing and URL issuance, A must resolve the active doctor login,
appointment, patient, workplace and session; B must recheck that the record is
active, explicitly shared and linked to the requested attachment. Reject wrong
roles/workplaces, other patients, pending/rejected/quarantined/private records,
expired/revoked/closed sessions and guessed attachment IDs. Never return a
storage path to the browser. Prefer a signed URL TTL of 60 seconds, bounded by
the remaining session lifetime, with no-store/no-referrer and no app cache.
Signing is audited on each issue. Closing or revoking a session prevents new
URLs but cannot invalidate an already issued signed URL; it remains usable until
its short expiry. Confirm the exact B migration and Edge trust boundary before
building it.

The fetched `b-report-download` Edge Function verifies the Auth bearer, calls
`b_get_my_attachment_location` with the caller JWT, then signs the result for
300 seconds with the service key. Its existing SQL tests pass patient-owner,
other-patient, declined and expired attachment cases. The lookup RPC is granted
to `authenticated` and returns `{ path, bucket }`, so an authorized patient can
call it directly through PostgREST despite the Edge comment saying paths are
never returned to the client. It also does not write an audit event. These are
current patient-flow limitations; clinician use must not inherit them. A new
doctor path should resolve path only inside trusted Edge/service execution,
recheck A/B authorization per issuance, record a scoped audit event and sign no
longer than the remaining A session.

## B/C/D emergency behavior to verify

Current QR resolution makes a short-lived, login/workplace-bound one-use
patient reference. Opening consumes it after an emergency declaration and
creates summary-only access for two hours; the QR token alone does not return a
record. Shared expansion requires a separate justification. Private-category
expansion requires another distinct justification and password reauthentication;
B must compare the requested read to the stored private category via
`has_private_emergency_access` on every read. It never authorizes an attachment
or all private categories by itself.

Current A open sends metadata-only in-app notifications to the patient and all
active Main Admins. It does not notify emergency contacts or the matching
Hospital Admin, and those recipient relationships are not resolved by A's
current schema. B must approve verified contact ownership and D must identify
the authorized workplace recipients before expanding notification fanout.
No diagnosis, report or emergency reason belongs in notification/Realtime
payloads. Outcome note, overdue review, audit and scheduled cleanup remain
required; actual SMS/email delivery is not configured.

## Migration rehearsal proposal

The A `20261219122600_a_evidence_access.sql` file is a local, unapplied A
migration and is retained provisionally. No fetched B branch contains a
`20261219122600` file or source digest. `20261219122700` is unused in the
fetched candidate and is proposed for B's attachment authorization migration,
subject to B supplying/reviewing its exact source. The numeric order would be
A `122500` chart invalidation, A `122600` evidence access, B `122700` attachment
authorization, then C drafts `123000`, `124000`, `125000`, `130000`. C drafts
remain outside `supabase/migrations`. Actual dependency edges must be recorded
from the B source before the disposable rehearsal; do not infer approval from
the available slot.

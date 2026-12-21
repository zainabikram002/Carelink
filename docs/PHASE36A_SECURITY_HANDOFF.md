# Phase 3.6A security interface handoff

**Candidate:** `bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6` merged locally into
`feature/core-security` at `af3e1cf442d8c2729572a8bb9b97bccf2d4c0384`.
**Status:** proposals for owner review; shared contracts remain unchanged.

Please review these signatures early so B, C and D can proceed against stable
boundaries. All JSON inputs are strict allow-lists, UUIDs are server-derived
where possible, timestamps are UTC, and user-visible failures are generic.

## Patient registration — A trust boundary, B patient writes

### Proposed A Edge Function

`a-patient-enrollment` accepts a confirmed Supabase Auth bearer and the patient
registration payload. It checks the Auth user ID and confirmed email, validates
the registration and consent version, computes the identity digest with a
server-only pepper, and forwards to the A service-only transaction. It never
returns identity-existence details beyond the approved duplicate response. The
client cannot call a service RPC or provide a trusted user ID.

### Proposed internal transaction interface

```sql
public.a_complete_patient_enrollment(
  p_owner_id uuid,
  p_identity_hash bytea,
  p_registration jsonb,
  p_consent_versions jsonb
) returns jsonb
```

The proposed B-owned transaction helper has the same input/output shape:

```sql
public.b_complete_patient_registration(
  p_owner_id uuid,
  p_identity_hash bytea,
  p_registration jsonb,
  p_consent_versions jsonb
) returns jsonb
```

`service_role` only. A checks confirmed Auth ownership and absence of an
existing profile, then invokes B's owner-only `b_complete_patient_registration`
inside the same PostgreSQL transaction. Its proposed parameters are the same
four values. The typed registration body carries only `fullName`, `dateOfBirth`,
`gender`, `identityType`, `phone`, `address`, `emergencyContact` and the three
required consent booleans (`terms`, `privacy`, `emergency`); email and owner ID come from the verified Auth user,
password is only used by Auth signup, and the raw identity number is accepted
only at the Edge boundary to compute a keyed digest. B creates profile/patient
and `b_patient_details`, checks unique identity digest and stores versioned
consents. `p_consent_versions` is an object with the three consent keys and
accepted policy versions. Return only `{patientId, carelinkId}`. No raw identity
number is stored or logged. An existing confirmed Auth identity remains
available for recovery if the atomic database transaction fails.

**Minor accounts are excluded from this contract.** B's schema has no guardian
relationship and the live Portal already returns a guardian-unavailable error.
Reject under-18 registration server-side until B supplies the relation and
transition rules. B must confirm CNIC/B-Form/passport normalization, consent
version source, uniqueness/retry behavior and the exact internal helper
signature. No mock OTP may establish live Auth confirmation.

## Doctor enrollment and evidence — A trust, C registration, D review

The existing C contract remains `register_doctor(payload)`. C's UI continues to
send typed fields and three `File` objects through its registration port; it
must not send files or passwords to PostgREST.

### Proposed A Edge workflow

- `a-doctor-enrollment` **stage**: accepts confirmed Auth bearer, strict
  professional fields and multipart photo/licence/degree. Validates each file
  (10 MiB maximum, permitted PDF/JPEG/PNG, magic bytes and matching extension),
  stores it under an opaque owner-prefixed path in a private quarantine bucket,
  and stages a ten-minute single-use receipt. The receipt is bound to Auth user,
  verified email/phone, consent revision, normalized registration number,
  metadata and the three object paths. No client-chosen object path is accepted.
- `a-doctor-enrollment` **complete**: existing endpoint remains bearer-bound and
  calls `a_complete_doctor_enrollment(owner_id, payload)`. That transaction
  calls C's `register_doctor`, consumes the receipt exactly once, creates
  pending licence verification and (for hospital) pending affiliation, audits
  and notifies. It never auto-approves professional status.
- `a-doctor-evidence` **read**: requires a fresh main-admin session and an
  authorized verification queue row. It returns a short-lived attachment-only
  URL for the specific evidence object and writes an audit event. Hospital
  admins cannot access licence evidence; no list or RPC exposes storage paths.

Do not enable stage or completion until private bucket policy, scanner/quarantine
decision, Auth confirmation, per-address/user rate limits, orphan cleanup, and
D's verification-only viewer are tested. If malware scanning is unavailable,
the submission stays quarantined and cannot be reviewed as verified evidence.

## Emergency identity resolution — A engine, B patient data, C UI

Current QR resolution returns only an opaque patient reference and never grants
access. Proposed additions:

```sql
public.a_resolve_emergency_identity(p_carelink_id text, p_confirmation jsonb)
  returns jsonb
public.a_open_emergency_for_patient(p_patient_id uuid, p_declaration jsonb)
  returns jsonb
```

Both are reached through A's Portal Edge boundary; direct browser execution is
not granted. Resolve returns only a masked identity plus an opaque, short-lived,
single-use reference bound to the active verified doctor login/workplace. Open
consumes that reference, applies the existing 3-per-24-hour rule, creates the
summary-only emergency session, writes audit and idempotent inbox events, and
emits metadata-only admin Realtime signal. B supplies a checked
`b_emergency_identity_match` routine and the `v_emergency_summary` projection.
Emergency private-category reads remain B-owned and must validate the stored
record category with `has_private_emergency_access` on every read.

## Existing A/C clinical session and invalidation contract

Retain the reviewed `a_chart_revision(p_session_id uuid) returns jsonb` and
`a_chart_signal` migration at `20261219122500`. No record content is included.
The revision check and change signal do not renew a session or authorize reads.
C must pass the actual appointment ID and verify the returned session ID,
patient, doctor user, workplace, login, expiry and approved privilege before
each chart operation. B repeats record visibility checks and separately
authorizes file delivery. Closure/outcome in C's appointment transaction must
end the linked A session and append the matching audit/notification event.

## Shared events, notifications and administration

Existing internal A helper (not browser callable):

```sql
public.notify(
  p_user_id uuid, p_type text, p_title text, p_body text,
  p_entity_type text, p_entity_id uuid, p_idempotency_key text
) returns void
```

Recipient must be derived from the committed action, with unique idempotency
key and no diagnosis, prescription, report title/details or emergency reason in
the notification. A hospital scheduling event may notify only the doctor and
patient tied to that booking; admin feed payload contains metadata only. B/C/D
must call the checked helper in the same mutation transaction. `notifications`
and D's `d_feed_signal` are published for Realtime, but each subscription still
requires actor-scoped RLS and client cache invalidation on logout, role switch,
connection loss and session closure.

## Owner checklist

- **B / Zainab:** patient transaction/helper signature; guardian relation and
  adult transition; identity normalization/HMAC policy; emergency identity
  matching and summary; attachment handoff; confirm patient notification kinds.
- **C / Fatima:** confirm use of the existing registration completion path,
  appointment session parameters and transaction closure; accept no clinical
  privilege before A licence and D workplace approvals.
- **D / Ayesha:** confirm pending hospital affiliation helper call, authorized
  evidence review route, metadata-only emergency/schedule feed and notification
  consumers.
- **A / Zayan:** implement only after these cross-owner data semantics are
  accepted; never change frozen `src/contract/*` signatures unilaterally.

## Rehearsal ledger

`PHASE36A_MIGRATION_REHEARSAL.csv` anchors the order to the exact approved
baseline tree and records the new local A migration separately. It includes the
corrected B versions and purge migration, A's `122500` chart invalidation
migration, A's local `122600` evidence-access migration, then all four C P0
files as drafts. The
reviewed appointment draft digest is
`f7c4e860e94dfcca747b7369e71be05e9a4c3097c29e6a417f5abe8640a3cc63`.
The `122600` migration is not in the approved baseline and is not applied. Its
digest is `a9989fa975a91e79448549fa634f6e20919623236dc1af88cb409efec5498611`.
The manifest is not an apply list; verify the complete candidate and migration
history in a disposable database first. Keep C drafts out of
`supabase/migrations` until reviewed.

## Phase 3.6A verification snapshot

TypeScript, ESLint, 273 Vitest tests, both production builds and two build
isolation checks passed. The full Playwright suite passed 27/27 after installing
the local Chromium browser. The independent Module C disposable PostgreSQL
suite passed all 33 integration groups against PostgreSQL 19 on Windows. That
suite exercises C migrations with test-only A/B bridges; it does not apply
`122600`, verify Supabase Storage policies, or prove the new evidence RPC on a
Supabase-compatible database. Those remain required before enabling enrollment.

Evidence uploads currently have size, MIME and magic-byte checks and land in a
private bucket. No malware scanner or orphan-object reaper exists. Keep the
feature gate off until those operational controls and rate limits are supplied
and verified. A successful local build does not mean hosted Auth, Storage,
Realtime or Edge behavior has been verified.

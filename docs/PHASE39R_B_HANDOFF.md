# Phase 3.9R-B correction handoff

Baseline: `review/phase39-combined` at `7b2541ffc65da888000c336877124480b22c89b8`.
Correction branch: `feature/phase39r-b`.
Migration: `20261222156000_b_patient_enrollment_contract_correction.sql`.

## Registration contract implemented

The trusted A Edge calls the B transaction with its existing seven named
arguments, without a second consent object in `p_registration`:

```text
b_complete_patient_registration(
  p_owner_id uuid,
  p_request_id uuid,
  p_identity_hash bytea,
  p_identity_hash_version text,
  p_request_fingerprint bytea,
  p_registration jsonb,
  p_consent_versions jsonb
)
```

`p_registration` has exactly `fullName`, `dateOfBirth`, `gender`,
`identityType`, `phone`, `email`, `address`, and `emergencyContact`.
`p_consent_versions` has exactly `terms`, `privacy`, and `emergency`.
The Edge derived identity is an HMAC SHA-256 digest with version `v1`.
The exact request fingerprint remains A's current implementation:

```text
HMAC-SHA-256(hmacKey, JSON.stringify({
  identityHash: lowercaseHex(identityHash),
  registration,
  consentVersions: versions
}))
```

Owner plus request UUID is the retry key. B stores and compares the hash,
hash version, fingerprint, registration JSON, and version JSON. Exact retries
return the original patient and CareLink ID; a changed retry under that key
returns `IDEMPOTENCY_CONFLICT`. The fingerprint is opaque to B because its
secret belongs to A's Edge boundary. A's current policy guard rechecks all
three consent versions during the same transaction. A stale policy rolls
back and returns `CONSENT_POLICY_CHANGED`.

The SQL transaction verifies confirmed Auth email and phone, adult age through
A's authoritative enrollment context, prevents duplicate owner/identity,
creates profile, patient, B details, health profile, consents, active patient
role, idempotency row, and audit event atomically. Only `service_role` can
execute the seven-argument function. The obsolete four-argument overload is
revoked. The frontend enrollment gate remains default-off.

## A owner review required

Please have Zayan confirm that the A-owned `role_assignments` patient row is
created inside this B transaction and that the fingerprint formula above is
the frozen retry identity. This session has no direct teammate messaging
connector; this file records the concrete proposal and can be attached to the
branch review. No confirmation from Zayan is claimed here.

## Emergency test fixture correction

The appointment negative case now creates a fictional slot and appointment,
then binds the appointment access session to that real appointment ID. The
database check stays intact. The B emergency reader continues to call A's
live emergency state on each read, returns the confirmed `patientRef` expected
by C, restricts private records through A's session/category helper, and audits
summary and record reads. Ordinary appointment access is not accepted by the
emergency reader.

All SQL tests are disposable and rollback-only; do not run against hosted
Supabase. Enrollment and doctor downloads remain disabled pending their
separate verification.

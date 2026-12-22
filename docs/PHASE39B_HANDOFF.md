# Phase 3.9B — patient enrollment and emergency read handoff

Baseline: `97b2d9d2bf88e9336e9b96eff40178ea39fe604b` on
`review/phase38-combined`. B implementation is on `feature/phase39-b`.

## Zayan / patient enrollment boundary

On combined candidate 7b2541f, B migration 156000 plus A guard 155000 supersede
the original 151000 four-argument function. Use the single seven-argument
[A/B registration contract](PHASE39A_INTERFACE_DECISIONS.md#1-adult-patient-enrollment--ab).
It includes the fingerprint, server policy snapshot and atomic patient
role assignment. A accepts Zainab's 95d690b contract. Leave enrollment disabled.

## Fatima / emergency record reads

`createSupabaseBEmergencyReads(getClient)` in `src/data/supabase/b-emergency.ts`
provides:

```ts
load(sessionId): Promise<unknown>
recordDetail(sessionId, recordId): Promise<unknown>
```

The SQL adapter calls `b_get_emergency_view(p_session_id)` and
`b_get_emergency_record_detail(p_session_id,p_record_id)`. Neither takes a
patient or workplace argument. Each path calls A's `a_emergency_state()` to
revalidate the current doctor login, active emergency session and scope.
Summary scope returns only the emergency summary. Shared scope returns shared
active records. Private records are returned only when their database record
type exactly matches A's current private category and
`has_private_emergency_access()` still approves that category. Detail reads
repeat the check and append an emergency audit event. Appointment sessions are
not accepted by these functions. No attachment path or signed URL is returned;
unverified doctor downloads stay disabled.

Compose the B reader as the `reads` dependency of C's existing
`createSharedEmergencyPort` alongside A's identity/session actions. C still
owns emergency page and detail display wiring. Identity matching remains A's
trusted boundary. Do not use the ordinary appointment chart grants for an
emergency read.

There is one current C DTO mismatch to resolve before that composition can be
enabled: the emergency page seeds its active view check with the opaque
pre-open scan reference, while A's successful `openEmergency` response already
contains `patientId` and B's authorized projection returns that same patient
UUID as `patientRef`. Fatima should return `patientRef` from the successful A
open response and use it in the emergency page's session context. The B read
must not accept a client patient reference or infer one from a QR token.

## Review and verification request

- Zayan: review the owner-only B function against the A Edge transaction and
  confirm profile/role creation order, exact Auth confirmation requirements,
  identity canonicalization and policy-version source before A enables signup.
- Fatima: review the B emergency projection/detail DTO and compose the exported
  B reads with your current EmergencyPort. Keep emergency report files off
  until a separate reviewed A/B protected file transport exists.
- B SQL tests are in
  `supabase/tests/20261222151000_b_patient_enrollment_emergency_reads.sql`.
  Rehearse with `node scripts/rehearse-phase37.mjs --phase38 --phase39` only in the
  local disposable PostgreSQL harness.

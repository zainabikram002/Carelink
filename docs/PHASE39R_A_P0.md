# Module A remaining P0 handoff

Review delta from 9a1ccd6 on feature/phase39r-a. Baseline 7b2541f remains
an ancestor. This supersedes open items in PHASE39R_A_HANDOFF.md. A and D
approve 154000. Leave C's scoped booking feed and B's seven-argument
transaction intact. No live gate has been enabled.

Only two migrations were added, in order.

- 20261222155600_a_hospital_emergency_updates.sql
- 20261222155700_a_runtime_policy.sql

Keep 155000, 155100, 155300, 155400 and 155500 as published. Apply B's
156000 once in combined review. The rehearsal manifest records file hashes.

## B at 95d690be59a3c43246bfd2be52a9ce4a2598ea81

Use the live Portal export continuePatientEnrollment(requestId, input) from
src/data. AdultPatientEnrollment defines the exact allowlist. Supply a stable
UUID, confirmed E.164 phone and the three affirmative consent flags after Auth
email and phone confirmation. The adapter rechecks Auth and POSTs to
a-patient-enrollment with Idempotency-Key. It retains no draft and returns
{patientId, carelinkId} or {code}. An ambiguous transport failure maps to
REGISTRATION_UNAVAILABLE. Retry with the identical UUID and input, never
silently replace a key on IDEMPOTENCY_CONFLICT. Require fresh review on
CONSENT_POLICY_CHANGED. No automatic login or role assignment by the client.
[Accepted server contract](PHASE39A_INTERFACE_DECISIONS.md) covers exact
fingerprint serialization, policy versions and atomic role creation.

B owns generate_carelink_id() per RPC_REFERENCE.md. B still needs a subsequent
additive change for CL-XXXX-XXXX using the PRD alphabet, secure random sampling
and database uniqueness. Retry only a CareLink ID collision within the
transaction, with a bounded retry count. Preserve existing IDs on replay.
156000 currently generates twelve ungrouped hex characters and retains the
entire registration in carelink_private.b_patient_enrollment_requests.

Proposed B acceptance criteria for minimization, pending B review

- Retain the owner/request key, patient reference, original fingerprint and
  a fixed-size server-side comparison digest. Include the identity hash and
  version, normalized registration and exact consent versions in that digest
  using stable structured encoding. Keep the existing Edge MAC unchanged.
- Backfill and verify the digest before removing duplicate personal fields.
  Preserve changed-input rejection even with a reused MAC, concurrent replay
  and rollback on audit failure. Agree receipt lifetime before purging keys.
- B must connect the confirmed form, keep raw identity out of browser storage
  and test one active patient role and one receipt after an ambiguous retry.

## C at 01e87bd7d041a29557c45784240ba4960770f2ef

Use Portal emergencyAccess.matchCareLinkId(id, confirmedPhone) with a full
E.164 number. The matching active profile and confirmed Auth phone must agree.
Five failures per doctor in an hour trip the limit. The returned patientRef is
a one-use scan reference plus a maskedRef for display. Pass it to open with
the declaration. Only the open receipt supplies a clinical binding.

On refresh call emergencyAccess.recover(sessionId, expectedWorkplaceId).
Use {sessionId, patientRef} as C's existing binding only for status active.
SQL checks doctor, workplace, original active login and deadline. Closed
receipts contain follow-up metadata only. Never persist clinical bindings.
C's current one-argument match callback needs a phone prompt or closure.
C must connect recovery and discard stale results on context change.

doctorEnrollment.getContext() now delegates to continueConfirmed() in the
Portal workspace. Use C's preparePortalDoctorEnrollment after Auth confirms
both channels. Stage and complete under that same login and consent revision.
Approval stays pending. Keep the continuation route disabled pending hosted checks.

## D at 14afe804255791cf4b310a8e3b43752a69c930c0

Admin export hospitalEmergencyUpdates.list({userId,hospitalId}, before?)
and markRead({userId,hospitalId}, id) check the session before and after
each request. Include both IDs in cache keys and clear on logout or switch.
D must wire this feed after review. Keep the platform feed Main Admin only.

- a_list_hospital_emergency_updates(p_before uuid default null) returns
  {hospitalId,updates:[{id,type:'emergency.open',createdAt,read}],hasMore}.
  Newest first, at most 100. Use the last opaque update ID for the next page.
- a_mark_hospital_emergency_update_read(p_id uuid) returns true and audits
  the first transition only. Neither RPC accepts a user or hospital ID.
- Delivery requires a usable hospital emergency and eligible active admins at
  that approved hospital. No self-delivery, chart reference, text, general
  inbox copy or backfill. Every read and acknowledgement rechecks membership.
  carelink_private.a_emergency_delivery_gate defaults off.

Keep adminOperations.getSettings() read-only. Stored values are distinct from
effective limits. No editable ranges are approved. The private approval table
is empty and browser and service roles have no write grant. Approved runtime
keys would require valid integer settings within both reviewed bounds and
these hard caps. Invalid approved settings fail closed.

| Key | Default and cap | Effect under explicit approval |
| --- | --- | --- |
| access_idle_minutes | 15 | Current clinical grants, checks, expiry projection and reaper. Shortening takes effect on the next check. Increases require all grants closed to prevent revival. |
| emergency_minutes | 120 | Upper deadline fixed at open. Existing deadlines stay fixed. |
| login_attempts | 5 | Begin and finish checks. Window and lock remain 15 minutes. Existing locks survive restoration. |
| evidence_mib | 10 | Per file, 1 MiB = 1048576 bytes. Service-only a_doctor_evidence_limit_bytes() is checked before forwarding each file. |

Patient/staff login idle stays 30/15 minutes. Keep clinical warning at minute
13. Before activation agree warning timing for shorter durations, MB versus
MiB, permitted keys and effects with D and the clinical UI owners. Review the
migration's guarded definition substitutions again if upstream functions change.

## Trusted scanner and hosted prerequisites

a-evidence-scan accepts a service bearer and POSTed PDF, JPEG or PNG bytes
with exact length. It verifies type, size and digest and forwards only the
bytes, MIME and separate worker credential over HTTPS. The loopback worker
uses Windows x64 AMSI after checking Defender service, antivirus, real-time
protection and signature age at most two days. It requires successful native
calls and only [Microsoft AMSI results 0 or 1](https://learn.microsoft.com/en-us/windows/win32/api/amsi/ne-amsi-amsi_result).
The gateway and staging function each check the SHA-256 response. All three
files must pass before any Storage write. A scan cannot establish document
authenticity. Reviewers still verify the evidence.

- Provision a managed Windows x64 host with current Defender, Deno, approved
  privacy and sample submission controls, no request body logs, no Supabase
  secrets and a restricted service account. Pin the trusted provider on host.
  scripts/evidence/worker.ts listens on 127.0.0.1 port 8765. Use restricted
  TLS ingress with no caching, redirects or body transformations. Preserve
  Content-Length. Worker permissions are loopback listen, the two scanner
  environment variables, FFI only for System32/amsi.dll and run only for
  System32/WindowsPowerShell/v1.0/powershell.exe under C:/Windows.
- Configure CARELINK_SCAN_HTTPS_URL at Edge and a distinct random
  CARELINK_SCAN_WORKER_TOKEN of at least 32 characters at both ends.
  CARELINK_SCAN_ENABLED defaults off at both. Before live use verify TLS,
  provider detection with an approved harmless test artifact, outage, limits,
  rotation, no retained bodies, private Storage and retry cleanup end to end.
- Verify hosted Auth confirmation and phone representation, PostgREST grants,
  Portal origin, identity HMAC secret, approved patient policies and doctor
  consent revision. Verify reaper and cleanup schedules. Preserve disabled
  enrollment, scanner and hospital delivery pending review.

## Local results

- npm run check passed TypeScript, lint, 384 Vitest, both builds and four
  artifact tests. Four release checks and 128 doctor and booking Node tests passed.
- Deno 2.9.9 checked ten A Edge entries and the worker. Seven Edge tests
  passed. One Windows native test passed with a synthetic PNG through the
  gateway and all three staging slots, plus a reduced cap rejecting before
  upload. Auth, Storage, policy transport and HTTPS were local test doubles.
  The native antivirus was real. No hosted or positive-detection test ran.
- PostgreSQL 15.20 applied 51 inputs, 38 groups passed, zero failed and
  RLS covered 41/41 public tables. Run scripts/rehearse-phase37.mjs with
  --phase38 --phase39 --phase39-d and the pinned B and D Git objects.
  This Windows run substituted a disposable native PostgreSQL launcher
  for embedded-postgres. D's six confirmation cases include bounds.
  Overrides and delivery activation were rolled back in fixtures.

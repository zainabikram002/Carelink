# Phase 3.9R-C — confirmed enrollment and emergency continuations

Fatima / Module C. Based on published review
`7b2541ffc65da888000c336877124480b22c89b8`.
No changes to prior migrations, SQL grants, server gates or hosted resources.

## Confirmed doctor enrollment

`src/areas/doctor/backend/confirmed-enrollment.ts` now consumes A's real
`getContext()` contract and composes the existing C receipt-based
registration adapter with A's stage/complete service. Validates the
confirmed user/login, phone/email, approved hospital directory and consent
version; rejects duplicate hospital IDs or malformed/changed context.
Rechecks identity, consent version and previously displayed hospitals before
staging, before completing the staged receipt, and before exposing a result.
Verified phone is injected; raw email/password/identity claims never enter
the staging or completion payload. Only the staged receipt enters completion.
No clinical privileges are inferred from a pending application.

`preparePortalDoctorEnrollment()` in
`src/areas/doctor/backend/portal-continuations.ts` returns
`{ identity, hospitals, consentVersion, register }` for the existing
confirmed-mode DoctorOnboarding form. It uses the shared Portal client and
A's verified bearer context, not client-supplied identity. The public live
registration route remains disabled. A must provide the safe confirmed-Auth
continuation without prematurely treating a not-yet-enrolled Auth identity
as a registered CareLink role, verify policy content and bind the exact
consent version server-side, and finish evidence scanning/quarantine,
throttling, orphan cleanup and Auth/Storage/SQL tests. A mismatch after
staging/commit is reported as uncertain, never automatic success/retry.

## Emergency read and closure composition

The Portal workspace now composes B's `createSupabaseBEmergencyReads` with
its existing client. The Admin workspace exposes no emergency reader.
`preparePortalEmergency(userId, workplaceId, requestPassword)` composes
A's verified QR/open/scope/close/outcome actions, A's `a_emergency_state`
and B's scoped view/detail RPCs. Neither this continuation nor the live
emergency route is activated.

The `createIntegratedEmergencyPort` adapter returns `{api, loadRecord}`
compatible with EmergencyAccess. It binds the active doctor/hospital and
server-returned patient UUID to an exact known emergency session, never to
the opaque QR input; checks current actor before/after reads, confirms A
state before and after B view reads, and rechecks grant/record before and
after fetching details. Rejects unknown grants, wrong workplace/patient,
A/B scope disagreement, expiry and late revoked data. The local deadline
cannot be extended. It calls A only for closed metadata and verifies
closure before considering A's outcome receipt. Notes can only be sent
against a previously confirmed closed event while its deadline is current;
replays/unknown events are rejected. The existing UI hides the outcome
submission form when its deadline expires, even with a stale required
status. No clinical facts enter a closed view. No report download or
ordinary appointment grant is used.

A's CareLink-ID resolver and authorized active/closed-session recovery
contract are still required. Do not synthesize identity from user input or
reuse appointment grants. The adapter supports an injected trusted resolver
and recovery binding, but the production composition deliberately leaves both
absent. An expired/revoked or network-failed request cannot fabricate a
closure receipt; A's server state/reaper must confirm it. B's two Phase 3.9
database failures and category/identity projection review remain release
blockers. Private emergency attachment access remains off. Actual Auth,
Realtime/Storage, Deno and hosted behavior have not been verified.

## Verification and release limits

New focused Vitest cases cover prepared context, policy/directory changes,
staged login replacement, wrong grant/patient/workplace, closure during
read, monotonic deadline, private record denial, late details, scoped
outcome/replay and closed/expired outcome UI. All data are fictional.
The two known combined Phase 3.9 SQL failures are unchanged and delegated
to A/B; no new migration reservation used. Full activation remains gated
pending owner and combined review. See PROGRESS_C.md for actual test counts.

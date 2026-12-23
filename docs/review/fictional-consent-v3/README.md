# Patient policy publication and registration handoff

The team reports independent approval of [Consent v3](https://github.com/zainabikram002/Carelink/tree/e2a08d8feab18d9dee6259583ddc50bd212bbff9/docs/review/fictional-consent-v3).
This package contains only the three approved patient texts and their
[Main Admin operations](patient-publication.json). The original manifest
records the earlier review state. Never infer a tester's consent from team approval.

| Order | Text | Version |
| --- | --- | --- |
| 1 | [Terms](terms.txt) | demo-terms-v2 |
| 2 | [Privacy](privacy.txt) | demo-privacy-v3 |
| 3 | [Emergency access](emergency.txt) | demo-emergency-v1 |

## Main Admin operator

The 23 December read-only preflight found one active Main Admin assignment
and no current policies. The current Administration policy panel supports
readback only. Module D needs to connect the existing protected action flow
to the reviewed inputs before an operator can publish from that screen.
Keep enrollment closed through publication and acceptance.

1. Sign in on Administration as Main Admin. Read current policies via
   `adminOperations.getPolicies()`. Every prepared input expects an absent
   version. If an entry already matches the exact version and digest, verify
   the audit record and skip it. Stop on any discrepancy.
2. Check the displayed file bytes against the lowercase SHA-256 in the
   approved input. Submit one unchanged input using `adminOperations.prepare`.
   Within the five-minute challenge window use `adminOperations.confirm`
   with fresh password confirmation on Administration for that operation.
   Never share a password or reuse a confirmation. The login guard performs
   server-side confirmation. No direct table writes or browser service keys.
3. Match the operation ID, type and version in the receipt. Read back the
   version and full digest and verify a `policy.version_changed` audit event
   under the approving Main Admin. If interrupted, re-read state before retry.
4. After all three, check the service-only adult enrollment context against
   this exact set in staging. Verify minor rejection. Stop if any value differs.

## Confirmed recipients and support

The patient sees their own reports. Lab staff see a masked identity match
and their own submission status. Only doctors with authorized sessions
can see permitted records, subject to emergency rules. Hospital staff see
their own scheduling information. Administrators see scoped account,
operational and security metadata, never clinical records or report files.
Authorized operators support accounts and cleanup. Supabase hosts Auth,
database and private files. All messages use controlled test accounts.

Zayan (Module A) receives questions and closure or deletion requests privately
in person at the demo and via each tester's original private invitation
channel during and after it. Verify reachability privately before invitations.
Keep requests out of GitHub. Closure ends access. Deletion requires separate
verification. Seven days after the demo is proposed for disposable records,
subject to cleanup review. No fixed deadline is approved. Audit requirements
remain separate. A report's seven-day decision window starts at submission.

## Zainab and Zayan

- B should render the exact three reviewed texts in the Portal. Require
  three explicit decisions, with no preselection. Keep the live form off.
  Lab submissions remain pending outside the timeline until accepted.
- A and the Auth operator must arrange a controlled, confirmed fictional
  email and phone on the same account. B should resume that authenticated
  session using `continuePatientEnrollment` without collecting another password.
- The current request sends decisions only. Edge resolves versions at
  submission. This leaves a gap if texts change after display. For this
  demo pin the reviewed versions while the form is open. Close enrollment
  before changes, invalidate stale forms and require fresh consent. For
  version changes during enrollment, A and B should first agree a contract
  binding the displayed versions to the submission and reject mismatches.
- Reuse a request UUID only for identical retries. In staging test duplicate
  concurrent delivery, changed payload, unconfirmed contacts, wrong origin,
  stale consent rollback and exactly one patient, role, receipt and audit
  outcome. Keep the form closed until acceptance and separate authorization.

## Rehearsal

Run `node scripts/rehearse-promoted-migrations.mjs --phase38 --phase39 --phase39-d --promoted-deployment`
after installing the locked repository and booking test dependencies.
The disposable publication test hashes each text and checks Main Admin
preparation, confirmation, receipts, readback, audit and the adult policy
context. It uses synthetic Auth sessions and rolls back. Live password
confirmation and hosted publication still require the authorized operator.

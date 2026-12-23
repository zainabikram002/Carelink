# Patient consent publication review

Start with the [terms](terms.txt), [privacy notice](privacy.txt) and
[emergency consent](emergency.txt). The [manifest](consent-manifest.csv)
covers all four documents. [Doctor verification](doctor-verification.txt)
is outside the patient release. No scanner or doctor consent is needed.

[Privacy v3](privacy.txt) names Zayan (Module A) as the contact. Terms v2,
emergency v1 and doctor verification v1 retain their [previous bytes](../fictional-consent-v2/README.md).
Each tester must consent personally. A digest verifies file integrity only.

## Decisions before publication

- Zayan takes requests privately in person at the demo and through each
  tester's private invitation channel during and after the exercise.
  Test that channel, verify the operator can end sessions and confirm
  the recipients listed in the notice before inviting anyone.
- Record the demo end time and time zone. Have A and B review a dry run
  covering disposable Auth accounts, sessions, appointment dependencies,
  accepted and pending test reports, quarantine and private storage.
  Scope the inventory to the approved fictional run. Exclude unrelated
  accounts and preserve the audit chain. Verify actual file removal and
  record failures for follow-up. Do not treat expiry as proof of removal.
- No deletion deadline is fixed. Seven days after the demo remains a proposal. Document separate requirements
  for audit records, receipt retry/support periods, logs and backups.
  No dataset-wide automatic purge is established by these documents.
  If any tester-facing wording changes, issue a new version and digest
  before publication.

## Patient publication order

1. Keep enrollment disabled. Obtain approval of the exact patient bytes.
   The [three review inputs](patient-publication.json) are data for
   the existing Administration workflow. They perform no operations.
2. A CareLink Main Admin checks current versions using
   `adminOperations.getPolicies()`. The read-only check on 23 December 2026
   found no enrollment policy rows. Each null expectedVersion applies
   only to a missing version. Stop on any change and reconcile first.
3. For each approved input use `adminOperations.prepare` and then
   `adminOperations.confirm` with fresh reauthentication on Administration.
   Verify each audit entry and read back the exact version and lowercase
   SHA-256. These are three separate operations. On interruption keep
   enrollment disabled and reconcile completed operations before resuming.
4. Verify the adult context returns exactly the three manifest versions.
   B must display the matching bytes before individual consent, reject
   stale versions and keep pending lab reports outside the timeline.
   Complete the [patient readiness checks](https://github.com/zainabikram002/Carelink/blob/review/patient-readiness/docs/review/PATIENT_READINESS.md)
   with the updated documents. Keep public signup closed and use an
   authorized fictional account with confirmed email and phone in staging.
   No activation is authorized by this package.

# One-time fictional organization intake — Module A review

Package: `CareLink-Demo-Organization-Review (2).zip`.

## Decision

Module A approves the corrected SQL for this one-time fictional-only intake, subject to Module D/coordinator approval before hosted execution. The original ZIP SQL was not approved unchanged because its audit writes supplied a null actor and role. The corrected SQL attributes both `organization.demo_submitted` events to the confirmed Main Admin and verifies those audit rows in its transaction. It also requires the private demo bucket to contain exactly the two expected text declaration objects.

The intake inserts only `City General (DEMO)` and `City General Laboratory (DEMO)` as pending/inactive, plus their pending verification rows. It does not assign staff roles, approve organizations, create Auth accounts, or change any feature gate.

## Actual disposable PostgreSQL rehearsal

Command:

```powershell
node scripts/rehearse-demo-org-intake.mjs
```

Result on Windows PostgreSQL 19.0: **passed, exit 0**.

- Applied the exact 46 deployed migration files (excluded the supplemental AI migration).
- Rejected an extra bucket object and confirmed transaction rollback.
- Created exactly the two expected pending/inactive fictional organizations.
- Verified both audit events attribute the disposable confirmed Main Admin fixture as `main_admin`.
- Verified the role count stayed at one and exactly two pending verification rows were created.
- Rejected a duplicate intake without changing data.

The Main Admin used in this test was a confirmed fictional disposable fixture, not the hosted identity. No hosted SQL, Storage upload, or account provisioning was performed.

## Hosted execution prerequisites

The reviewed SQL file still contains `NULL` placeholders for the actual confirmed Main Admin UUID, approver names, and review reference. Fill them only after approvals are recorded. Upload the two supplied text declarations to a private bucket as specified in the package. Obtain Ayesha's Module D approval and the coordinator's approval, then independently confirm the hosted project and Auth identity before a one-time execution. Keep the existing 46 migrations and all feature gates unchanged.

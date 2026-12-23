# Ayesha — Module D final review request: fictional organization intake

Review branch: `review/demo-org-intake-a-approval`, based on `42d6e7eef36d5cfc95334fb08be16aadcf060f26`.

Files for review:
- `scripts/hosted/fictional-organization-intake.review.sql` — corrected one-time SQL.
- `docs/review/DEMO_ORG_INTAKE_MODULE_A_REVIEW.md` — Module A review and disposable results.
- `scripts/rehearse-demo-org-intake.mjs` — executable disposable PostgreSQL rehearsal.
- `docs/review/city-general-demo.txt` and `docs/review/city-general-laboratory-demo.txt` — fictional declarations from the intake package.

Module A found and corrected the original SQL's unattributed audit writes. The corrected rehearsal against the exact 46 deployed migrations passed on Windows PostgreSQL 19.0, exit 0. It verified both audit records have the confirmed disposable Main Admin fixture as `actor_user_id` and `actor_role='main_admin'`, the two organizations remain pending/inactive, role count is unchanged, an extra bucket object is rejected with rollback, and duplicate intake is rejected.

Please approve or request changes to this one-time fictional-only exception. The SQL does not approve organizations, create accounts or roles, or change feature gates. Hosted execution remains blocked until your Module D approval and coordinator approval. Before a hosted run, replace only the SQL's three `NULL` review placeholders with the actual confirmed Main Admin UUID and recorded approver/review references; upload only the two supplied demo declarations to the required private bucket. Do not provide a shared service key or use direct role inserts.

To reproduce on Windows from the repo root:

```powershell
Push-Location src/areas/booking/backend/tests
npm.cmd ci
Pop-Location
node scripts/rehearse-demo-org-intake.mjs
```

# Module A review — AI quota promotion and service reservation correction

Base candidate: `integration/team` at `42d6e7eef36d5cfc95334fb08be16aadcf060f26`.

## Security design

The first migration revokes execution on the one-argument RPC from PUBLIC and all API roles. The rehearsal checks these permissions immediately after that migration. The supplemental A-owned migration drops that signature and creates a service-role-only RPC. The Edge first authorizes the caller with their own bearer, extracts the signed session UUID, then calls the reservation RPC with the server-only service key. Both task checks explicitly reject NULL. SQL independently binds `p_user_id` and `p_login_id` to `auth.sessions` and an active Portal login, checks current role, account status and task, then rechecks after waiting on the quota lock.

A daily UTC cleanup removes per-user counter rows for quota days older than yesterday, retaining them for at most approximately 48 hours during normal cron execution. The global-only counter remains. The hosted project currently lacks `pg_cron`; the migration therefore cannot be applied until the extension is provisioned and the job is monitored. No hosted extension or migration was changed. Zayan approved the 48-hour policy. See the [final plan](AI_HOSTED_FINAL_PLAN.md). Module C's quota acceptance is limited to disabled integration testing; Zayan reports Module B approval of the corrected package. Gemini spend controls still require an approved provider project and owner configuration.

## Promotion package

- Original 46 reviewed migrations: byte-for-byte unchanged.
- Supplemental version `20261223100000`: private quota table and initial budget routine.
- Supplemental version `20261223100100`: service-only reservation and UTC retention job.
- 55 source inputs and 48 deployable migration files, all digests verified.
- Eight-input report/security atomic cutover preserved.

## Actual verification

- `node scripts/promote-hosted-migrations.mjs`: passed, 55 source inputs, 48 deployable files, source digests valid.
- `node scripts/rehearse-promoted-migrations.mjs --phase38 --phase39 --phase39-d --promoted-deployment`: passed on disposable Windows PostgreSQL 19.0; 48 migrations applied, 36 SQL test groups passed, 0 failed, exit 0.
- SQL coverage includes rejection of a NULL task for a live patient session, denied direct authenticated invocation and private-table access, service-only grants, exact caller/session binding, expired/unbound/suspended session rejection, wrong-role task rejection, per-user and global quotas, registered cleanup schedule, and removal of old counters while preserving recent/global rows.
- `npm.cmd test -- tests/ai/hosted-generic.test.ts`: 10 passed, 0 failed.
- `npm.cmd run typecheck`: passed.
- Deno is unavailable in this environment; no Deno test or entry-point check is claimed.
- No hosted migration was applied and no Gemini request was made. The live Edge Function remains at the prior deployed version with the server flag false; this correction is only in the review branch.

## Remaining before activation

1. Verify final digests against the reviewed package and follow the [rollout and billing checks](AI_PGCRON_AND_SPEND_CONTROLS.md).
2. Verify the scheduled cleanup and aggregate monitoring for the approved retention period.
3. Provision and monitor hosted `pg_cron`.
4. Configure Gemini spend limits/alerts in the approved provider project.
5. Complete Deno and hosted authorization verification after review.
6. Keep browser/server AI flags false until separately authorized activation.

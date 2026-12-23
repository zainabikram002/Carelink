# CareLink hosted AI migration plan

**Prepared 23 December 2026.** PR #10 is merged at `33862b6` on
`integration/team`. Zayan approved the 48-hour account counter policy.
The spend authorization is **zero**. No extension install, database apply,
Edge deployment, provider purchase or AI activation is part of this review.

## 1. Release boundary

Use the [two reviewed source digests](AI_QUOTA_MIGRATION_SOURCE.csv) and
[deployment ledger](HOSTED_DEPLOYABLE_MIGRATIONS.csv). The existing project
was labeled production by the CLI. Read-only inspection matched 46 migration
IDs through 20261222156200. The hosted dry run listed exactly these files
in order, without roles or seeds.

| Migration | SHA-256 |
| --- | --- |
| 20261223100000_b_ai_presentation_budget.sql | 63180745391638e769126a158793ad62f583fc7585f1ab6b146c9a58818e1bf7 |
| 20261223100100_a_ai_budget_service_guard.sql | f17b440bf49bdfd04e3df1c4c532ee5310801cb6410a53eaba4a313ce240d1f7 |

Before a write, the owner must confirm the target, recovery point, change
window and operator. Rehearse on an approved isolated target with real
Cron first. Do not create a paid environment. Confirm the server gate
`CARELINK_AI_HOSTED_ENABLED` and Portal gate `VITE_CARELINK_AI_HOSTED_ENABLED`
are off. Keep doctor and patient operations outside this rollout.

## 2. Scheduler prerequisite and apply

1. The inspected project offers pg_cron 1.6.4 but has no installed extension,
   job or run history. Scheduler zone is GMT and run logging is on. Once
   separately authorized, the project owner enables [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart)
   on the named target. Recheck pg_extension, UTC/GMT scheduling, run logging,
   role visibility and absence of a conflicting job. The read-only observer
   cannot install the extension.
2. From the pinned release verify both file hashes and repeat
   `supabase.cmd db push --remote=APPROVED_PROJECT_REF --dry-run`.
   Stop if the target or diff has changed. Never use include-all, seed,
   migration repair or a database reset to resolve drift.
3. Only after explicit apply authorization, the release operator uses the
   same reviewed CLI push without the dry-run flag. Preserve the ordered,
   transactional migrations. The first denies all API roles on the old
   signature. The second removes it, restricts reservation to service_role
   and schedules cleanup. Do not schedule the job a second time.
4. Confirm 48 history entries, no pending files on repeat dry run and exact
   grants per the [verification queries](AI_PGCRON_AND_SPEND_CONTROLS.md).
   Recheck wrong-role, NULL task, revoked session, stale login, concurrent
   requests and quota denials in staging. Verify the merged Edge build and
   JWT checks separately before any activation request.

## 3. Cleanup acceptance and recovery

Codex is assigned to inspect cleanup daily at 00:15 UTC (05:15 Karachi)
and report issues to Zayan. The local check requires the Windows machine
and authenticated Supabase CLI. Confirm observer visibility after rollout.
If unavailable, Zayan or the database owner checks the dashboard manually.
The [aggregate query](../scripts/hosted/ai-cleanup-status.sql) requires both
migrations and Cron. No patient or account identifiers are needed.

Require one visible and matching active job, UTC/GMT, logging on, a successful
run after the next UTC midnight, no failures in 26 hours, no run stalled
over 15 minutes, and zero overdue account counters. Treat missing permissions
or a null count as unverified. Validate the global row survives in staging.
Account rows cover the current and previous UTC day. A delayed run can exceed
48 hours. The policy excludes the global row and scheduler history.

On failure keep AI disabled. Preserve evidence and history, report to Zayan
and the database owner, and reconcile applied versions before any retry.
If only migration one committed, verify all client execution stays revoked.
Use an approved forward repair. After a late run verify the overdue count
again. Never manually delete the global row or expose private counters.

## 4. Gemini test with no paid commitment

Google lists [Pakistan](https://ai.google.dev/gemini-api/docs/available-regions)
and [free standard text input and output for Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite).
Eligibility and quotas are project-specific. No provider key or model was
configured in the inspected hosted project. Five offline adapter checks used
a simulated provider. Live verification remains pending.

- Fatima or the project owner confirms a dedicated Gemini API project
  marked Free Tier, no linked billing and available quota in AI Studio.
  Stop if billing, a payment method, an upgrade or credits are requested.
- Use a restricted server-side key for that project only. Never paste it
  into chat, a browser bundle, a URL, logs or Git. Do not change the hosted
  gates for an isolated smoke test.
- Use one fixed fictional section-ordering task with `gemini-3.1-flash-lite`,
  no actual report, scalar results, names or identifiers. Require STOP and
  a valid JSON permutation. A fallback cannot count as a provider success.
  Stop on a quota error, timeout, unsupported schema or unexpected charge.
  Verify free-tier usage after the call. Do not retry on a paid model.
- Any paid usage or activation needs fresh approval. A spending alert alone
  is insufficient. Keep the application quotas and both gates intact.

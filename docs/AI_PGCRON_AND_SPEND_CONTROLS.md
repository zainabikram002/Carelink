# CareLink AI quota cleanup and provider spend controls

Scope: review-only AI migrations `20261223100000_b_ai_presentation_budget.sql` and `20261223100100_a_ai_budget_service_guard.sql`. They have **not** been applied to hosted Supabase. This document is preparation only; do not install the extension, apply migrations, set a provider key, deploy corrected function code or enable an AI gate without the separate final approval.

PR #10 was rehearsed on disposable PostgreSQL with 48 migrations and 36 passing SQL groups. The local scheduler stub verifies job registration. Live execution still requires a separate check.

## What the proposed migrations do

- `20261223100100_a_ai_budget_service_guard.sql` replaces the inaccessible one-argument reservation RPC with a `service_role`-only RPC that checks the supplied user and live CareLink Portal login against `auth.sessions`, and rejects NULL tasks both before and after acquiring the global budget lock.
- The accepted quotas are 5 requests/account/minute and 50/account/UTC day; global caps are 30/minute and 250/day. The allowed tasks are fixed strings; no patient/record data is stored in the counter table.
- The daily UTC job is named `carelink-b-ai-budget-retention`; it invokes `carelink_private.b_ai_prune_order_budget()` at `0 0 * * *`. The prune routine removes non-global account rows with `day_at < current UTC date - 1`. Under normal daily execution this retains at most the current and prior UTC day. If the scheduler stops, row retention can exceed 48 hours; monitoring and a recovery owner are therefore part of the approval.
- The global counter row is intentionally retained. The procedure does not contain an independently scheduled cleanup for `cron.job_run_details`; Supabase documents that history table as growing unless separately pruned. Do not add a history-cleanup job without owner review.

## Release sequencing

Hold both migrations for final authorization. Apply in order, keeping each migration transactional. The first revokes execution from PUBLIC and all API roles. The second drops that signature and grants only the service role access to the replacement. If deployment stops between migrations, keep AI disabled and verify the intermediate permissions before resuming. Never grant clients temporary execution rights.

After authorized rollout check that the old signature is absent and only service_role among API roles can execute the replacement. Verify the corrected JWT-protected Edge version before activation.

~~~sql
select to_regprocedure('public.b_ai_reserve_order(text)') as must_be_null,
       role_name, has_function_privilege(role_name,
       'public.b_ai_reserve_order(uuid,uuid,text)', 'execute') as can_reserve
from (values ('anon'), ('authenticated'), ('service_role')) r(role_name);

select count(*) as overdue_accounts
from carelink_private.b_ai_order_budget
where scope_key <> 'global'
  and day_at < (now() at time zone 'UTC')::date - 1;
~~~

Expect zero overdue accounts after midnight cleanup. Verify UTC or GMT scheduler timezone and job owner prune permission. Review at 00:15 UTC daily and escalate missing runs immediately.

## Pre-apply check and extension setup

The 2026-12-23 read-only check found `pg_cron` 1.6.4 available but uninstalled on the existing project. The CLI identified that project as production. Confirm the approved target separately. Recheck on the exact staging project immediately before the approved change window. These commands are **read-only** and do not install anything:

```powershell
supabase.cmd db query --remote=APPROVED_PROJECT_REF --read-only "select extname, extversion from pg_extension where extname = 'pg_cron';"
```

If still absent, the project owner should open the intended Supabase project, go to **Database → Extensions**, find `pg_cron` / Cron, and enable it. Confirm the extension appears before applying the two migrations. Supabase Cron uses `pg_cron`; job definitions and run records are in `cron.job` and `cron.job_run_details` respectively. Keep the extension/job installation inside the approved migration/change plan, and do not manually run `cron.schedule` in addition to the migration (that can create duplicate or conflicting jobs).

Before migration approval, verify the exact two source digests and candidate SHA with Zainab, check there is no existing job with the same name, and confirm who owns and monitors the job. The migration's `cron.schedule` is expected to fail if the extension is not available. Do not use `db push`, a SQL editor, or `CREATE EXTENSION` now.

## Post-approval monitoring queries

After a separately authorized apply, run these read-only checks in Supabase SQL Editor or via `supabase.cmd db query --remote=APPROVED_PROJECT_REF --read-only`. They expose job metadata and status only:

```sql
select jobid, jobname, schedule, active
from cron.job
where jobname = 'carelink-b-ai-budget-retention';

select status, start_time, end_time
from cron.job_run_details
where jobid = (
  select jobid from cron.job
  where jobname = 'carelink-b-ai-budget-retention'
)
order by start_time desc
limit 10;
```

Acceptance: exactly one active job; schedule exactly `0 0 * * *` (UTC); at least one recent `succeeded` run after the next scheduled midnight; no failure or persistent `running` row; and the counter retention test confirms expired account rows are pruned while the global row remains. Alert the named operator if no successful run exists within 26 hours or any run fails. Check the Supabase Cron dashboard **Integrations → Cron** and database logs as well. If the job is missing/duplicated, inactive, or failing, keep AI disabled and have the migration owner repair it through a reviewed additive correction. Never print counter keys or user-level budget rows into a public report.

## Google Gemini provider controls

Follow the [final hosted plan](AI_HOSTED_FINAL_PLAN.md) for the current free-only test. Paid settings below are contingency guidance only and remain unauthorized.

No Gemini key or model is approved/configured in this package. Before a key is created, Fatima and the provider-project owner must select a dedicated fictional-demo Google project, choose the model and monthly dollar ceiling, name billing alert recipients, and agree who may lift a cap. Keep `CARELINK_AI_HOSTED_ENABLED=false` in Supabase and the browser gate off.

1. In Google AI Studio, select the dedicated project and inspect **Usage**, **Rate limits** and the billing tier for the exact selected model. Record current RPM, TPM and RPD limits; do not assume static limits.
2. In **Spend → Monthly spend cap → Edit spend cap**, configure a project spend cap before any paid request. Google currently labels project caps experimental and documents an approximately 10-minute billing latency, so overages are possible; inspect the current signed-in AI Studio wording and choose the dollar amount with the billing owner. The cap is distinct from per-project/model rate limits.
3. Add a Google Cloud Billing budget for the project/service with actual and forecast alerts and named recipients. A regular alerts-only budget is notification, not a hard cap. Keep it as a second monitor alongside the AI Studio spend cap.
4. Restrict API-key use to the selected Gemini API and intended environment where the provider supports it. Store the key only as the server-side Supabase secret `GEMINI_API_KEY`; never put it in either Netlify frontend, source control, build logs or chat. Set the reviewed `GEMINI_MODEL` only after the model is approved. Rotate/revoke the key if exposed. Google limits are per project and vary by model/tier; confirm current RPM, TPM and RPD in AI Studio instead of relying on fixed published numbers.
5. Observe AI Studio usage, rate-limit and spend charts during the first fictional calls. Confirm synthetic task-only requests, bounded output, quotas and denial behavior, then test the budget-exhausted path. Keep the CareLink gate false if the spend cap, provider logs or quota results are unclear.

Provider spend caps reduce runaway use but are not a replacement for CareLink's per-user/global reservations, least-privilege service-role RPC, live-session validation, server-only key and the feature-off default. Google documents approximate delays for spend-cap enforcement, so choose a ceiling with headroom and monitor usage continuously during the demo.

## Approval checklist

- [x] Zayan reports Zainab approved the corrected AI package. Zayan approved 48-hour AI counter retention. Codex monitors daily and escalates to Zayan.
- [ ] Ayesha / staging owner confirms `pg_cron` availability and the authorized extension enablement plan.
- [ ] Fatima approves staging project, Google project, exact model, dollar ceiling and alert recipients.
- [ ] Disposable tests cover cleanup boundary, scheduler failure alert, both quota levels, concurrency, revoked/expired login and service-only RPC access.
- [ ] Final exact candidate and migration digests are verified; no earlier 46 migration is modified.
- [ ] Separately authorized migration apply and function deploy are complete and monitored; enrollment is unaffected and AI remains disabled until its own activation authorization.

## Official references

- [Supabase Cron](https://supabase.com/docs/guides/cron) and [Cron quickstart and job history](https://supabase.com/docs/guides/cron/quickstart)
- [Gemini API billing and project spend caps](https://ai.google.dev/gemini-api/docs/billing) and [Gemini API rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)
- [Google Cloud Budgets and alerts](https://docs.cloud.google.com/billing/docs/how-to/budgets) and [spend-cap budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps)

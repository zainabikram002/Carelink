-- Read-only, after both AI migrations. Run as an authorized observer that
-- can see the scheduler and all counters. Never return account keys or logs.
with jobs as (
  select jobid, active, schedule, command, database, username
  from cron.job where jobname = 'carelink-b-ai-budget-retention'
), runs as (
  select status, start_time, end_time
  from cron.job_run_details join jobs using (jobid)
  where start_time >= now() - interval '26 hours'
)
select
  (select count(*) from jobs) as visible_jobs,
  (select count(*) from jobs where active and schedule = '0 0 * * *'
    and database = current_database()
    and command = 'select carelink_private.b_ai_prune_order_budget()'
    and has_function_privilege(username, 'carelink_private.b_ai_prune_order_budget()', 'EXECUTE')
    and has_schema_privilege(username, 'carelink_private', 'USAGE')) as matching_jobs,
  current_setting('cron.timezone', true) as scheduler_zone,
  current_setting('cron.log_run', true) as run_logging,
  (select max(end_time) from runs where status = 'succeeded') as last_success,
  (select count(*) from runs where status = 'succeeded'
     and start_time >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') as successes_today_utc,
  (select count(*) from runs where status = 'failed') as failures_26h,
  (select count(*) from runs where end_time is null
     and start_time < now() - interval '15 minutes') as stalled_runs,
  case when not row_security_active('carelink_private.b_ai_order_budget'::regclass)
    then (select count(*) from carelink_private.b_ai_order_budget
          where scope_key <> 'global' and day_at < (now() at time zone 'UTC')::date - 1)
  end as overdue_accounts;

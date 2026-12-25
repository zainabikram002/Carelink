-- Disposable PostgreSQL regression for the 48-hour user-counter cleanup.
begin;
do $$
declare today date := (clock_timestamp() at time zone 'UTC')::date; removed integer;
begin
  assert not has_function_privilege('authenticated','carelink_private.b_ai_prune_order_budget()','EXECUTE');
  assert exists(select from cron.jobs where name='carelink-b-ai-budget-retention'
    and schedule='0 0 * * *'
    and command='select carelink_private.b_ai_prune_order_budget()');
  insert into carelink_private.b_ai_order_budget(scope_key,day_at,day_count,minute_at,minute_count)
    values
      ('global',today,7,clock_timestamp(),7),
      ('user:expired-demo',today-2,1,clock_timestamp()-interval '2 days',1),
      ('user:retained-demo',today-1,1,clock_timestamp()-interval '1 day',1);
  removed:=carelink_private.b_ai_prune_order_budget();
  assert removed=1, 'expected exactly the expired user counter to be removed';
  assert not exists(select from carelink_private.b_ai_order_budget where scope_key='user:expired-demo');
  assert exists(select from carelink_private.b_ai_order_budget where scope_key='user:retained-demo');
  assert exists(select from carelink_private.b_ai_order_budget where scope_key='global');
end $$;
rollback;

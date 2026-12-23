-- Service-only reservation and bounded retention for the disabled generic AI budget.
-- The Edge Function has already authenticated the caller; this routine independently
-- binds the service request to the caller's still-live CareLink Portal login.
drop function public.b_ai_reserve_order(text);

create function public.b_ai_reserve_order(p_user_id uuid,p_login_id uuid,p_task text)
returns boolean language plpgsql security definer
set search_path=pg_catalog,public,carelink_private,pg_temp set timezone='UTC' as $$
declare
  l carelink_private.logins;
  user_key text;
  now_minute timestamptz;
  now_day date;
  global_budget carelink_private.b_ai_order_budget;
  user_budget carelink_private.b_ai_order_budget;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'FORBIDDEN'; end if;
  select x.* into l from carelink_private.logins x
    join auth.sessions s on s.id=x.id and s.user_id=x.user_id
    where x.id=p_login_id and x.user_id=p_user_id and x.site='portal'
      and x.ended_at is null and x.expires_at>clock_timestamp()
      and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id)
    for share of x;
  if not found or l.role not in ('patient','doctor') then raise exception 'FORBIDDEN'; end if;
  if p_task is null or not (
    (l.role='patient' and p_task in ('patient_lab_explanation','patient_consultation_explanation','patient_medication_instructions'))
    or (l.role='doctor' and p_task in ('doctor_record_summary','doctor_lab_explanation'))
  ) then raise exception 'FORBIDDEN'; end if;

  perform pg_advisory_xact_lock(hashtextextended('carelink:generic-ai-budget:v1',0));
  -- Revalidate after waiting for the shared budget lock so a revoked, ended or
  -- expired login cannot reserve a slot using stale pre-lock state.
  select x.* into l from carelink_private.logins x
    join auth.sessions s on s.id=x.id and s.user_id=x.user_id
    where x.id=p_login_id and x.user_id=p_user_id and x.site='portal'
      and x.ended_at is null and x.expires_at>clock_timestamp()
      and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id)
    for share of x;
  if not found or l.role not in ('patient','doctor') then raise exception 'FORBIDDEN'; end if;
  if p_task is null or not (
    (l.role='patient' and p_task in ('patient_lab_explanation','patient_consultation_explanation','patient_medication_instructions'))
    or (l.role='doctor' and p_task in ('doctor_record_summary','doctor_lab_explanation'))
  ) then raise exception 'FORBIDDEN'; end if;

  now_minute:=date_trunc('minute',clock_timestamp()); now_day:=now_minute::date;
  user_key:='user:'||l.user_id::text;
  select * into global_budget from carelink_private.b_ai_order_budget where scope_key='global';
  select * into user_budget from carelink_private.b_ai_order_budget where scope_key=user_key;
  if (global_budget.day_at=now_day and global_budget.day_count>=250)
    or (global_budget.minute_at=now_minute and global_budget.minute_count>=30)
    or (user_budget.day_at=now_day and user_budget.day_count>=50)
    or (user_budget.minute_at=now_minute and user_budget.minute_count>=5) then return false; end if;
  insert into carelink_private.b_ai_order_budget as b(scope_key,day_at,day_count,minute_at,minute_count)
    values('global',now_day,1,now_minute,1),(user_key,now_day,1,now_minute,1)
    on conflict(scope_key) do update set day_at=excluded.day_at,minute_at=excluded.minute_at,
      day_count=case when b.day_at=excluded.day_at then b.day_count+1 else 1 end,
      minute_count=case when b.minute_at=excluded.minute_at then b.minute_count+1 else 1 end;
  return true;
end $$;
revoke all on function public.b_ai_reserve_order(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.b_ai_reserve_order(uuid,uuid,text) to service_role;

create function carelink_private.b_ai_prune_order_budget() returns integer
language plpgsql security definer
set search_path=pg_catalog,carelink_private,pg_temp set timezone='UTC' as $$
declare removed integer;
begin
  delete from carelink_private.b_ai_order_budget
    where scope_key<>'global' and day_at < (clock_timestamp() at time zone 'UTC')::date - 1;
  get diagnostics removed = row_count;
  return removed;
end $$;
revoke all on function carelink_private.b_ai_prune_order_budget() from public,anon,authenticated,service_role;

select cron.schedule('carelink-b-ai-budget-retention','0 0 * * *',
  'select carelink_private.b_ai_prune_order_budget()');

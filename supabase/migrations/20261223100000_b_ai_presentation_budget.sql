-- PROPOSED: generic AI presentation budget. No medical records or task history.
-- Promote to supabase/migrations only after A/B/C review and migration rehearsal.
create table carelink_private.b_ai_order_budget (
  scope_key text primary key,
  day_at date not null,
  day_count integer not null check(day_count between 0 and 250),
  minute_at timestamptz not null,
  minute_count integer not null check(minute_count between 0 and 30)
);
alter table carelink_private.b_ai_order_budget enable row level security;
revoke all on carelink_private.b_ai_order_budget from public,anon,authenticated,service_role;

create function public.b_ai_reserve_order(p_task text) returns boolean
language plpgsql security definer
set search_path=pg_catalog,public,carelink_private,pg_temp set timezone='UTC' as $$
declare l carelink_private.logins := carelink_private.require_login();
  user_key text; now_minute timestamptz; now_day date; global_budget carelink_private.b_ai_order_budget; user_budget carelink_private.b_ai_order_budget;
begin
  if l.site <> 'portal' or p_task is null or not (
     (l.role='patient' and p_task in ('patient_lab_explanation','patient_consultation_explanation','patient_medication_instructions'))
     or (l.role='doctor' and p_task in ('doctor_record_summary','doctor_lab_explanation'))) then raise exception 'FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended('carelink:generic-ai-budget:v1',0));
  l := carelink_private.require_login();
  if l.site <> 'portal' or not (
     (l.role='patient' and p_task in ('patient_lab_explanation','patient_consultation_explanation','patient_medication_instructions'))
     or (l.role='doctor' and p_task in ('doctor_record_summary','doctor_lab_explanation'))) then raise exception 'FORBIDDEN'; end if;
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
revoke all on function public.b_ai_reserve_order(text) from public,anon,authenticated,service_role;
grant execute on function public.b_ai_reserve_order(text) to authenticated;

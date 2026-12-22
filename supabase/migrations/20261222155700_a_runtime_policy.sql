begin;
-- No range is approved by this migration. Provisioning a settings row
-- alone cannot activate a runtime override.
create table carelink_private.a_runtime_policy_approvals (
  key text primary key,
  minimum integer not null check(minimum>=1),
  maximum integer not null check(maximum>=minimum),
  check (maximum<=case key when 'access_idle_minutes' then 15 when 'emergency_minutes' then 120
    when 'login_attempts' then 5 when 'evidence_mib' then 10 else 0 end)
);
alter table carelink_private.a_runtime_policy_approvals enable row level security;
revoke all on carelink_private.a_runtime_policy_approvals from public,anon,authenticated,service_role;

create function carelink_private.a_runtime_limit(p_key text) returns integer
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare
  cap integer:=case p_key when 'access_idle_minutes' then 15 when 'emergency_minutes' then 120
    when 'login_attempts' then 5 when 'evidence_mib' then 10 end;
  rule carelink_private.a_runtime_policy_approvals;
  stored jsonb;
begin
  if cap is null then raise exception 'VALIDATION_FAILED'; end if;
  select * into rule from carelink_private.a_runtime_policy_approvals where key=p_key;
  if not found then return cap; end if;
  select value into stored from public.platform_settings where key=p_key;
  if jsonb_typeof(stored) is distinct from 'number' or stored::text !~ '^[0-9]{1,3}$'
    or stored not between to_jsonb(rule.minimum) and to_jsonb(rule.maximum)
    then raise exception 'POLICY_UNAVAILABLE'; end if;
  return stored::text::integer;
end $$;
revoke all on function carelink_private.a_runtime_limit(text) from public,anon,authenticated,service_role;

-- Also check at write time, including a challenge prepared before approval.
create function carelink_private.a_guard_runtime_setting() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare rule carelink_private.a_runtime_policy_approvals;
begin
  select * into rule from carelink_private.a_runtime_policy_approvals where key=new.key;
  if found and (jsonb_typeof(new.value) is distinct from 'number' or new.value::text !~ '^[0-9]{1,3}$'
      or new.value not between to_jsonb(rule.minimum) and to_jsonb(rule.maximum))
    then raise exception 'VALIDATION_FAILED'; end if;
  -- Never revive an expired grant by increasing its idle window.
  if found and tg_op='UPDATE' and new.key='access_idle_minutes' and new.value>old.value
     and exists(select from public.access_sessions where ended_at is null)
    then raise exception 'INVALID_TRANSITION'; end if;
  return new;
end $$;
revoke all on function carelink_private.a_guard_runtime_setting() from public,anon,authenticated,service_role;
create trigger a_guard_runtime_setting before insert or update on public.platform_settings
  for each row execute function carelink_private.a_guard_runtime_setting();

create function public.a_doctor_evidence_limit_bytes() returns integer
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select carelink_private.a_runtime_limit('evidence_mib')*1048576
$$;
revoke all on function public.a_doctor_evidence_limit_bytes() from public,anon,authenticated;
grant execute on function public.a_doctor_evidence_limit_bytes() to service_role;

-- Replace only audited literals in the pinned definitions. Preserve ownership,
-- grants, security checks, login idle durations and failed-login time windows.
do $$
declare item record; definition text;
begin
  for item in select * from (values
    ('carelink_private.usable(public.access_sessions)'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('carelink_private.session_for_update(uuid)'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('carelink_private.a_reap_sessions()'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('public.a_emergency_state(uuid)'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('carelink_private.c_clinical_context(uuid,text)'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('public.c_clinical_context(uuid,text)'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('public.a_get_my_access_activity()'::regprocedure,'interval ''15 minutes''','make_interval(mins=>carelink_private.a_runtime_limit(''access_idle_minutes''))'),
    ('public.a_open_emergency(jsonb)'::regprocedure,'interval ''2 hours''','make_interval(mins=>carelink_private.a_runtime_limit(''emergency_minutes''))'),
    ('public.a_begin_login(text,text,public.user_role)'::regprocedure,'>= 5 then','>= carelink_private.a_runtime_limit(''login_attempts'') then'),
    ('public.a_finish_login(uuid,uuid,uuid)'::regprocedure,'>= 5 then','>= carelink_private.a_runtime_limit(''login_attempts'') then')
  ) as changes(target,needle,replacement) loop
    definition:=pg_get_functiondef(item.target);
    if array_length(string_to_array(definition,item.needle),1) is distinct from 2 then
      raise exception 'Unexpected policy consumer %',item.target;
    end if;
    execute replace(definition,item.needle,item.replacement);
  end loop;
end $$;
commit;

-- Correct 150100 without changing its role or service grants.
begin;

-- Numeric settings are independent of consent publications. Only approved,
-- provisioned keys are editable. No production defaults or activation here.
create function public.a_admin_get_operation_settings() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare l carelink_private.logins:=carelink_private.require_login('main_admin');
  rules jsonb;
begin
  if l.site<>'admin' then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key',r.key,'label',r.label,'unit',r.unit,
    'min',r.lo,'max',r.hi,'value',s.value) order by r.key),'[]'::jsonb)
    into rules from (values
      ('access_idle_minutes','Clinical access idle timeout','minutes',1,15),
      ('emergency_minutes','Emergency duration','minutes',1,120),
      ('evidence_mib','Evidence size','MiB',1,10),
      ('login_attempts','Login attempts per 15 minutes','attempts',1,5)
    ) r(key,label,unit,lo,hi) join public.platform_settings s on s.key=r.key
    where jsonb_typeof(s.value)='number' and s.value::text ~ '^[0-9]+$'
      and s.value between to_jsonb(r.lo) and to_jsonb(r.hi);
  return rules;
end $$;
revoke all on function public.a_admin_get_operation_settings() from public,anon,service_role;
grant execute on function public.a_admin_get_operation_settings() to authenticated;

create or replace function public.a_prepare_admin_operation(p_operation jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $$
declare
  l carelink_private.logins:=carelink_private.require_login('main_admin');
  kind text:=p_operation->>'kind';
  operation_id uuid;
  deadline timestamptz;
  rule jsonb;
  expected text;
  actual text;
  target uuid;
  organization_type text;
  flag public.security_flags;
begin
  if l.site<>'admin' or jsonb_typeof(p_operation) is distinct from 'object'
     or jsonb_typeof(p_operation->'reason') is distinct from 'string'
     or length(btrim(p_operation->>'reason'))<8 or length(p_operation->>'reason')>1000 then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  if kind='platform_setting' then
    select x into rule from jsonb_array_elements(public.a_admin_get_operation_settings()) x
      where x->>'key'=p_operation->>'key';
    if not found or p_operation-array['kind','key','expectedValue','value','reason']<>'{}'::jsonb
       or jsonb_typeof(p_operation->'value') is distinct from 'number'
       or (p_operation->>'value') !~ '^[0-9]+$'
       or (p_operation->'value') not between (rule->'min') and (rule->'max')
       or p_operation->'value'=rule->'value' then raise exception 'VALIDATION_FAILED'; end if;
    if p_operation->'expectedValue' is distinct from rule->'value' then raise exception 'INVALID_TRANSITION'; end if;
  elsif kind='organization_status' then
    if p_operation-array['kind','organizationType','organizationId','expectedStatus','status','reason']<>'{}'::jsonb
       or nullif(p_operation->>'organizationType','') is null
       or nullif(p_operation->>'status','') is null
       or p_operation->>'organizationType' not in ('hospital','laboratory')
       or p_operation->>'expectedStatus' not in ('active','suspended')
       or p_operation->>'status' not in ('active','suspended')
       or p_operation->>'status'=p_operation->>'expectedStatus' then
      raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
    target:=(p_operation->>'organizationId')::uuid; organization_type:=p_operation->>'organizationType';
    if organization_type='hospital' then
      select account_status::text into actual from public.hospitals where id=target for update;
    else
      select account_status::text into actual from public.laboratories where id=target for update;
    end if;
    if actual is null or actual is distinct from p_operation->>'expectedStatus' then
      raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
  elsif kind='policy_version' then
    if p_operation-array['kind','policyType','expectedVersion','version','contentSha256','reason']<>'{}'::jsonb
       or jsonb_typeof(p_operation->'contentSha256') is distinct from 'string'
       or jsonb_typeof(p_operation->'version') is distinct from 'string'
       or jsonb_typeof(p_operation->'policyType') is distinct from 'string'
       or not (p_operation ? 'expectedVersion')
       or p_operation->>'policyType' not in ('terms','privacy','emergency')
       or nullif(btrim(p_operation->>'version'),'') is null or length(p_operation->>'version')>64
       or p_operation->>'contentSha256' !~ '^[0-9a-f]{64}$' then
      raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
    select version into actual from carelink_private.a_enrollment_policy_versions
      where policy_type=p_operation->>'policyType' and is_current for update;
    expected:=p_operation->>'expectedVersion';
    if actual is distinct from expected then
      raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
    if actual is not distinct from p_operation->>'version' then
      raise exception using errcode='22023',message='INVALID_TRANSITION'; end if;
  elsif kind='investigation_close' then
    if p_operation-array['kind','flagId','expectedResolvedAt','reason']<>'{}'::jsonb
       or jsonb_typeof(p_operation->'expectedResolvedAt') is distinct from 'null' then
      raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
    target:=(p_operation->>'flagId')::uuid;
    select * into flag from public.security_flags where id=target and resolved_at is null for update;
    if not found then raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
  else
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  insert into carelink_private.a_admin_operation_challenges(user_id,login_id,operation,operation_hash,expires_at)
    values(l.user_id,l.id,p_operation,sha256(convert_to(p_operation::text,'UTF8')),
      clock_timestamp()+interval '5 minutes') returning id,expires_at into operation_id,deadline;
  return jsonb_build_object('operationId',operation_id,'expiresAt',
    to_char(deadline at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
exception when invalid_text_representation then
  raise exception using errcode='22023',message='VALIDATION_FAILED';
end $$;

create or replace function public.a_confirm_admin_operation(current_login uuid,fresh_login uuid,operation_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $$
declare
  challenge carelink_private.a_admin_operation_challenges%rowtype;
  current carelink_private.logins;
  fresh carelink_private.logins;
  kind text;
  target uuid;
  organization_type text;
  actual text;
  prior text;
  status text;
  v_policy_type text;
  v_policy_version text;
  v_policy_hash bytea;
  reason text;
  closed uuid;
  receipt jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode='42501',message='FORBIDDEN'; end if;
  select * into challenge from carelink_private.a_admin_operation_challenges
    where id=operation_id and consumed_at is null and expires_at>clock_timestamp() for update;
  if not found or challenge.operation_hash<>sha256(convert_to(challenge.operation::text,'UTF8')) then
    raise exception using errcode='42501',message='REAUTH_REQUIRED'; end if;
  select x.* into current from carelink_private.logins x where x.id=current_login and x.user_id=challenge.user_id
    and x.id=challenge.login_id and x.site='admin' and x.role='main_admin' and x.ended_at is null
    and x.expires_at>clock_timestamp() and exists(select from auth.sessions s
      where s.id=x.id and s.user_id=x.user_id)
      and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id) for update;
  if not found then raise exception using errcode='42501',message='ACCESS_EXPIRED'; end if;
  select x.* into fresh from carelink_private.logins x where x.id=fresh_login and x.user_id=challenge.user_id
    and x.id<>current_login and x.site='admin' and x.role='main_admin' and x.ended_at is null
    and x.expires_at>clock_timestamp() and x.created_at>challenge.created_at and x.created_at>clock_timestamp()-interval '2 minutes'
    and exists(select from auth.sessions s where s.id=x.id and s.user_id=x.user_id)
    and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id) for update;
  if not found then raise exception using errcode='42501',message='REAUTH_REQUIRED'; end if;

  kind:=challenge.operation->>'kind'; reason:=btrim(challenge.operation->>'reason');
  if challenge.expires_at<=clock_timestamp() then raise exception 'REAUTH_REQUIRED'; end if;
  if kind='platform_setting' then
    update public.platform_settings s set value=challenge.operation->'value',
      updated_by=challenge.user_id,updated_at=clock_timestamp()
      where s.key=challenge.operation->>'key' and s.value=challenge.operation->'expectedValue'
      returning s.id into target;
    if not found then raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
    receipt:=jsonb_build_object('key',challenge.operation->>'key','value',challenge.operation->'value');
    perform public.log_audit('platform_setting.changed','platform_setting',target,
      receipt||jsonb_build_object('previous',challenge.operation->'expectedValue'),challenge.user_id,'main_admin');
  elsif kind='organization_status' then
    organization_type:=challenge.operation->>'organizationType'; target:=(challenge.operation->>'organizationId')::uuid;
    prior:=challenge.operation->>'expectedStatus'; status:=challenge.operation->>'status';
    if organization_type='hospital' then
      select account_status::text into actual from public.hospitals where id=target for update;
      if actual is distinct from prior then raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
      update public.hospitals set account_status=status::public.account_status,updated_at=clock_timestamp() where id=target;
    else
      select account_status::text into actual from public.laboratories where id=target for update;
      if actual is distinct from prior then raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
      update public.laboratories set account_status=status::public.account_status,updated_at=clock_timestamp() where id=target;
    end if;
    if status='suspended' then
      for closed in update carelink_private.logins x set ended_at=clock_timestamp(),updated_at=clock_timestamp()
        where x.context_type=organization_type::public.context_type and x.context_id=target and x.ended_at is null
        returning x.id loop perform carelink_private.close_access(closed); end loop;
      for closed in update public.access_sessions x set ended_at=clock_timestamp(),updated_at=clock_timestamp()
        where x.context_type=organization_type::public.context_type and x.context_id=target and x.ended_at is null
        returning x.id loop perform public.log_audit('access.session_ended','access_session',closed); end loop;
    end if;
    insert into public.investigation_notes(entity_type,entity_id,author_user_id,note)
      values(organization_type,target,challenge.user_id,reason);
    perform public.log_audit('organization.status_changed',organization_type,target,
      jsonb_build_object('previous',prior,'status',status),challenge.user_id,'main_admin');
    receipt:=jsonb_build_object('organizationType',organization_type,'organizationId',target,'status',status);
  elsif kind='policy_version' then
    v_policy_type:=challenge.operation->>'policyType'; v_policy_version:=challenge.operation->>'version';
    v_policy_hash:=decode(challenge.operation->>'contentSha256','hex'); prior:=challenge.operation->>'expectedVersion';
    select p.version into actual from carelink_private.a_enrollment_policy_versions p
      where p.policy_type=v_policy_type and p.is_current for update;
    if actual is distinct from prior then raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
    update carelink_private.a_enrollment_policy_versions set is_current=false
      where policy_type=v_policy_type and is_current;
    insert into carelink_private.a_enrollment_policy_versions(policy_type,version,content_sha256,created_by)
      values(v_policy_type,v_policy_version,v_policy_hash,challenge.user_id);
    perform public.log_audit('policy.version_changed','platform_setting',null,
      jsonb_build_object('policyType',v_policy_type,'version',v_policy_version),challenge.user_id,'main_admin');
    receipt:=jsonb_build_object('policyType',v_policy_type,'version',v_policy_version);
  elsif kind='investigation_close' then
    target:=(challenge.operation->>'flagId')::uuid;
    update public.security_flags set resolved_at=clock_timestamp(),resolved_by=challenge.user_id,updated_at=clock_timestamp()
      where id=target and resolved_at is null returning security_flags.kind into actual;
    if not found then raise exception using errcode='40001',message='INVALID_TRANSITION'; end if;
    insert into public.investigation_notes(entity_type,entity_id,author_user_id,note)
      values('security_flag',target,challenge.user_id,reason);
    perform public.log_audit('security_flag.closed','security_flag',target,
      jsonb_build_object('kind',actual),challenge.user_id,'main_admin');
    receipt:=jsonb_build_object('flagId',target,'resolved',true);
  else raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  update carelink_private.logins set ended_at=clock_timestamp(),updated_at=clock_timestamp() where id=fresh.id;
  update carelink_private.a_admin_operation_challenges set consumed_at=clock_timestamp(),result=receipt where id=challenge.id;
  perform public.log_audit('auth.reauthenticated','admin_operation',challenge.id,
    jsonb_build_object('kind',kind),challenge.user_id,'main_admin');
  return jsonb_build_object('ok',true,'operationId',challenge.id,'result',receipt);
end $$;
commit;

-- Internal A/C bridge. B must still apply record-level visibility and ownership.
create function public.c_clinical_context(patient uuid, permission text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  l carelink_private.logins;
  s public.access_sessions;
  actor jsonb;
begin
  if $1 is null or $2 is null or $2 not in ('medications_read','clinical_write') then
    raise exception 'FORBIDDEN';
  end if;
  -- Keep the selected role/workplace fixed during the caller's transaction.
  perform 1 from carelink_private.logins where id=nullif(auth.jwt()->>'session_id','')::uuid
    and user_id=auth.uid() for share;
  l := carelink_private.require_login();
  actor := jsonb_build_object('userId',l.user_id,'role',l.role,'patientId',$1,'allowed',true);
  if l.role='patient' and $2='medications_read' and exists(
    select from public.patients p where p.id=$1 and p.user_id=l.user_id) then
    return actor;
  end if;
  if l.role<>'doctor' then raise exception 'FORBIDDEN'; end if;
  if l.context_id is null then raise exception 'NOT_VERIFIED'; end if;
  -- Emergency expansion permits reading only. Clinical mutations require an
  -- appointment session. P1 lookup has no write authorization in this migration.
  select a.* into s from public.access_sessions a
    where a.login_id=l.id and a.doctor_user_id=l.user_id and a.patient_id=$1
      and a.ended_at is null and a.scope in ('shared','private')
      and (a.type='appointment' or (a.type='emergency' and $2='medications_read'))
      and carelink_private.usable(a)
    order by (a.type='appointment') desc,a.started_at desc,a.id limit 1 for share;
  if not found or least(l.expires_at,s.expires_at,s.last_activity_at+interval '15 minutes')<=clock_timestamp()
    then raise exception 'NO_ACTIVE_SESSION'; end if;
  return actor || jsonb_build_object('workplaceId',l.context_id,'sessionId',s.id);
end $$;

-- Discard unrecognized payload fields, including free text and caller-supplied actors.
-- The override reason remains on C's restricted prescription row.
create function public.c_clinical_event(action text, payload jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  p uuid := ($2->>'patientId')::uuid;
  ctx jsonb;
  entity text;
  target uuid;
begin
  if $1 in ('prescription.active_list_read','prescription.safety_checked') then
    entity := 'patient';
    target := p;
  elsif $1 in ('prescription.created','prescription.override','prescription.stopped') then
    entity := 'prescription';
    target := ($2->>'prescriptionId')::uuid;
  elsif $1='report.reviewed' then
    entity := 'report_review';
    target := ($2->>'reviewRecordId')::uuid;
  else raise exception 'VALIDATION_FAILED'; end if;
  if target is null then raise exception 'VALIDATION_FAILED'; end if;
  ctx := public.c_clinical_context(p,case when $1='prescription.active_list_read'
    then 'medications_read' else 'clinical_write' end);
  perform public.log_audit($1,entity,target,jsonb_strip_nulls(jsonb_build_object(
    'sessionId',ctx->'sessionId','workplaceId',ctx->'workplaceId')));
end $$;
revoke all on function public.c_clinical_context(uuid,text),public.c_clinical_event(text,jsonb)
  from public,anon,authenticated,service_role;

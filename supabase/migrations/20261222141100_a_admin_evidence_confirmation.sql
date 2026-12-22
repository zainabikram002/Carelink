-- Confirm the same private evidence object is still eligible after Storage
-- signing and before the short-lived URL leaves the trusted Edge Function.
create function public.a_admin_confirm_doctor_evidence_path(
  p_verification_id uuid,p_kind text,p_expected_path text
) returns boolean
language plpgsql security definer
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('main_admin');
  evidence_path text;
begin
  if l.site<>'admin' or p_verification_id is null
    or p_kind not in ('licence','degree','photo')
    or p_expected_path is null
    or p_expected_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+[.](pdf|jpeg|jpg|png)$'
  then raise exception 'FORBIDDEN'; end if;

  select case p_kind
      when 'licence' then v.licence_path
      when 'degree' then v.degree_path
      when 'photo' then e.photo_path
    end into evidence_path
  from public.doctor_verifications v
  join public.doctors d on d.id=v.doctor_id
  left join carelink_private.doctor_evidence e on e.doctor_id=d.id
  where v.id=p_verification_id and v.status in ('pending','info_requested');

  if evidence_path is null or evidence_path is distinct from p_expected_path
    or evidence_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+[.](pdf|jpeg|jpg|png)$'
  then raise exception 'FORBIDDEN'; end if;

  perform public.log_audit('verification.evidence_delivery_confirmed','verification',
    p_verification_id,jsonb_build_object('kind',p_kind),l.user_id,l.role);
  return true;
end $$;

revoke all on function public.a_admin_confirm_doctor_evidence_path(uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.a_admin_confirm_doctor_evidence_path(uuid,text,text)
  to authenticated;

comment on function public.a_admin_confirm_doctor_evidence_path(uuid,text,text) is
  'Rechecks active Main Admin access and unchanged pending evidence after signing; returns no path.';

-- Review IDs refer to queue rows. Approval never provisions a user or grants an affiliation.
create function public.review_verification(kind text, id uuid, decision text, note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('main_admin');
  result public.verification_status := case $3 when 'approve' then 'approved'
    when 'reject' then 'rejected' when 'request_info' then 'info_requested' end;
  recipient uuid;
  org uuid;
  action text;
begin
  if result is null or $1 is null or $1 not in ('doctor','hospital','laboratory')
    or (result <> 'approved' and nullif(btrim($4),'') is null) then
    raise exception 'VALIDATION_FAILED';
  end if;
  action := 'verification.' || $1 || '_' || result::text;
  if $1='doctor' then
    update public.doctor_verifications v set status=result, reviewer_id=l.user_id,
      reviewed_at=clock_timestamp(),updated_at=clock_timestamp(),note=btrim($4)
      from public.doctors d where v.id=$2 and v.doctor_id=d.id and v.status='pending'
        and d.user_id<>l.user_id returning d.user_id into recipient;
    if not found then raise exception 'INVALID_TRANSITION'; end if;
    perform public.notify(recipient,action,'Professional verification updated',
      'Review the decision on your doctor profile.','verification',$2,action||'.'||$2);
  else
    update public.org_verifications v set status=result,reviewer_id=l.user_id,
      reviewed_at=clock_timestamp(),updated_at=clock_timestamp(),note=btrim($4)
      where v.id=$2 and v.status='pending' and (($1='hospital' and v.hospital_id is not null)
        or ($1='laboratory' and v.laboratory_id is not null))
      returning coalesce(v.hospital_id,v.laboratory_id) into org;
    if not found then raise exception 'INVALID_TRANSITION'; end if;
    if $1='hospital' then
      update public.hospitals h set verification_status=result,updated_at=clock_timestamp(),
        account_status=case when result='approved' and h.account_status='inactive'
          then 'active'::public.account_status else h.account_status end where h.id=org;
    else
      update public.laboratories b set verification_status=result,updated_at=clock_timestamp(),
        account_status=case when result='approved' and b.account_status='inactive'
          then 'active'::public.account_status else b.account_status end where b.id=org;
    end if;
  end if;
  perform public.log_audit(action,'verification',$2);
  return jsonb_build_object('id',$2,'status',result);
end $$;
revoke all on function public.review_verification(text,uuid,text,text) from public, anon, service_role;
grant execute on function public.review_verification(text,uuid,text,text) to authenticated;

-- Private evidence lives in a non-public bucket. Browser roles receive no
-- storage.objects policy; uploads and short signed URLs use trusted Edge code.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('a-doctor-evidence','a-doctor-evidence',false,10485760,
  array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public=false,file_size_limit=10485760,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

-- Resolve one file only for a current Main Admin in the Administration site.
-- The path is returned to the trusted Edge Function and is never sent to UI.
create function public.a_admin_doctor_evidence_path(p_verification_id uuid,p_kind text)
returns text language plpgsql security definer
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('main_admin');
  evidence_path text;
begin
  if l.site<>'admin' or p_verification_id is null or p_kind not in ('licence','degree','photo')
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
  if evidence_path is null or evidence_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+[.](pdf|jpeg|jpg|png)$'
    then raise exception 'FORBIDDEN'; end if;
  perform public.log_audit('verification.evidence_viewed','verification',p_verification_id,
    jsonb_build_object('kind',p_kind),l.user_id,l.role);
  return evidence_path;
end $$;
revoke all on function public.a_admin_doctor_evidence_path(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.a_admin_doctor_evidence_path(uuid,text) to authenticated;

comment on function public.a_admin_doctor_evidence_path(uuid,text) is
  'Main Admin only. Resolves one pending doctor evidence object and audits the access; never returns evidence content.';

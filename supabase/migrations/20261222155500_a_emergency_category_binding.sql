-- B reads must use the authenticated doctor's own live login, even inside
-- a definer routine. An appointment or an unattested category cannot qualify.
begin;
create or replace function carelink_private.a_emergency_category_allowed(
  p_session_id uuid,p_patient_id uuid,p_workplace_id uuid,p_category text
) returns boolean
language sql stable security definer set search_path=pg_catalog,public,carelink_private as $$
  select exists(
    select 1 from public.access_sessions s
    join public.emergency_access_logs e on e.session_id=s.id
    join carelink_private.logins l on l.id=s.login_id and l.user_id=s.doctor_user_id
    join public.profiles u on u.id=l.user_id and u.account_status='active'
    where s.type='emergency' and s.doctor_user_id=auth.uid()
      and l.id=nullif(auth.jwt()->>'session_id','')::uuid
      and s.id=p_session_id and s.patient_id=p_patient_id
      and s.context_type='hospital' and s.context_id=p_workplace_id
      and l.context_type='hospital' and l.context_id=p_workplace_id
      and l.role='doctor' and l.site='portal' and l.ended_at is null
      and carelink_private.usable(s) and carelink_private.allowed(l.user_id,l.site,l.role,l.context_type,l.context_id)
      and ((s.scope='shared' and p_category in ('consultation','diagnosis','prescription','lab','imaging','review'))
        or (s.scope='private' and e.private_reason is not null and p_category=s.private_category))
  )
$$;

create or replace function public.has_private_emergency_access(session_id uuid, patient_id uuid, category text)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select exists(select from public.access_sessions s
    where s.id=$1 and s.patient_id=$2 and s.scope='private' and s.private_category=$3
      and carelink_private.a_emergency_category_allowed(s.id,s.patient_id,s.context_id,$3))
$$;
commit;

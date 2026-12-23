-- REVIEW ONLY: one-time fictional intake, not a migration.
-- The coordinator and Module A/D owners must approve this alternative to the
-- currently missing organization submission interface before hosted execution.
-- Upload the two labelled demo declarations using Storage first; do not insert
-- storage.objects metadata. No account, role, gate, or approval is created here.
-- Set the three NULL review values only after the approvals are recorded.
begin;
do $demo_intake$
declare
  operator_id constant uuid := NULL;
  approved_by constant text := NULL;
  review_reference constant text := NULL;
  demo_bucket constant text := 'carelink-demo-org-evidence';
  hospital_id constant uuid := '00000000-0000-4000-8000-000100000001';
  laboratory_id constant uuid := '00000000-0000-4000-8000-000200000001';
  hospital_path constant text := 'city-general-demo.txt';
  laboratory_path constant text := 'city-general-laboratory-demo.txt';
  hospital_verification uuid;
  laboratory_verification uuid;
begin
  if current_user <> 'postgres' then
    raise exception 'DEMO_INTAKE_REQUIRES_DATABASE_OWNER';
  end if;
  if operator_id is null or nullif(btrim(approved_by),'') is null
    or nullif(btrim(review_reference),'') is null then
    raise exception 'DEMO_INTAKE_REVIEW_VALUES_REQUIRED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('carelink:demo-org-intake:v1',0));
  if not exists (
    select 1 from auth.users u
    join public.profiles p on p.id=u.id and p.account_status='active'
    join public.role_assignments r on r.user_id=p.id
    where u.id=operator_id and u.email_confirmed_at is not null and u.deleted_at is null
      and lower(btrim(u.email))=lower(btrim(p.email))
      and r.role='main_admin' and r.status='active'
      and r.context_type is null and r.context_id is null
  ) then raise exception 'DEMO_INTAKE_REQUIRES_CONFIRMED_MAIN_ADMIN'; end if;
  -- Fresh, fictional-only environment. Refuse existing data instead of merging,
  -- overwriting, or assigning rights to an existing organization or person.
  if (select count(*) from auth.users) <> 1
    or (select count(*) from public.profiles) <> 1
    or (select count(*) from public.role_assignments) <> 1
    or exists(select 1 from public.patients)
    or exists(select 1 from public.doctors)
    or exists(select 1 from public.hospitals)
    or exists(select 1 from public.laboratories)
    or exists(select 1 from public.org_verifications) then
    raise exception 'DEMO_INTAKE_REQUIRES_FRESH_PROJECT';
  end if;
  if not exists(select 1 from storage.buckets b where b.id=demo_bucket and not b.public) then
    raise exception 'DEMO_INTAKE_REQUIRES_PRIVATE_BUCKET';
  end if;
  if (select count(*) from storage.objects o where o.bucket_id=demo_bucket
      and o.name in(hospital_path,laboratory_path)
      and o.metadata->>'mimetype'='text/plain') <> 2 then
    raise exception 'DEMO_INTAKE_REQUIRES_UPLOADED_DECLARATIONS';
  end if;
  if (select count(*) from storage.objects o where o.bucket_id=demo_bucket) <> 2 then
    raise exception 'DEMO_INTAKE_REQUIRES_ONLY_TWO_DECLARATIONS';
  end if;
  insert into public.hospitals(id,name,verification_status,account_status)
    values(hospital_id,'City General (DEMO)','pending','inactive');
  insert into public.laboratories(id,name,verification_status,account_status)
    values(laboratory_id,'City General Laboratory (DEMO)','pending','inactive');
  insert into public.org_verifications(hospital_id,status,document_path)
    values(hospital_id,'pending',demo_bucket||'/'||hospital_path)
    returning id into hospital_verification;
  insert into public.org_verifications(laboratory_id,status,document_path)
    values(laboratory_id,'pending',demo_bucket||'/'||laboratory_path)
    returning id into laboratory_verification;
  perform public.log_audit('organization.demo_submitted','verification',hospital_verification,
    jsonb_build_object('demoOnly',true,'organizationType','hospital','operatorId',operator_id,
      'approvedBy',approved_by,'reviewReference',review_reference),operator_id,'main_admin');
  perform public.log_audit('organization.demo_submitted','verification',laboratory_verification,
    jsonb_build_object('demoOnly',true,'organizationType','laboratory','operatorId',operator_id,
      'approvedBy',approved_by,'reviewReference',review_reference),operator_id,'main_admin');
  if (select count(*) from public.audit_logs where action='organization.demo_submitted'
      and actor_user_id=operator_id and actor_role='main_admin'
      and metadata @> '{"demoOnly":true}'::jsonb) <> 2 then
    raise exception 'DEMO_INTAKE_AUDIT_ACTOR_FAILED';
  end if;
  if (select count(*) from public.hospitals where verification_status='pending' and account_status='inactive')<>1
    or (select count(*) from public.laboratories where verification_status='pending' and account_status='inactive')<>1
    or (select count(*) from public.org_verifications where status='pending')<>2 then
    raise exception 'DEMO_INTAKE_POSTCONDITION_FAILED';
  end if;
end;
$demo_intake$;
commit;

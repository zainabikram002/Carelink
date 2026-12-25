-- Disposable PostgreSQL regression for 156100/156200; rollback all fixtures.
begin;
do $b_minimal_receipt$
declare
  v_owner uuid:=gen_random_uuid();
  v_legacy_owner uuid:=gen_random_uuid();
  v_policy_owner uuid:=gen_random_uuid();
  v_request uuid:=gen_random_uuid();
  v_identity bytea:=decode(repeat('a',64),'hex');
  v_fingerprint bytea:=decode(repeat('b',64),'hex');
  v_versions jsonb:='{"terms":"receipt-v1","privacy":"receipt-v1","emergency":"receipt-v1"}';
  v_registration jsonb:=jsonb_build_object(
    'fullName','Synthetic Receipt Patient','dateOfBirth','1985-03-04',
    'gender','other','identityType','cnic','phone','+923000000071',
    'email','receipt-patient@carelink.invalid','address','Synthetic address',
    'emergencyContact',jsonb_build_object('name','Synthetic Contact','relation','Sibling','phone','+923000000072'));
  v_receipt jsonb;
  v_legacy_id text:='CL-ABCDEF123456';
begin
  assert not exists(select from information_schema.columns
    where table_schema='carelink_private' and table_name='b_patient_enrollment_requests'
      and column_name in ('registration','consent_versions')), 'duplicate payloads were not removed';
  assert not has_table_privilege('authenticated','carelink_private.b_patient_enrollment_requests','SELECT');
  assert not has_table_privilege('anon','carelink_private.b_patient_enrollment_requests','SELECT');
  assert not has_table_privilege('service_role','carelink_private.b_patient_enrollment_requests','SELECT');
  assert not has_function_privilege('authenticated','carelink_private.b_generate_carelink_id()','EXECUTE');

  insert into auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at) values
    (v_owner,'receipt-patient@carelink.invalid',now(),'+923000000071',now()),
    (v_legacy_owner,'receipt-legacy@carelink.invalid',now(),'+923000000073',now()),
    (v_policy_owner,'receipt-policy@carelink.invalid',now(),'+923000000074',now());
  insert into public.profiles(id,full_name,email) values
    (v_legacy_owner,'Synthetic Legacy','receipt-legacy@carelink.invalid'),
    (v_policy_owner,'Synthetic Publisher','receipt-policy@carelink.invalid');
  insert into public.patients(user_id,carelink_id,identity_hash) values
    (v_legacy_owner,v_legacy_id,sha256(convert_to('synthetic legacy identity','UTF8')));
  update carelink_private.a_enrollment_policy_versions set is_current=false where is_current;
  insert into carelink_private.a_enrollment_policy_versions(policy_type,version,content_sha256,created_by)
    select kind,'receipt-v1',sha256(convert_to(kind,'UTF8')),v_policy_owner
      from unnest(array['terms','privacy','emergency']) kind;

  v_receipt:=public.b_complete_patient_registration(v_owner,v_request,v_identity,'v1',v_fingerprint,v_registration,v_versions);
  assert v_receipt->>'carelinkId' ~ '^CL-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$';
  assert (select p.carelink_id=v_receipt->>'carelinkId' from public.patients p where p.user_id=v_owner),
    'initial receipt must match the persisted ID';
  assert (select p.carelink_id=v_legacy_id from public.patients p where p.user_id=v_legacy_owner),
    'existing IDs must remain unchanged';
  assert public.b_complete_patient_registration(v_owner,v_request,v_identity,'v1',v_fingerprint,v_registration,v_versions)=v_receipt,
    'exact retry must return both original IDs';
  assert (select count(*)=1 from carelink_private.b_patient_enrollment_requests r
    where r.owner_id=v_owner and r.request_id=v_request and r.request_fingerprint=v_fingerprint
      and octet_length(r.comparison_digest)=32
      and r.patient_id=(v_receipt->>'patientId')::uuid);
  assert (select count(*)=3 from public.consents c where c.user_id=v_owner and c.version='receipt-v1');
  assert (select count(*)=1 from public.role_assignments r where r.user_id=v_owner and r.role='patient' and r.status='active');
  assert (select count(*)=1 from public.audit_logs a where a.entity_id=(v_receipt->>'patientId')::uuid and a.action='patient.registered');
  begin
    -- The trusted A boundary supplies a new HMAC for changed normalized input.
    perform public.b_complete_patient_registration(v_owner,v_request,v_identity,'v1',
      decode(repeat('c',64),'hex'),v_registration||jsonb_build_object('address','Different synthetic address'),v_versions);
    raise exception 'changed fingerprint accepted';
  exception when sqlstate '22023' then assert sqlerrm='IDEMPOTENCY_CONFLICT'; end;
  begin
    perform public.b_complete_patient_registration(v_owner,v_request,v_identity,'v1',
      v_fingerprint,v_registration||jsonb_build_object('address','Changed with reused MAC'),v_versions);
    raise exception 'changed registration with reused MAC accepted';
  exception when sqlstate '22023' then assert sqlerrm='IDEMPOTENCY_CONFLICT'; end;
end;
$b_minimal_receipt$;
rollback;

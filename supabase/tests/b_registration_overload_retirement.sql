-- Verify the obsolete registration overload is gone and the active transaction is unchanged.
begin;
do $b_registration_overload_retirement$
declare
  active_oid oid:=to_regprocedure('public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)');
begin
  assert active_oid is not null, 'active seven-argument registration function is missing';
  assert to_regprocedure('public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)') is null,
    'obsolete four-argument registration function remains';
  assert (select count(*)=1 from pg_proc p
    where p.pronamespace='public'::regnamespace and p.proname='b_complete_patient_registration'),
    'unexpected registration overload remains';
  assert (select p.proargnames=array[
    'p_owner_id','p_request_id','p_identity_hash','p_identity_hash_version',
    'p_request_fingerprint','p_registration','p_consent_versions']::text[]
    and p.pronargs=7 and oidvectortypes(p.proargtypes)='uuid, uuid, bytea, text, bytea, jsonb, jsonb'
    and p.prosecdef
    from pg_proc p where p.oid=active_oid),
    'active seven-argument function signature or security-definer setting changed';
  assert has_function_privilege('service_role',active_oid,'EXECUTE'),
    'service_role lost active registration execution';
  assert not has_function_privilege('anon',active_oid,'EXECUTE'),
    'anon can execute active registration';
  assert not has_function_privilege('authenticated',active_oid,'EXECUTE'),
    'authenticated can execute active registration';
end;
$b_registration_overload_retirement$;
rollback;

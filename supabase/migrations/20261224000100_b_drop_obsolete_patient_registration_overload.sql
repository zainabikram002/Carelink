-- Retire only the superseded four-argument registration RPC.
-- The active, confirmed-Auth seven-argument transaction remains unchanged.
begin;

do $b_registration_overload_guard$
begin
  if to_regprocedure('public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)') is null then
    raise exception 'Active seven-argument patient registration function is missing';
  end if;
end;
$b_registration_overload_guard$;

drop function if exists public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb);

commit;

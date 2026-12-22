-- Proposed Module C P0 integration, after the reviewed A/B bridges and C drafts.
-- Exact-grant binding for the appointment chart; no new clinical record store.
-- Existing PRD RPCs remain unchanged for their other consumers.
begin;

create function public.c_appointment_clinical_action(
  patient_id uuid, session_id uuid, action text, payload jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare
  scope jsonb;
  write_scope jsonb;
  target jsonb;
  result jsonb;
  record_id uuid;
begin
  if action is null or action not in ('consultation','diagnosis','report_review','active_medications')
    or jsonb_typeof(payload) is distinct from 'object' then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;

  -- A's existing bridge derives and locks the selected appointment context.
  -- Fail if the chart's exact grant is no longer the authoritative one.
  scope := public.c_patient_read_scope(patient_id,session_id,'chart_read');
  write_scope := public.c_clinical_context(patient_id,'clinical_write');
  if write_scope->>'sessionId' is distinct from session_id::text
    or write_scope->>'workplaceId' is distinct from scope->>'workplaceId'
    or write_scope->>'userId' is distinct from scope->>'userId'
    or write_scope->>'patientId' is distinct from patient_id::text
    or write_scope->>'role' is distinct from 'doctor'
    or write_scope->>'allowed' is distinct from 'true' then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;

  if action in ('consultation','diagnosis') then
    -- Only trusted server context reaches the B-owned record writer.
    -- Its payload, source, visibility, version and audit rules stay authoritative.
    record_id := public.c_clinical_write_record(patient_id,action,payload,
      jsonb_build_object('allowed',true,'role','doctor','userId',scope->'userId',
        'patientId',patient_id,'sessionId',session_id,'workplaceId',scope->'workplaceId'));
    if record_id is null then raise exception 'RECORD_NOT_CONFIRMED'; end if;
    result := jsonb_build_object('id',record_id);
  elsif action='report_review' then
    if payload-array['recordId','remarks']<>'{}'::jsonb
      or jsonb_typeof(payload->'recordId') is distinct from 'string'
      or jsonb_typeof(payload->'remarks') is distinct from 'string' then
      raise exception using errcode='22023',message='VALIDATION_FAILED';
    end if;
    record_id := (payload->>'recordId')::uuid;
    target := public.c_clinical_report_target(record_id);
    if target->>'eligible' is distinct from 'true'
      or target->>'patientId' is distinct from patient_id::text then
      raise exception using errcode='42501',message='FORBIDDEN';
    end if;
    result := public.create_report_review(record_id,payload->>'remarks');
  else
    if payload<>'{}'::jsonb then raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
    result := public.get_active_medications(patient_id);
  end if;

  -- Recheck inside the same transaction; expiry or loss of authorization
  -- before completion must not return content or commit a new record.
  perform public.c_patient_read_scope(patient_id,session_id,'chart_read');
  return result;
exception when invalid_text_representation then
  raise exception using errcode='22023',message='VALIDATION_FAILED';
end $$;

revoke all on function public.c_appointment_clinical_action(uuid,uuid,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.c_appointment_clinical_action(uuid,uuid,text,jsonb) to authenticated;
commit;

-- Keep correction reasons required at the database boundary as well as in the UI.
create or replace function public.b_quarantine_my_record(p_id uuid, p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id();
begin
  if nullif(btrim(p_reason),'') is null or length(btrim(p_reason)) < 3 or length(btrim(p_reason)) > 500 then
    raise exception using errcode = '22023', message = 'REASON_REQUIRED';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  update public.b_medical_records set status = 'quarantined', updated_at = now()
    where id = p_id and patient_id = v_patient and status = 'active';
  if not found then raise exception using errcode = '42501', message = 'RECORD_NOT_FOUND_OR_FORBIDDEN'; end if;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.record_quarantine', 'medical_record', p_id,
      jsonb_build_object('reason',left(btrim(p_reason),500));
end;
$$;
revoke all on function public.b_quarantine_my_record(uuid,text) from public, anon;
grant execute on function public.b_quarantine_my_record(uuid,text) to authenticated;

create or replace function public.b_submit_my_correction_request(p_record_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_patient uuid := public.b_my_patient_id();
  v_id uuid;
  v_reason text := nullif(btrim(p_payload->>'reason'), '');
begin
  if jsonb_typeof(p_payload) <> 'object' or v_reason is null
     or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'REASON_REQUIRED';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  -- Serialize requests for this record so repeated submissions reuse the
  -- existing pending request instead of creating duplicate review work.
  perform pg_advisory_xact_lock(hashtextextended(p_record_id::text, 0));
  select c.id into v_id
    from public.b_correction_requests c
    join public.b_medical_records r on r.id = c.record_id
    where c.record_id = p_record_id and c.requested_by = auth.uid()
      and c.status = 'pending' and r.patient_id = v_patient and r.status = 'active'
    order by c.created_at desc, c.id
    limit 1;
  if v_id is not null then
    return jsonb_build_object('id',v_id,'status','pending','existing',true);
  end if;
  insert into public.b_correction_requests(record_id, requested_by, payload)
    select r.id, auth.uid(), p_payload from public.b_medical_records r
      where r.id = p_record_id and r.patient_id = v_patient and r.status = 'active'
    returning id into v_id;
  if v_id is null then raise exception using errcode = '42501', message = 'RECORD_NOT_FOUND_OR_FORBIDDEN'; end if;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.correction_request', 'correction_request', v_id,
      jsonb_build_object('record_id',p_record_id);
  return jsonb_build_object('id',v_id,'status','pending','existing',false);
end;
$$;

revoke all on function public.b_submit_my_correction_request(uuid,jsonb) from public, anon;
grant execute on function public.b_submit_my_correction_request(uuid,jsonb) to authenticated;

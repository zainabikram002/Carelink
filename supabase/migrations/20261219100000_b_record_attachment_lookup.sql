-- B-owned, patient-scoped lookup for attachment IDs belonging to a timeline record.
-- Object paths remain private and are never returned to the client.
create or replace function public.b_list_my_record_attachments(p_record_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_patient_id uuid := public.b_my_patient_id();
  v_attachments jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id,
      'mimeType', a.file_mime,
      'fileBytes', a.file_bytes
    ) order by a.created_at, a.id), '[]'::jsonb)
  into v_attachments
  from public.b_record_attachments a
  join public.b_medical_records r on r.id = a.record_id
  where r.id = p_record_id
    and r.patient_id = v_patient_id
    and r.status = 'active';

  return v_attachments;
end;
$$;

revoke all on function public.b_list_my_record_attachments(uuid) from public, anon;
grant execute on function public.b_list_my_record_attachments(uuid) to authenticated;

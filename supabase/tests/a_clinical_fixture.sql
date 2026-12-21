-- Local integration only. Simulate a single synthetic allergy and acknowledgement
-- of a write. There is no real record store. Reads and reviews fail closed.
create function public.c_doctor_shared_details(uuid,uuid,uuid) returns jsonb language sql as $$ select '[]'::jsonb $$;
revoke all on function public.c_doctor_shared_details(uuid,uuid,uuid) from public,anon,authenticated,service_role;
create function public.c_demo_allergy_tags(p uuid) returns jsonb language sql stable as $$
  select case when p='10000000-0000-4000-8000-000000000041'::uuid
    then '["demo-penicillin-allergy"]'::jsonb end
$$;
create function public.c_clinical_write_record(uuid,text,jsonb,jsonb) returns uuid language sql as $$
  select gen_random_uuid()
$$;
create function public.c_clinical_visible_record(uuid) returns boolean language sql as $$ select false $$;
create function public.c_clinical_stop_record(uuid,text) returns void language plpgsql as $$
begin raise exception 'Missing B record service'; end $$;
create function public.c_clinical_report_target(uuid) returns jsonb language sql as $$ select null::jsonb $$;
create function public.c_clinical_mark_reviewed(uuid,uuid) returns void language plpgsql as $$
begin raise exception 'Missing B record service'; end $$;
revoke all on function public.c_demo_allergy_tags(uuid),public.c_clinical_write_record(uuid,text,jsonb,jsonb),
  public.c_clinical_visible_record(uuid),public.c_clinical_stop_record(uuid,text),
  public.c_clinical_report_target(uuid),public.c_clinical_mark_reviewed(uuid,uuid)
  from public,anon,authenticated,service_role;

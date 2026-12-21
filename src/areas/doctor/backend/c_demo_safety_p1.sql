-- Optional demo P1 migration. Apply after c_clinical.sql only when P0 gate passes.
-- The pair catalog is INVENTED and contains no claims about real medication interactions.
begin;
insert into public.formulary(drug_key,label,demo_class) values
 ('sample-a','Fictional sample A','fictional-class-0'),
 ('sample-b','Fictional sample B','fictional-class-0'),
 ('sample-c','Fictional sample C','fictional-class-1'),
 ('sample-d','Fictional sample D','fictional-class-1'),
 ('sample-e','Fictional sample E','fictional-class-2'),
 ('sample-f','Fictional sample F','fictional-class-2'),
 ('sample-g','Fictional sample G','fictional-class-3'),
 ('sample-h','Fictional sample H','fictional-class-3'),
 ('sample-i','Fictional sample I','fictional-class-4'),
 ('sample-j','Fictional sample J','fictional-class-4');
create table public.c_demo_interactions (
 drug_a text references public.formulary(drug_key),
 drug_b text references public.formulary(drug_key),
 primary key(drug_a,drug_b), check(drug_a<drug_b)
);
alter table public.c_demo_interactions enable row level security;
revoke all on public.c_demo_interactions from public,anon,authenticated;
insert into public.c_demo_interactions values
 ('sample-a','sample-b'),
 ('sample-a','sample-c'),
 ('sample-a','sample-d'),
 ('sample-a','sample-e'),
 ('sample-b','sample-c'),
 ('sample-b','sample-f'),
 ('sample-b','sample-g'),
 ('sample-c','sample-h'),
 ('sample-c','sample-i'),
 ('sample-d','sample-e'),
 ('sample-d','sample-j'),
 ('sample-e','sample-f'),
 ('sample-f','sample-g'),
 ('sample-g','sample-h'),
 ('sample-i','sample-j');
create or replace function public.c_sample_warnings(p uuid, drug_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare tags jsonb; sample_class text; warnings jsonb := '[]'::jsonb;
begin
  -- Null means no approved fictional patient/demo deployment; fail closed.
  tags := public.c_demo_allergy_tags(p);
  if tags is null or jsonb_typeof(tags)<>'array' then raise exception 'DEMO_ONLY'; end if;
  select f.demo_class into sample_class from public.formulary f where f.drug_key=$2;
  if not found then raise exception 'VALIDATION_FAILED'; end if;
  if tags ? 'demo-penicillin-allergy' and sample_class='demo-penicillin-class' then
    warnings := warnings || jsonb_build_array(jsonb_build_object('code','DEMO_ALLERGY_MATCH','severity','severe',
      'message','Fictional demo allergy match. Review the sample warning before continuing.'));
  end if;
  -- Do not expose the existence of any hidden/private or stopped record.
  if exists(select 1 from public.prescriptions r join public.formulary f on f.id=r.drug_id
    where r.patient_id=$1 and r.status='active' and f.demo_class=sample_class
      and coalesce(public.c_clinical_visible_record(r.record_id),false)) then
    warnings := warnings || jsonb_build_array(jsonb_build_object('code','DEMO_DUPLICATE_THERAPY','severity','severe',
      'message','Fictional sample duplicate medication or class. This is not clinical guidance.'));
  end if;
  if exists(select 1 from public.prescriptions r join public.formulary f on f.id=r.drug_id
    join public.c_demo_interactions i on (i.drug_a=$2 and i.drug_b=f.drug_key) or (i.drug_b=$2 and i.drug_a=f.drug_key)
    where r.patient_id=$1 and r.status='active' and coalesce(public.c_clinical_visible_record(r.record_id),false)) then
    warnings := warnings || jsonb_build_array(jsonb_build_object('code','DEMO_INTERACTION','severity','severe',
      'message','Invented interaction between fictional sample medications. This is not clinical guidance.'));
  end if;
  return warnings;
end $$;
revoke all on function public.c_sample_warnings(uuid,text) from public,anon,authenticated;
commit;

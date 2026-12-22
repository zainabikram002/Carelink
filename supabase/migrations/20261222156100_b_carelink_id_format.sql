-- Correct IDs only on new B registrations; existing IDs are never rewritten.
begin;
create function carelink_private.b_generate_carelink_id() returns text
language plpgsql volatile security definer
set search_path=pg_catalog,public,carelink_private
as $$
declare
  alphabet constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
  bytes bytea;
  attempt integer;
  i integer;
begin
  perform pg_advisory_xact_lock(39156100);
  for attempt in 1..64 loop
    bytes:=gen_random_bytes(8);
    candidate:='CL-';
    for i in 0..7 loop
      candidate:=candidate||substr(alphabet,(get_byte(bytes,i)&31)+1,1);
      if i=3 then candidate:=candidate||'-'; end if;
    end loop;
    if not exists(select from public.patients p where p.carelink_id=candidate) then
      return candidate;
    end if;
  end loop;
  raise exception using errcode='23505',message='CARELINK_ID_COLLISION_RETRY_EXHAUSTED';
end $$;
revoke all on function carelink_private.b_generate_carelink_id() from public,anon,authenticated,service_role;

create function carelink_private.b_set_new_carelink_id() returns trigger
language plpgsql security definer
set search_path=pg_catalog,public,carelink_private
as $$
begin
  if new.carelink_id ~ '^CL-[0-9A-F]{12}$' then
    new.carelink_id:=carelink_private.b_generate_carelink_id();
  end if;
  return new;
end $$;
revoke all on function carelink_private.b_set_new_carelink_id() from public,anon,authenticated,service_role;
create trigger b_carelink_id_format before insert on public.patients
  for each row execute function carelink_private.b_set_new_carelink_id();
commit;

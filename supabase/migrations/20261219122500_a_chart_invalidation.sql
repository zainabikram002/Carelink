-- Only opaque invalidation markers go to Realtime. Clinical reads still use C's scoped RPCs.
begin;
alter table public.access_sessions add column chart_signal_id uuid not null default gen_random_uuid() unique;
create table public.a_chart_signal (
  id uuid primary key,
  revision uuid not null default gen_random_uuid()
);
alter table public.a_chart_signal enable row level security;
revoke all on public.a_chart_signal from public,anon,authenticated,service_role;
grant select on public.a_chart_signal to authenticated;

-- Allow a final refresh signal after session closure, only to the same still-valid
-- doctor login at the original workplace. This does not authorize any chart data.
create function carelink_private.can_receive_chart_signal(signal uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select exists (
    select from public.access_sessions s
    join carelink_private.active_login() l on l.id=s.login_id and l.user_id=s.doctor_user_id
    where s.chart_signal_id=signal and s.type='appointment'
      and l.role='doctor' and l.site='portal'
      and l.context_type=s.context_type and l.context_id=s.context_id
      and (carelink_private.usable(s) or s.ended_at > statement_timestamp() - interval '30 seconds')
  )
$$;
revoke all on function carelink_private.can_receive_chart_signal(uuid) from public,anon,authenticated,service_role;
grant execute on function carelink_private.can_receive_chart_signal(uuid) to authenticated;
create policy a_doctor_chart_signal on public.a_chart_signal for select to authenticated
  using (carelink_private.can_receive_chart_signal(id));

-- A missed event must not leave an old chart visible until the next full read.
-- Only return an opaque version to the current doctor. A closed grant, including
-- one still eligible for the final notification, cannot renew the display.
-- No clinical reads, activity renewal, or patient/record identifiers here.
create function public.a_chart_revision(p_session_id uuid) returns jsonb
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select jsonb_build_object('id',s.chart_signal_id,'revision',coalesce(m.revision,s.chart_signal_id))
  from public.access_sessions s
  join carelink_private.active_login() l on l.id=s.login_id and l.user_id=s.doctor_user_id
  left join public.a_chart_signal m on m.id=s.chart_signal_id
  where s.id=p_session_id and s.type='appointment' and s.scope='shared'
    and s.appointment_id is not null and l.site='portal' and l.role='doctor'
    and carelink_private.usable(s)
$$;
revoke all on function public.a_chart_revision(uuid) from public,anon,authenticated,service_role;
grant execute on function public.a_chart_revision(uuid) to authenticated;

-- A's audit insert and the originating operation commit or roll back together.
-- No access to B's tables, record IDs, reasons or clinical payloads is needed.
create function carelink_private.signal_chart_change() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if new.action='access.session_ended' then
    insert into public.a_chart_signal(id)
      select chart_signal_id from public.access_sessions where id=new.entity_id and type='appointment'
    on conflict(id) do update set revision=gen_random_uuid();
  elsif new.actor_role='patient' then
    insert into public.a_chart_signal(id)
      select s.chart_signal_id from public.access_sessions s
      join public.patients p on p.id=s.patient_id
      where p.user_id=new.actor_user_id and s.type='appointment' and s.ended_at is null
        and s.expires_at>statement_timestamp()
    on conflict(id) do update set revision=gen_random_uuid();
  end if;
  return null;
end $$;
revoke all on function carelink_private.signal_chart_change() from public,anon,authenticated,service_role;
create trigger a_chart_change after insert on public.audit_logs
  for each row when (new.action in ('patient.record_visibility','patient.record_quarantine','access.session_ended'))
  execute function carelink_private.signal_chart_change();

do $$ begin
  if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables)
    and not exists(select from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='a_chart_signal') then
    alter publication supabase_realtime add table public.a_chart_signal;
  end if;
end $$;
commit;

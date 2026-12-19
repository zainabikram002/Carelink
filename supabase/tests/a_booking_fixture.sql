-- Disposable PostgreSQL only. This stand-in supplies the single synthetic provider
-- from a_security.sql while C's profile and provider directory are under review.
create function public.c_bookable_providers() returns jsonb language sql stable as $$
  select '[{"doctorId":"10000000-0000-4000-8000-000000000033","approved":true,"active":true,
    "name":"Test doctor","specialty":"Test","location":{"kind":"hospital","name":"Test City",
    "id":"10000000-0000-4000-8000-000000000030"}}]'::jsonb
$$;
revoke all on function public.c_bookable_providers() from public,anon,authenticated,service_role;

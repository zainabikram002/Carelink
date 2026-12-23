-- Run between the two AI migrations, before the old signature is dropped.
do $$
declare api_role text;
begin
  foreach api_role in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(api_role,'public.b_ai_reserve_order(text)','EXECUTE') then
      raise exception 'Intermediate reservation RPC exposed to %', api_role;
    end if;
  end loop;
end $$;

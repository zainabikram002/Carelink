-- Local integration preflight. A2 supplies the actual provider directory.
do $$
begin
  assert to_regprocedure('public.c_bookable_providers()') is not null;
  assert not has_function_privilege('authenticated','public.c_bookable_providers()','execute');
  assert not has_function_privilege('anon','public.c_bookable_providers()','execute');
end $$;

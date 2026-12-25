-- Forward-only cleanup after secure attachment signing. Preserve all earlier
-- migrations and remove the obsolete caller-executable audit-only RPC.
begin;

do $require_secure_signing$
begin
  if to_regprocedure('public.b_confirm_my_attachment_download(uuid)') is null
     or to_regprocedure('public.b_log_my_attachment_url_issued(uuid)') is null then
    raise exception 'Secure attachment confirmation migration is required first';
  end if;
end;
$require_secure_signing$;

revoke all on function public.b_log_my_attachment_url_issued(uuid)
  from public,anon,authenticated,service_role;

commit;

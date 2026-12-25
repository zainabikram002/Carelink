-- Publish the reviewed email-only doctor verification consent without deleting history.
-- Hash is over the exact UTF-8 bytes in docs/review/doctor-consent/demo-doctor-verification-v1.txt.
begin;

do $$
declare
  policy_version constant text := 'demo-doctor-verification-v1';
  policy_digest constant bytea := decode('0d253f6ee2ccbf02c9ff0c04f48b3d685f1f9cbd27d42deaa798a38fb5c65b7e', 'hex');
begin
  update carelink_private.a_doctor_policy
     set is_current = false
   where is_current and version <> policy_version;

  insert into carelink_private.a_doctor_policy(version, content_sha256, is_current)
  values (policy_version, policy_digest, true)
  on conflict (version) do update
    set is_current = true
    where carelink_private.a_doctor_policy.content_sha256 = excluded.content_sha256;

  if not found then
    raise exception 'Doctor policy version exists with a different SHA-256' using errcode = '23514';
  end if;
end $$;

commit;

begin;
do $$
declare command_text text; result bigint;
begin
  assert not has_function_privilege('authenticated','carelink_private.dispatch_session_reaper()','EXECUTE');
  select command into strict command_text from cron.jobs where name='carelink-a-session-reaper' and schedule='*/5 * * * *';
  assert position('local-fake-token' in command_text)=0;
  execute command_text into result;
  assert result=42;
  update vault.decrypted_secrets set decrypted_secret='https://example.invalid' where name='carelink_project_url';
  begin
    perform carelink_private.dispatch_session_reaper();
    raise exception 'Dispatched to unexpected domain';
  exception when raise_exception then assert sqlerrm='Missing or invalid reaper configuration',sqlerrm; end;
end $$;
rollback;

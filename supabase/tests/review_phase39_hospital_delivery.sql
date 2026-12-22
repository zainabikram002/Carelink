begin;
do $test$
begin
  assert not exists(select from pg_trigger where tgname in (
    'a_booking_hospital_notifications','a_emergency_hospital_notifications'));
  assert exists(select from pg_trigger where tgname='c_deliver_hospital_booking_update' and tgenabled='O');
  assert not has_table_privilege('authenticated','carelink_private.c_hospital_booking_updates','SELECT');
end
$test$;
rollback;

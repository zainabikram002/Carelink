-- Publish the email-only doctor verification consent supplied for review.
-- Hash is over the exact UTF-8 bytes in docs/review/doctor-consent/demo-doctor-verification-v1.txt.
begin;

insert into carelink_private.a_doctor_policy(version, content_sha256, is_current)
values (
  'demo-doctor-verification-v1',
  decode('43a9b027160d1d79e573bba24f73a24f9a14bb6c9a9e8d02d74655e1105acbb9', 'hex'),
  true
);

commit;

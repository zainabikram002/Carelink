-- Proposed combined-review correction. Preserve the published A/C sources.
-- A's public inbox is user-scoped, not login/workplace-scoped. Its hospital
-- fanout would duplicate C's private feed and expose event IDs after a
-- workplace switch. Disable the proposed A hospital-only fanout triggers
-- until A/D approve a scoped emergency delivery contract. Existing patient,
-- doctor and Main Admin notifications are not changed.
begin;
drop trigger a_booking_hospital_notifications on public.appointments;
drop trigger a_emergency_hospital_notifications on public.emergency_access_logs;
commit;

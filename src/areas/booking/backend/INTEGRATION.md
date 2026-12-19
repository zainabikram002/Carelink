# Module C appointment backend — integration draft
Do not run this file in the shared Supabase project yet. This is a proposed
migration, not an approved or applied migration. It contains executable
PostgreSQL DDL and eight RPC implementations, not a second backend.
No other member's files or infrastructure are modified.

## Shared foundation checkpoints
Once the shared 000_core.sql and contracts are available:
1. Compare table names/columns and RPCs with main. Add foreign keys to the actual
   A-owned patients/doctors and permitted clinic/hospital relationship; agree
   the polymorphic location representation. The current UUID columns deliberately
   do not guess those foreign keys. Confirm approved status enum, affiliation
   and licence verification rule, identity mapping and function return schemas.
2. Adapt the following **internal, proposed** bridges to A's real functions.
   Do not create fake production identities or duplicate A's access engine.
   Restrict EXECUTE on internal bridges to the trusted migration/function owner;
   do not expose them to public, anon or authenticated. Ensure auth.uid() and the
   active role/workplace are validated in every request including reads.
   - `public.c_booking_context() -> jsonb`: role, active=true, patientId for
     patient; doctorId and locationId for doctor; hospitalId for hospital_admin.
     Server-derived only. Must enforce account status, current context and role.
   - `public.c_bookable_providers() -> jsonb`: array of Provider DTOs (doctorId,
     name, specialty, location {id,kind,name}, approved, active). Only return
     currently eligible, active providers with the correct workplace; use the
     canonical A privilege check. Never include private identity fields.
   - `public.c_booking_event(action text, payload jsonb) -> void`: A-owned
     audit/notification/session bridge in the same transaction. Derive actor
     from auth, do not trust caller-supplied actor information. For booked:
     record audit/notify with correct scoped recipients; do not automatically
     grant an access session just because there is a booking. For cancelled,
     completed or no_show: close all linked access sessions synchronously,
     audit, notify appropriate recipients. On failure throw, so the booking
     change rolls back. Read actions and slot events must audit appropriately.
     Payload contains scoped identifiers but no clinical purpose/reason.
     The SQL checks existence of bridges, not their correctness or grants.
3. Confirm extension availability (btree_gist) and RLS/default table/function
   grants with the team. Recheck concurrent account/affiliation revocation with
   A's locking model. Add FK constraints and shared audit definitions.
4. Approve the two proposed read RPCs, camelCase JSON projection, and standard
   error envelope. Current adapter uses the existing local DTOs, plus times on
   appointment lists. Confirm pagination and idempotency before retry support.
5. Move reviewed SQL to a correctly ordered C-owned migration after core.
   Wire the shared authenticated client via createBookingBackend((name,args) =>
   client.rpc(name,args)), adjusting its signature to generated database types.
   Put the final adapter in src/data/supabase/c.ts; keep mocks in src/data/mock/c.ts.
   D should use masked results, not raw appointment tables.
6. Run the verification checklist below against a disposable Supabase database
   with approved fixtures. Do not use real patient data or a production database.

## Invariants
- Row locks serialize booking and slot edits; partial unique index forbids
  duplicate non-cancelled bookings; patient/doctor advisory lock serializes
  competing bookings for the three-future-booking limit.
- Exclusion constraint prevents overlapping slots across all locations.
- Cancelled appointments release capacity; deletion is soft to preserve history.
- SQL and the updated mock forbid editing a slot with any historical booking
  (including a cancelled one). Delete a released slot and create a new slot
  instead; confirm this history-preservation behavior with D.
- No direct table grants to portal users; RPCs authorize using server context.
- A must implement real closure; a frontend event or queued mock is insufficient.
- P1 rescheduling not implemented.

## Backend acceptance tests — isolated PostgreSQL passed; shared integration pending
- Connect as anon, patient, unrelated patient, approved doctor at the right and
  wrong workplaces, hospital admin and unrelated hospital admin. Confirm direct
  SELECT/INSERT/UPDATE/DELETE and internal helper execution are denied.
- Confirm disabled/unapproved identities cannot search or use doctor functions.
- Two independent connections book the same future slot: one success, one
  SLOT_TAKEN, exactly one non-cancelled row. Repeat with 4 different slots and
  the same patient/doctor: at most 3 active future appointments.
- Verify 2-hour boundary, cancellation reason, slot release, and session closure
  including rollback on event bridge failure. Verify completed/no-show closures.
- Test overlapping slots across clinics and hospitals in concurrent transactions,
  clinic-only doctor writes, hospital-only admin writes and slot deletion.
- Test masked admin read and mutation response; no purpose, patient UUID or
  cancellation reason. Verify authorized timeline access is NOT granted by
  this backend; it remains A and B's responsibility.
- Verify audit and notifications, exact RPC return types, timestamps in UTC,
  and negative cases for auth changes while requests are in flight.

Status: 65 Node tests and 17 isolated PostgreSQL groups passed, including the
three C migrations, PostgreSQL grants, btree_gist constraints, real concurrent
connections, scope checks, and rollback when the test event bridge fails.
The test-only fixtures are not actual Supabase Auth or A/B/D implementations.
See tests/README.md for the safe reproducible harness. Shared bridge behavior,
FKs, role revocation races and deployment remain unverified. The clinic doctor
can remove an unbooked time using the existing upsert_availability(payload)
with op: "delete"; default payload shape/operation are unchanged. Removal is
soft; booked/completed slots cannot be removed. Confirm the additive payload
field with the team before integration.

### Optional P1 rescheduling
Apply `c_reschedule.sql` after `c_appointments.sql`. The agreed RPC is
`reschedule_appointment(id uuid,new_slot_id uuid)` with no client actor.
Replacement preserves provider/workplace, patient/visit/purpose and original
history; returns the new appointment ID. A must close the old access route and
establish the new timed route atomically through the existing cancelled/booked
events. Optional event metadata rescheduledTo/rescheduledFrom identifies a move.
Patient guard is 2h, staff guard is future-only. Never auto-retry a mutation.
Keep deployment behind the P0 integration gate; D owns hospital UI.

### Doctor notification events (F14)
The existing booking event payload now has server-derived actorRole with
appointment, patient, doctor, workplace and reschedule link metadata. A
owns delivery to the actual doctor or patient account; see
../../doctor/backend/NOTIFICATIONS_INTEGRATION.md. No clinical content, no
duplicate reschedule alerts, no observer-side notification on failed mutation.

## F7 exact appointment window (Step 27)
Trusted internal C helper `c_appointment_access_window(appointment_id,patient_id,doctor_id,location_id,as_of)` is inaccessible to browser roles. It returns only opening and closing timestamps when the matching booked appointment lies in [start-24h,start+24h). A supplies server-derived identity and server time; the helper alone never authorizes clinical access. Every real chart read must recheck current A privileges, appointment status, session and patient-sharing predicates. A must coordinate locks with C terminal transitions, use a distinct idle deadline (15 minutes), warn at 13 minutes, and allow a fresh appointment session while the hard window is still open. Lookup remains single-use. Do not use the helper as a client RPC or grant execute to authenticated.

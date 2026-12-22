# Phase 3.9D review handoff

Based on review/phase38-combined at 97b2d9d2bf88e9336e9b96eff40178ea39fe604b.
No D migration in 20261222152000–20261222152959. No hosted changes.

## Zayan · privileged operations

D follows the action envelope in A's 198623945d4b1366e7636f8eae26d32e0a632a32.
The proposed a-admin-action request pairs the password with one explicit
organization transition, integer policy change or unresolved flag closure,
including target, reason and expected state. D clears the password field on
submission and requires a successful operation receipt. Main Admin only.

Please confirm the following before enabling anything.

- A validates the current login and role, authenticates the same actor, consumes
  a five-minute single-use challenge bound to this exact action and checks
  expected state atomically. Test expiry, replay, changed values, changed
  workplace, audit logging and session revocation on suspension.
- Confirm a_admin_get_operation_settings() returns an array of
  {key,label,unit,value,min,max}. Supply allowed keys, integer units and
  server-enforced limits. PRD defaults alone do not establish editing ranges.
- Confirm a_admin_get_investigation(flag_id) returns an array of
  {id,flagId,createdAt,note} limited to authorized administrative notes.
  D rejects mismatched flags. Clinical text must never enter this projection.
- Check server errors, receipt and authorization against src/data/supabase/d-operations.ts.
  The local UI is a proposal pending these interfaces. No server authority
  is inferred from a browser password field.

The existing evidence viewer uses A's case-bound service. The local handler
test uses fictional dependencies. Repeat with deployed identity and private
storage in an authorized environment before live signoff.

## Fatima and Zayan · hospital updates

Reviewed C at 4f66a0dbf6168a2b7c64de0b893171453df44869. The hospital
overview and schedule load hospitalBookingUpdates() from C's c-portal
module when present. List pages use the last event ID. Only an explicit
Mark read calls markRead. The latest event triggers refresh of scoped
stats and masked schedules. Polling runs every 15 seconds while visible.
The feed displays event type, time and read state only. Loss of access,
logout or workplace replacement discards the old view and cache.

A should review C's proposed 20261222153000 private event table, retention,
recipient scoping and deduplication including reschedules. Agree on one
delivery path before enabling it to avoid duplication with A's proposed
shared notifications. No generic inbox fallback.

## Local rehearsal only

Use development Admin mode with a disposable local Supabase instance at
http://127.0.0.1:54321. VITE_D_LOCAL_ADMIN_REHEARSAL=true is for A contract
testing only. VITE_D_LOCAL_BOOKING_UPDATES=true requires C's export and
supabase data mode. Both paths default off and are excluded from production.
Keep both absent from Netlify. Recheck both built sites after integration.

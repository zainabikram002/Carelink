# Phase 3.9C — hospital booking feed and emergency read safeguards

Owner: Fatima (Module C). Baseline:
`97b2d9d2bf88e9336e9b96eff40178ea39fe604b`.
Review increment, not permission to activate hosted services.

## A/D contract for hospital booking updates

Proposed C migration `20261222153000_c_hospital_booking_updates.sql`.
Retain the established A/B/D migration reservations before C's 153000 range.
Existing migration files and four C SQL drafts are unchanged. Rehearse with
`node scripts/rehearse-phase37.mjs --phase38 --phase39-c` on a disposable DB.

The private table stores per-recipient hospital/appointment events. Delivery
is transactional with the canonical appointment write. Active admins assigned
to the affected approved, active hospital at event time receive the event.
Clinics do not produce hospital events. A unique key suppresses duplicate
delivery. No history is backfilled for newly assigned admins. Listing and
acknowledgement require the current authorized hospital-admin login on the
Admin site, and revoked assignments cannot retrieve existing events.

D can call `await hospitalBookingUpdates()` from `src/data/c-portal.ts` in the
authenticated Admin hospital shell. Its return value provides:

- `list(beforeId?: string)`: `{hospitalId,updates,hasMore}`; updates contain
  only `{id,type,createdAt,read}`. Types are booked, cancelled, completed,
  no_show. Use the last event ID as the next page cursor if hasMore.
- `markRead(id: string)`: acknowledges an event for that recipient/workplace.
  Repeated acknowledgements are idempotent. The first is audited.

RPC names: `c_list_hospital_booking_updates(p_before uuid|null)` and
`c_mark_hospital_booking_update_read(p_id uuid)`. Do not send a caller-selected
hospital, recipient or booking ID. Neither response includes an appointment
or patient identifier, clinical information, visit purpose or cancellation
reason. The adapter validates actor/workplace before and after requests.
No fallback to a user-wide inbox or fabricated mock/live success.

A should review authorization/transaction integration and retention policy.
D should mount the feed only for eligible hospital admins, tag requests by
the active login/workplace, discard late responses, clear unread state on
session changes or authorization failures, and refresh the existing masked
schedule/dashboard when updates arrive. Acknowledge on explicit user action.
This increment provides durable in-app events, not push, SMS, email, or
verified Realtime delivery; the UI may poll the scoped feed. The D UI is not
changed by this C-owned increment. Retention and pruning still require review.

## Emergency chart workflow

The emergency UI now rechecks the exact grant/patient/workplace and requested
record before and after the detail fetch, limits the local deadline to the
earliest observed expiry, clears unconfirmed content on request failures,
and checks the active view every five seconds and on focus. A live record
request cannot fall back to a mock route. These client checks do not replace
A/B server authorization or restore/extend a revoked or expired grant.
There is still a polling/delivery window; previously seen/downloaded bytes
cannot be recalled. Real network failures and recovery need browser tests.
Live emergency identity, summary/category reads and additional recipients
remain dependent on the agreed A/B/D services; no broadened emergency
permissions or live feature activation is included.

## Remaining C P0 gates

- A: approved confirmed-identity doctor enrollment and safe evidence intake,
  canonical verified workplace and session authorization; activate only after
  rate limiting, scanning/cleanup and isolated Auth/Storage verification.
- A/B: separate emergency identity, authorization and category-projected
  records; no appointment-scope substitute or arbitrary private-record reads.
- A/B/C: canonical verified allergy/prescription safety and approved clinical
  catalogue; maintain existing gates and label unavailable safety data.
- A/B/C: original report attachment transport remains default-off pending
  end-to-end approved verification.
- D: mount/review the scoped hospital event feed; preserve masked schedule,
  role isolation and actual failure states.

The previously implemented appointment/workspace/chart workflow is preserved.
P1/P2 and AI branches are out of scope. No hosted migration or deployment.

## Local verification

Linux, fictional fixtures, synthetic Auth/Storage. 351/351 Vitest (50 files),
128/128 doctor/booking Node, ESLint passed. Disposable PostgreSQL rehearsal:
38 SQL inputs, 16/16 test groups, 41/41 public tables with RLS, booking and
ticket contention passed, doctor-file gate default-off. New test covers
recipient/workplace scope, clinic exclusion, outcome/cancellation events,
idempotent acknowledgements, denied revoked/suspended roles, private table
grants and transaction rollback. The prior standalone 500-race suite was
not rerun in this increment. TypeScript reported only the unavailable
existing pdfjs-dist dependency in D's evidence renderer and its consequent
implicit-any diagnostic. Full typecheck/build and strict site checker must
be rerun on the dependency-complete checkout. Browser, Deno, hosted service
checks were not run here.

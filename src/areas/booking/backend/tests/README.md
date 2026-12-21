# Disposable Module C PostgreSQL integration suite

This suite starts a **new isolated PostgreSQL cluster** on a random localhost
port, creates a test database called `carelink_c_test`, and deletes the cluster
afterwards. It never connects to Supabase, takes a database URL, or creates
production identities. `fixture.sql` is test-only; NEVER put it in migrations,
deploy it, or run it against a shared or real database. Its session settings,
fictional identities, and enrollment grant are deliberately synthetic.

Run from the root of your feature branch with Node 24 and npm:
```powershell
Push-Location src/areas/booking/backend/tests
npm install
npm test
Pop-Location
```
The separate test folder has its own dependencies; do not add node_modules to Git.
The embedded PostgreSQL package may require its own platform postinstall script
for native files. The runner can recreate its symlinks automatically. This suite
was actually run on Linux with PostgreSQL 19.0 (embedded package beta tag);
run the same suite on the team's target PostgreSQL version and Supabase before
release. Windows execution was confirmed by Fatima for Steps 21–22.

## Verified in isolated PostgreSQL
* Booking migration aborts without required bridge functions.
* All 6 SQL migrations execute with their declared prerequisites.
* Application roles cannot directly read or write sensitive tables or call internal helpers.
* Provider eligibility, patient identity binding, workplace scope, admin masking.
* Two real concurrent connections compete for one slot: only one succeeds.
* Four concurrent distinct bookings for one patient/doctor: at most three succeed.
* Concurrent overlapping hospital/clinic time writes: one succeeds.
* Cancellation cutoff, linked session closure and rollback of change + test event.
* Clinic unbooked slot withdrawal preserves booking history.
* Server-only doctor registration, optional clinic, duplicate protection, pending review.
* Fictional-only safety gate, explicit override, record visibility, prescriber-only stopping.
* Separate report review record, unshared source rejection, source unchanged.

## Cannot verify here
Shared A/B/D identity, real session closure and notifications, storage photo
policy, current privilege races, core foreign keys and deployed RPC signatures.
After shared foundation is merged, replace test bridges with approved real
adapters, reconcile tables/FKs, and test the same invariants against a separate
disposable Supabase project using genuine signed-in users. Do not run these
proposed migrations against the team project yet.

Doctor cancellation specifically verifies the existing RPC can cancel within
the patient-only two-hour cutoff, rejects a doctor at the wrong workplace,
closes the linked session, writes one patient-scoped synthetic notification,
and rolls back all three on event failure. This is not a deployed notification
service; actual shared bridge delivery still needs integration testing.

P1 test coverage also includes competing reschedule transactions, rollback
after the replacement event fails, replacement-history FK, same-workplace
and cutoff rules, and sample-only medication warning isolation/concurrency.

Step 21 adds c_patient_read.sql to this disposable integration suite, with test-only A/B bridges for scoped reports, summary, revocation, audit rollback and concurrency. Never install fixture.sql on Supabase.

Step 22 verifies doctor notification recipient/event metadata, reschedule deduplication and atomic rollback through TEST-ONLY bridges. Actual A delivery is not implemented by these fixtures.

Step 23 verifies explicit bodyRegion projection for authorized records, no
private region leakage, and malformed metadata rejection.

## Phase 3.4F scheduling races

The create test sends 500 pairs of overlapping writes through separate
authenticated connections. Half share exact endpoints and half overlap
partially. For each pair expect one success and one P0001 VALIDATION_FAILED.
A deadlock, timeout or second success fails the test. Verify 500 active slots
and 500 event calls. Concurrent edits must preserve the losing slot.

The deletion test holds an uncommitted hospital removal. A clinic insert
and an edit for the same doctor must both wait on the schedule lock. Another
doctor must be able to insert during that wait. The stale edit must fail
after commit and the released time must be reusable. The fixture writes
events locally. In combined tests the shared audit chain also takes its own
short transaction lock to maintain audit order.

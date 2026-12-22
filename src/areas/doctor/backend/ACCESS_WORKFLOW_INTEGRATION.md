# Module C access workflow — integration handoff

## Appointment access
C's server-only helper `c_appointment_access_window` returns the half-open
interval [scheduled start minus 24 hours, scheduled start plus 24 hours)
only for the matching booked appointment, patient, doctor and workplace.
There is no browser execution grant. A must call it with an authenticated
actor, current workplace and trusted database clock in its authorization
transaction; never accept actor identity or as-of time from the browser.
C's booking, cancellation and outcome event bridge remains transactional.
A must bind opening/closing sessions to it, run its session reaper and
enforce the 15-minute inactivity deadline on every protected read. Activity
may renew that idle deadline, never the appointment hard deadline. Re-entry
is permitted while that window is open; completion, no-show, cancellation
and expiry cannot be reopened. B must expose only the doctor's own explicitly
authored consultation/prescription after closure through a separate scoped
projection, not the previously accessible chart. Preview uses in-memory
fixtures to demonstrate these rules; this is not live A/B enforcement.
The preview currently enables clinical actions throughout an open
appointment window. A/B must separately deny pre-start clinical writes
if applying the specified preparation-only phase; C’s read-window helper
is not a write-authorization function. The demo does not verify that gate.

## Lookup
`createLookupPort` sends the existing request_access RPC with type lookup.
The read/claim callbacks are integration bridges owned by A, not invented
public RPCs. D/A review the masked request under the correct hospital or
CareLink administrator scope. A must atomically claim the approved one-use
session, set its hard limit (24h), enforce idle timeout (15m), close at exit
and deny reuse. Only shared records and permitted follow-up/review actions
are available. In the rehearsal, Omar has an explicitly seeded approval;
a newly submitted request stays pending. No admin approval is fabricated.

## Emergency
Existing A emergency transport stays authoritative. Resolve the identity
and declaration (20+ character reason) before opening, show summary only.
Shared expansion requires a second justification; one specific private
category requires a third justification plus reauthentication. Detail and
file adapters enforce matching session, identity, workplace, category and
expiry, but A/B must enforce the same on every real server read. Never reuse
a normal patient shared-file signed URL for private emergency access.
No bulk export. Rehearsal uses actual per-patient fictional records and
can read original mock PDF bytes under the appropriate category only.

A/D must wire emergency open/expand/close/outcome/security-flag metadata to
patient notifications, relevant hospital admin activities and CareLink
admin activities through existing event services, transactionally. Contact
delivery is also A's responsibility. Hospital admins must never see private
record text; CareLink admins see accountability metadata only. A must enforce
3 declarations per rolling 24h and flag excess, require an outcome note
within 24h and provide overdue tracking; D must support review within 72h.
The local rehearsal covers patient Amina's in-app activity and scoped audit
projections; it does not deliver to the separate live admin site, other
patients' inboxes or emergency contacts. Demo reauthentication is simulated.

## Body map
Explicit region metadata only. Region counts, front/back markers (including
limbs), record-type/search filters and newest-first list link to existing
authorized record details and original reports. Unclassified records remain
available. A marker shows record presence, never a medical diagnosis or
inferred anatomy. No AI classification. Medical summary is deterministic
from authorized records, not a generative medical tool.

## Before merging
Keep only Module C source/docs on feature/doctor-appointments. The separate
integration-review patch includes rehearsal wiring in shared mock modules;
do not commit that preview patch to a teammate branch or main. Reconcile
the A/B/D live adapters and exact contracts, migrations and route mounts
with their owners. Run real Supabase staging negative authorization tests,
cross-website notifications, reaper/heartbeat and concurrent one-use claim
tests before claiming integrated readiness. No real patient data in demo.

## Phase 3.6C — appointment navigation and closure

The integrated schedule and My patients use the same appointmentAccessWindow
helper. A direct chart request remains an explicit, audited A RPC; the
route-local doctor ID is compared with the current authenticated identity
before making the call. Past unresolved appointments remain available for
outcome management after their clinical read window closes.

Explicit chart closure first conceals all clinical content and cancels
the revision/snapshot workflow. A rejection does not restore content.
The retry screen distinguishes local concealment from confirmed server
closure. A confirmed response may navigate back only while its original
component is still mounted. Leaving the route triggers best-effort
cleanup, not a promise that the server received the request. A still must
verify expired/inactive sessions and recover ambiguous grants. No additional
RPC or permission is introduced. Existing Realtime and revision privacy
regressions are preserved.

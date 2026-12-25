# Emergency access and availability integration (C)
C owns doctor interface only for F8, A owns identity, access/session engine,
post-review, emergency audit, notifications, rate limiter, reauthentication
and flags, B owns authorized record/summary read, D owns admin monitoring.
No new access backend, tables or automatic privileges; no extra website.

## Emergency
Mount EmergencyAccess under /app/doctor/emergency with a stable scoped
EmergencyPort, approved doctor workplace and contextKey. ContextKey changes
on role/identity/workplace/session switch; purge caches on sign-out and end.
The Portal now recovers by session reference through A's `recover` operation.
Active recovery binds A's returned patient reference before any B clinical
read. Closed recovery is reduced to event ID, masked label, workplace, note
status and deadline; no clinical fields reach the closed UI. The navigation
callback returns to the current access state, not a new declaration.

- A matches CareLink ID and the patient's confirmed phone to an opaque patient
  reference and safe masked confirmation. The Portal clears the phone as soon
  as the match settles. Enforce rate limits and no enumeration or patient records.
  For QR use resolve_health_card_token(token); output only reference/masked
  reference. A-approved scanner passes token into the resolver; typed token
  fallback supported. Never log the full token or save it to browser storage.
- createEmergencyPort invokes a-emergency-open with provisional request body
  patient_ref, category, reason and acknowledged=true. Confirm exact DTO
  with A. A determines actor and checks current verified privilege, context,
  patient identity (no own record), limit, audit and notification. Must
  create valid max-two-hour summary-only session, not return records on
  identity lookup. Resolve active/session state after uncertain opening;
  never blindly create a second emergency event.
- Recovery calls A's `a_recover_emergency` before binding an active session.
  The active patient reference and expiry must be returned by A and agree with
  subsequent A/B reads. Reject expired, wrong-workplace, revoked and stale
  responses. The Portal exposes manual session-reference recovery.
- Reads load(sessionId) from A/B authorized session-scoped endpoint, not
  arbitrary patient ID. Active view includes authoritative status, masked
  ref, opaque ref, session/workplace, expiry, level, limited summary, and
  only authorized record metadata. Private view includes the explicitly
  permitted category. Closed response includes event ID, note status/due
  date and no medical data. Adapter strips extras; client filtering is not
  a security boundary. Reject stale/wrong patient/session/workplace and
  invalid expiration. Clock skew may fail closed; use server time at merge.
- expand_emergency_access(session_id,level,reason) for shared stage; A must
  validate valid preceding scope, explicit reason, expiry and audit. Private
  category and reauthentication are missing from catalog signature: inject
  A's approved category-specific, reauthenticated method (no local fake
  reauth/password collection, no category embedded in free-text). Server
  must not expand all private records. Refresh after every change.
- A/B must authorize openRecord(sessionId,recordId) again on every read.
  Keep shared-shell role guard, live session invalidation, inactivity
  warning/expiry and user-activity-driven session heartbeat, not a separate
  timer that extends access indefinitely. UI local countdown hides access
  at expiry, then obtains authoritative closure. End via end_access_session.
- Outcome note requires A's approved event-scoped immutable-note RPC
  (signature not specified in PRD). A enforces current original doctor,
  closed event, one submission, deadline and flag on overdue. UI never edits
  historical notes. Review and notifications remain A/D responsibilities.
- Live tests: QR revocation/identity denial, no record before declaration,
  summary only, sequential shared/private steps and reauth, category
  boundaries, clock expiry, rate limit, scope/privilege loss, closing,
  post-note, admin review and audit. Node tests exercise draft API and
  display logic, not A/B implementation.

## Availability
DoctorAvailability accepts the same BookingBackend from Step 4.
Provide server-authorized current doctor/workplace/eligibility, contextKey
and type; hospital always read-only, private clinic approved-only.
Use existing /app/doctor/schedule navigation for the availability panel
or approved child route. Bind DoctorSchedule navigate("availability") to
that view. No new shared routes or shell registered. The slot list and
appointment list must be scoped server-side; UI defensively filters both.
Create/edit via upsert_availability(payload); no direct table writes.
Same-day future PKT times only; SQL global overlap and booked history locks
are authoritative (local overlap only checks selected location). C draft SQL
from Step 4 and updated mock already implement those invariants.
No clinic delete RPC is documented; don't invent one. Hospital admin
create/edit/delete and masked booking list remain D's UI.
Verify a clinic slot becomes visible to patient, doctor schedule updates
on book/cancel, concurrent writes and overlap constraints, read-only
hospital screen, mobile, TypeScript and real Supabase execution.

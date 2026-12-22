# Doctor notification inbox — Module C handoff (F14, P0)

The reference UI places a bell and unread badge in the top bar. C provides
DoctorNotificationBell, DoctorNotifications and useDoctorNotifications,
plus a typed adapter compatible with A's already-defined
notifications.list(), markNotificationRead(id), markAllNotificationsRead().
No new production notification table, notification RPC, background sender
or second account system is introduced.

## Event contract (C writes, A delivers)
Existing C booking RPCs and c_booking_event(action,payload) are unchanged
in signature. The additive actorRole field comes from C's authenticated
server context, never the client. Events already carry appointmentId,
patientId, doctorId, locationId, and explicit rescheduledFrom/rescheduledTo
links for atomic moves. No clinical purpose, cancellation reason, diagnosis,
record content or lab results in a notification.

- appointment.booked with no rescheduledFrom: patient booking → doctor.
- appointment.cancelled with no rescheduledTo: patient → doctor; doctor →
  patient; hospital admin → both. Do not notify the initiating doctor.
- For cancellations initiated by a doctor or patient at a hospital, A/D should
  also notify the authorized admin(s) for that hospital using the existing
  locationId and event; never notify a hospital about a private-clinic visit.
  Admin alerts contain appointment metadata only, no patient clinical content.
- appointment.booked with rescheduledFrom: one reschedule notification to
  the other participant(s), linked to the replacement appointment. Suppress
  cancellation alert when rescheduledTo is present, but still close old
  session and audit it. Never classify from a free-text cancellation reason.
- Outcomes can produce existing patient follow-up events if A's policy
  requires; don't alert the doctor for their own outcome or slot changes.

A's server-side event bridge must resolve doctorId to doctors.user_id,
patientId to patients.user_id, and enforce scope/eligibility. Use the PRD
notify(user_id,type,title,body,entity_type,entity_id,idempotency_key).
Suggested deterministic key type + ':' + appointmentId (use replacement
ID for reschedule); A already owns recipient+key uniqueness. Do not expose
raw booking payload or patient ID to the notification inbox. Perform notify,
audit and session closure in the same transaction; failure rolls back the
whole mutation. The C migration scripts are still proposed/unapplied;
review the additive metadata with A before installation.

## UI integration
C's UI does not fetch unscoped records to resolve an alert. It uses A's
authenticated notification projection for current doctor/workplace. A's
current contract exposes user-scoped notifications; to support the HTML's
workplace-specific doctor inbox, A should authorize/filter appointment
notifications by current workplace before returning them and keep read
mutations scoped as agreed. Do not pass a global list or global mark-all
into a workspace-specific inbox unless the actual policy supports it.
For user-wide inboxes, label them account-wide and handle context changes
before opening entities. Do not try to "secure" access by client filtering.
The optional visits passed to the UI must already be doctor/workplace scoped.
View opens read state and current appointment metadata; View appointment
focuses an active visit, while a cancelled visit remains visible as cancelled
in the notification detail and opens the schedule without reopening access.
For other future A/B/D alerts, pass a safe route dispatcher only after the
related item's authorization is confirmed.

In the combined local rehearsal, list/read/mark-all consume real successful
booking events from the same in-memory store as the patient and doctor
appointment screens. Read state survives role/workplace switching in that
browser session, not reload or another device. Lightweight refresh on focus
and every 15 seconds when visible; replace/augment with A's actual Realtime
subscription after merge. Use the existing A notification service for
affiliation decisions, lookup status, and shared report availability when
those owners implement their events. Lab/report alerts must never contain
clinical text or automatically grant access.

## QA
Node tests verify scope, event deduplication, read state, no self-alert,
hospital cancellation, and malformed responses. Disposable PostgreSQL
bridge tests verify transactional doctor delivery for new bookings,
rescheduling and cancellation, rollback and metadata-only payload; optional
core fixture also writes into the actual core notification schema. Fixture
writers are **not production A implementations**. Never deploy fixture SQL.
Browser rehearsal exercises patient cancellation → doctor bell/inbox →
read state → active visit deep-link → workplace switch and responsive layout.

## Sidebar release decision
Keep existing working Overview, Today's schedule, My patients, Clinical
records, Emergency access, Professional profile, and conditional Private
clinic. The bell matches the original HTML rather than adding a duplicate
side-menu item. No Assistant access. Lookup (P1) requires A's authorized
lookup engine; corrections/versioning (P1) require canonical B/D contracts;
the body map (P2) is now implemented in the rehearsal (Step 23), with
authorized explicit body-region metadata. Continuity/handover remains a
stretch goal. Keep unavailable routes out of navigation until implemented.

## Phase 3.6C — Integrated Portal mount

The Phase 3.4H reviewed source (39a44bc65de69519ec88f736136cfd9787862857)
matches the merged team baseline bb0cf4f0f88474a4ff35a02f4e9d197f769c5ac6.
The actual Portal now mounts the bell and appointment inbox without changing
the shared route map. Use /app/doctor?inbox=1, or open the bell/dashboard
shortcut. Read-only history includes cancelled, completed and no-show
appointments; it never reopens their charts. A focused active appointment
must exist in the authorized workplace list before it can be selected.

Mock uses the already-integrated C booking store, not a second sample store.
Live transport uses A's existing authenticated account inbox and C's
authorized appointments list. The adapter checks identity, role, account
status, workplace and expiry around reads/writes, projects only appointment
notifications matching that list, and marks only matching IDs individually.
The account-wide server inbox remains account-wide: client-side projection
is NOT a substitute for server-side workplace authorization. A still needs
a workplace-scoped read/mutation contract and transactional recipient/event
review. A's current generic appointment message does not by itself guarantee
correct cancellation wording, no self-alert or hospital recipient delivery.
Do not claim those live features are verified. Mark-all may partially
succeed if authorization changes or a write fails; refresh to reconcile.

Both the schedule and inbox refresh on a 15-second foreground interval
outside the clinical chart; the inbox also refreshes on reconnect/focus.
Offline clears the inbox, and late responses cannot publish for a replaced
context/port. Chart privacy, grant checks and idle timing remain unchanged.
No patient names are fabricated: schedule rows use an appointment reference
until a verified scoped patient-label projection is approved. Other
notification categories and hospital-admin delivery remain A/D handoffs.

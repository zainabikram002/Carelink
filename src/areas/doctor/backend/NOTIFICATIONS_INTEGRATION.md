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

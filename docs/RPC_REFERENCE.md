# Proposed API catalog

The [typed contract](../src/contract/api.ts) gives the ordered §4.4 parameter names and proposed results. [Data shapes](../src/contract/types.ts), [status values](../src/contract/enums.ts), [initial validation](../src/contract/schemas.ts) and [18 error messages](../src/contract/errors.ts) await approval. See [Module A progress](PROGRESS_A.md) for the implemented subset, mock boundaries and outstanding decisions. No hosted deployment has been verified.

The frontend calls camelCase methods, for example `api.booking.bookAppointment(slotId, patientId, visitType, purpose)`. The adapter maps to named RPC fields `slot_id`, `patient_id`, `visit_type`, `purpose`. Map snake_case rows to camelCase results. Reject known server codes with `ApiError`. Never forward raw exceptions, credentials, medical details or stack traces.

| Owner | Frontend area | RPC names | Additional client methods |
| --- | --- | --- | --- |
| A | `api.auth` | `resolve_active_role`, `switch_role_context`, `record_consent` | `signIn`, `signOut`, `requestPasswordReset`, `resetPassword`, `verifyOtp`, `getSession` |
| A | `api.verification` | `review_verification`, `provision_org_user`, `set_account_status` | — |
| A | `api.access` | `request_access`, `review_lookup_request`, `touch_session`, `end_access_session`, `expand_emergency_access`, `review_emergency_event` | `openEmergency` |
| A | `api.healthCard` | `issue_health_card_token`, `revoke_health_card_token`, `resolve_health_card_token` | — |
| A | `api.audit` | `verify_audit_chain` | — |
| A | `api.notifications` | `mark_notification_read`, `mark_all_notifications_read` | `list` |
| B | `api.patient` | `register_patient`, `transition_minor_to_adult`, `upsert_emergency_profile` | `getProfile`, `updateProfile`, `getOverview`, `getHealthProfile`, `getAccessActivity` |
| B | `api.records` | `create_medical_record`, `update_medical_record`, `add_record_addendum`, `set_record_visibility`, `quarantine_record`, `submit_correction_request` | `listTimeline`, `getRecord`, `getSignedFileUrl`, `uploadExternal`, `listDoctorTimeline`, `getEmergencySummary` |
| B | `api.lab` | `lab_verify_patient`, `decide_lab_submission`, `cancel_lab_submission` | `submit` |
| C | `api.doctor` | `register_doctor`, `start_handover` | — |
| C | `api.clinical` | `check_prescription_safety`, `create_prescription`, `stop_prescription`, `get_active_medications`, `create_report_review`, `create_episode`, `add_record_to_episode`, `respond_correction_request` | — |
| C | `api.booking` | `search_providers`, `book_appointment`, `reschedule_appointment`, `cancel_appointment`, `set_appointment_outcome`, `upsert_availability`, `manage_hospital_slots` | — |
| D | `api.affiliations` | `submit_affiliation_request`, `respond_affiliation_info`, `accept_hospital_invite`, `withdraw_request`, `invite_doctor`, `review_affiliation`, `submit_clinic_application`, `review_clinic_application` | — |
| D | `api.admin` | `assisted_register_patient`, `resolve_dispute`, `add_investigation_note`, `update_platform_setting` | `getHospitalStats`, `getPlatformStats`, `listActivity`, `getEmergencyFeed`, `exportAuditCsv` |

## Emergency follow-up

Proposed Module A helpers for C are available as `emergencyAccess` from `src/data` in a Supabase portal workspace. Mock and admin callers get `undefined`. No shared contract signatures have changed.

- Call `state(sessionId)` for server metadata. The original login can see the active level, approved category and effective expiry. The original doctor can use a new valid doctor login for closed events. A closed event exposes only session, workplace and event references, a masked event label, `noteStatus` and `noteDueAt`. A closed event never returns note text, clinical data or a new grant. An expired session may report `ACCESS_EXPIRED` until the reaper records its closure.
- Use `api.access.expandEmergencyAccess(sessionId, 'shared', reason)` before `emergencyAccess.expandPrivate(sessionId, category, reason, password)`. Each justification must be distinct and 20–1,000 characters. The password goes only to the login guard. A one-use confirmation binds the original doctor login and emergency to one category for up to two minutes. Use a shared RecordType value. Do not retain credentials in state after submission. Reload the level from the server after any uncertain result.
- B must perform each private record read in a trusted routine calling `public.has_private_emergency_access(session_id, patient_id, category)` with the patient and category from the stored row. Also apply B’s record eligibility rules. Generic private access still returns false. C must combine A metadata with B’s authorized reads. There is no record endpoint here.
- Use `submitOutcome(eventId, note)` within 24 hours after closure. Only the original doctor can submit once. The note is restricted to 1–1,000 characters. The existing service-only reaper checks for missing notes 24 hours after closure and pending reviews 72 hours after event creation. D can use the metadata flags `emergency_outcome_overdue` and `emergency_review_overdue` in its review workflow. Late notes are blocked pending agreement on exceptional cases.

## Booking integration

Proposal for Fatima and Zayan, tested against C draft `f645665`. For an appointment, call `api.access.requestAccess(appointment.id, 'appointment', reason, ctx)`. This interprets the existing `patient_ref` parameter as the booking UUID. The database derives the actual patient from that row and validates the signed-in doctor, active workplace, slot, status and time limits. No booking tables means no grant. P1 lookup remains disabled. B must use checked server reads for shared content. This does not authorize private records.

- `c_booking_context()` returns the actor’s patient ID, doctor ID and location, or hospital ID according to the current login. `doctorId` maps to `doctors.id`, while access sessions store `doctors.user_id`.
- `c_booking_event(action,payload)` runs inside C’s transaction. Booking records audit and inbox events for the patient and doctor. Cancellation, completion and no-show also close linked sessions. Only trusted owner routines may call either helper. Any future rescheduling flow must close the old session before moving a slot.
- C owns its draft schema and provider data. A and C must agree on the real `c_bookable_providers()` implementation using verified affiliations and specialty data. The disposable fixture is never a deployment dependency.

## Account integration

For new fictional staff addresses, use the proposed [local setup flow](ACCOUNT_SETUP.md). The `inviteStaff(orgType, orgId, email)` helper calls the account setup function from the admin site. Use `api.auth.requestPasswordReset(email)` and `api.auth.resetPassword(code, password)` on the appropriate sign-in site. The setup code identifies the invitation or recovery flow. These local helpers require explicit Mailpit configuration.

- D can use `api.verification.provisionOrgUser(orgType, orgId, email)` as a main admin. Use `hospital` for a hospital admin or `laboratory` for lab staff. The return ID is the user UUID. The organization must be active and approved. The email must identify a confirmed Supabase Auth user. Missing profiles use the confirmed address as a temporary display name. This does not send email or create passwords.
- Proposed helper for D's admin form is `suspendAccount(userId, reason, password)` from `src/data`. Keep the password only in the form until submission and clear it immediately. The login guard checks the existing main admin context, uses the same rate-limited password exchange, binds a single confirmation to that admin login and target for two minutes and discards the temporary session. The helper calls the unchanged `api.verification.setAccountStatus` RPC. A direct suspension without confirmation fails with `REAUTH_REQUIRED`.
- For reactivation use `api.verification.setAccountStatus(userId, 'active', reason)`. Only a suspended account can be reactivated. Self-changes are denied. Suspension ends all bound logins and linked doctor and patient access sessions. Old logins stay closed after reactivation. The reason stays in restricted investigation notes. Clinical contributions remain intact.

## Cross-module interfaces

- A implements the auth client, `a-login-guard`, `a-emergency-open`, `a-session-reaper` and `a-pattern-scan`. The scanner is listed as P1 in §3.5, but required suspicious flags are P0 under §0.5. Retain those flags for P0.
- A's internal SQL helpers are `has_doctor_privilege(doctor_id, ctx_type, ctx_id)`, `has_active_access(doctor_user_id, patient_id, scope)`, `log_audit(...)` and `notify(user_id, type, title, body, entity_type, entity_id, idempotency_key)`. Propose `log_audit(action, entity_type, entity_id, metadata)` with actor and context taken from trusted server state. No direct browser exposure. Serialize hash-chain appends. Use identical §4.6 event names across modules.
- B implements internal `generate_carelink_id()` and `hash_identity(n)`, `v_patient_timeline`, `v_patient_timeline_for_doctor`, `v_emergency_summary`, `v_patient_access_log`, `b-external-upload`, `b-lab-submit`, and `b-quarantine-reaper`. Patient downloads use `api.records.getSignedFileUrl(attachmentId)`, which calls `b-report-download` with `{ attachmentId }`; the authenticated RPC returns a one-use ticket and never a Storage path. Pending-inbox and active patient-owned attachments use this same flow. Patient URL lifetime is capped at five minutes and the remaining authorization lifetime. Doctor report downloads additionally require `{ attachmentId, sessionId, workplaceId }`, are capped at 60 seconds and the remaining appointment-session lifetime, and remain disabled pending independent database, concurrency, and Deno verification. C writes records through B. The patient timeline has 25 rows per page.
- C owns clinical and booking APIs, including hospital slot management consumed by D. Booking outcome and cancellation must close the linked A session in the same transaction. C's doctor registration coordinates A licence review and D affiliation requests separately.
- D owns all eight F6 RPCs on page 23, the views `v_hospital_stats`, `v_platform_stats`, `v_admin_activity`, `v_emergency_feed` and optional `d-auditexport` for `export_audit_csv(filters)`. No clinical joins in admin responses.

## Proposed schema keys

- `profiles.id = auth.users.id`. Other tables have their own UUID, created_at and updated_at. Writers must advance updated_at. Use `patients.id` for patient data and `doctors.id` for workplace links. The access engine uses `doctors.user_id` for `doctor_user_id`.
- A role assignment has a nullable context pair. Patient and main admin are unscoped. Hospital admin and laboratory staff require an existing organization of the correct type. A doctor may have an unscoped onboarding role. Membership alone grants no patient privileges.
- A creates the affiliation, clinic application and location tables. D owns transition writes. D must check the current state and affected organization under lock. The initial partial unique index rejects duplicate open doctor/hospital relationships.
- C adds the foreign key from `access_sessions.appointment_id` to its future `appointments.id` in a later migration. A must still enforce patient, doctor, workplace, session lifetime and privilege consistency. No browser may set the effective role or patient scope by passing an ID.
- The initial database denies direct application grants. Each owner supplies tested policies, checked security-definer RPCs with fixed search paths and limited execute grants, and auditable mutations before enabling reads or writes.

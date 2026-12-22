# Phase 3.6B report attachment handoff

Status: proposed B-owned RPC, not approved or enabled in the Portal.

## Proposed metadata operation

`public.b_list_authorized_report_attachments(p_patient_id uuid,
p_session_id uuid, p_workplace_id uuid, p_record_id uuid) returns jsonb`

The caller must use the signed-in doctor's JWT. B derives the current A
clinical context and requires the patient, appointment session and workplace
to match all supplied values. B then rechecks the shared active report using
`c_clinical_report_target`. The response contains only those four scope IDs,
the A session expiry, and attachment metadata `{id,name,mime,size}`. It returns
an empty files array only for an authorized eligible report with no attachment.
Pending, declined, expired, quarantined, purged, private, unrelated, wrong
patient, wrong workplace and ended-session requests fail closed.

`name` is a generated opaque filename because `b_record_attachments` does not
store a display filename. The response contains no Storage path, clinical
payload, report notes, signed URL or permanent link.

## Existing signed URL operation

The existing `api.records.getSignedFileUrl(attachmentId)` and
`b-report-download` Edge Function remain the transport. The corrected B
`b_get_my_attachment_location(uuid)` helper allows either the
patient's existing own-record path or the active doctor's verified, shared,
eligible report path. Each request still verifies the JWT and reruns B/A/C
authorization before a service-role client signs the private `medical-files`
object. Patient URLs retain their existing five-minute lifetime. Doctor URLs
have a maximum 60-second lifetime, further bounded by the remaining appointment
session. The Edge Function checks the remaining session budget after signing
and after the audit call, and does not return the URL if the budget is
insufficient. The UI must not use or cache the URL longer than the returned
expiry.

The Edge Function logs `file.url_issued` only after Storage returns a signed
URL, then rechecks the attachment authorization under the user's JWT before
returning the URL. If audit fails, the URL is not returned. This still cannot
revoke a URL already issued: it may remain usable until its short expiry, and
a downloaded or browser-opened copy cannot be recalled. Emergency report
files are not included.

## Required approval and checks

Fatima should confirm the metadata DTO and consume it through the existing
C `ReportAttachmentTransport` adapter. A should confirm the context values
and expiry are present and authoritative in `c_clinical_context`. Keep the
live doctor list/sign path disabled until both agree and the combined SQL
harness verifies cross-patient, private, pending, expired, ended-session,
workplace, accepted-report and attachment ownership denial. Also verify the
existing patient-owned download and pending inbox download paths remain intact.

The migration is B-owned and follows 122000 B clinical bridges and 122500 A
chart invalidation at version 122700, as authorized for local integration
review. It is unapplied and still requires source review and disposable SQL
verification. No hosted Storage or database was contacted.

# Module C: authorized patient chart, record detail and summary export

## Status and integration boundary
This is real Module C PostgreSQL code, not a client-side permission simulation.
It has been exercised with an isolated PostgreSQL fixture (plus the team's
core migration in a separate disposable test database). It is NOT deployed.
The production A session/access engine and B doctor's authorized record
projection are not implemented in the shared snapshot we received. Do not
apply the test fixture to any shared database. No real patient data.

C owns: c_patient_read.sql, patient-read-port.ts, chart/record detail UI,
structured summary preview and PDF presentation. The migration exposes four
new C-namespaced RPCs, without changing any existing PRD RPC signature:
- c_get_patient_chart(patient_id,session_id)
- c_get_record_detail(patient_id,session_id,record_id)
- c_prepare_medical_summary(patient_id,session_id)
- c_authorize_medical_summary_download(preview_id)

No caller-supplied doctor, workplace or permissions. The transport uses the
authenticated client's existing RPC method. Create a port for the A-authorized
route, fetch chart, pass port.loadRecordDetail and port as summaryPort to
ClinicalRecords. Pass server-authorized route via the existing chart props.
Recreate the port on patient/session/workplace change. Never use mock fallback
in Supabase mode. Only enable after shared integration tests pass.

## Required bridges (A/B owners review; no new parallel auth/record system)
1. A: existing c_clinical_context(patient_id, permission) returns server-derived
   allowed, role='doctor', active, userId, patientId, sessionId, workplaceId,
   routeType='appointment', expiresAt, patientLabel, maskedRef, visit. Add
   permissions chart_read, report_read, medical_summary_preview and
   medical_summary_export. Confirm verified doctor, active account/workplace,
   valid care session, appointment window, inactivity, permission and closure
   server-side. Export only if normal access and PRD export policy permits.
   No emergency/private/lookup-only export.
2. B: existing c_clinical_visible_record(record_id) must enforce access via the
   canonical doctor timeline, not a general actor-owned record check. Supply
   new INTERNAL c_doctor_shared_details(patient_id, session_id, workplace_id)
   through that same canonical doctor view; return one complete, filtered
   snapshot (not a capped page). Return array of {record:{id, patientId,
   sessionId, title, date, kind, source, visibility:'shared', status:'active',
   reviewed,bodyRegion?:string|null},facts:[{section,text}]}. Map source and record kinds to C clinical.ts.
   Body region is optional explicit metadata from the canonical record, never inferred; see BODY_MAP_INTEGRATION.md.
   Facts must be explicitly recorded in authorized documents; use [] if truly
   missing, never infer medication status or allergy from a title. For known lab
   results include recorded units, values and source exactly where available.
   No attachment URLs, raw private payloads or storage paths. No emergency
   expansion or privately uploaded records unless explicitly shared by patient.
   A failed/partial query must raise; do not disguise it as an empty chart.
3. A: existing c_clinical_event(action,payload) records actor and scope and
   persists audit transactionally; only IDs/counts in C events. No full summary,
   result values or clinical notes in audit. Event failures fail the operation.
4. Concurrent permission changes: A and B must coordinate session/visibility/
   record-version changes with the read transaction (same row/advisory locking
   protocol) so the complete authorized snapshot remains valid through export
   authorization. C verifies scope again and checks the entire snapshot digest
   at download, not just records' timestamps. Test simultaneous permission
   revocation against the final production bridges before deployment.
5. Original report file viewing/download: remains B's authorized attachment
   service; never call general getRecord/getSignedFileUrl from C without the
   verified A/B patient/session/attachment policy. The optional Step 25 viewer supports the original authorized attachment bytes
   via B’s protected service; see REPORT_FILE_INTEGRATION.md for the proposed
   scoped metadata adapter and deployment requirements.
6. D still owns submit_affiliation_request and verification/approval. C's
   existing createDoctorProfilePort uses agreed D RPCs; no duplicate backend
   affiliation table or doctor self-approval.

## Export design
Preview token binds doctor actor, session, patient, workplace, 5-minute max
expiry (also bounded by session expiry), generation date and SHA-256 digest.
No new patient-record table, no clinical payload in preview metadata; table is
RLS-enabled with no client privileges. Server rechecks scope and complete
snapshot, authorizes at most one download per token, audits authorization,
and returns the same content. Changes cause SUMMARY_CHANGED, requiring a
fresh preview. UI verifies token, content, generation date and current route,
then renders the PDF with jsPDF. PDF is not stored or sent to AI. The audit is
authorization, not a guarantee that a user's browser actually saved bytes.
Downloaded copies cannot be revoked. Multilingual PDF fonts remain deferred;
non-supported characters fail explicitly, never get replaced silently.
Use maintenance to purge expired preview metadata in line with audit policy.

## Deployment sequence
After A/B confirmed, apply c_patient_read.sql after c_clinical.sql in a
reviewed Supabase migration. It intentionally refuses installation without
all required bridge names. Name presence alone is not proof of secure bridge
semantics. Review the security-definer owner, permissions, RLS, transaction
locks, audit, real target Postgres version and time zones. Use a disposable
integration database with fictional data. Verify patient/admin/anon denials,
other doctor/workplace/session, pending and quarantined and private records,
matching patient across all rows, consent changed between preview/download,
expiry, audit rollback, simultaneous exports, original content unchanged.

## Combined local rehearsal
The separate review patch composes B's current mock record instance into C:
only listDoctorTimeline is used for the small seeded demonstration. Patient
acceptance alone does not share a report. After sharing, the record becomes
visible in the doctor chart. Revoking sharing invalidates pending export.
C-authored sample notes are local demo records, not production B writes.
Existing B mock's pagination filters AFTER paging and is not a reliable
complete projection for a large dataset. No claim of real consent enforcement
or complete large-dataset summaries from this mock. Never use it for real
medical records. The actual production bridge must return the complete
authorized snapshot. D's pending requests in the rehearsal are in-memory;
approval still requires D's production implementation.

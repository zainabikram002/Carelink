# Module C F10 — original report preview (Step 25)

## Scope and current status
This implements the doctor chart/body map file preview and a typed protected
file consumer. It does not create a second storage system or new RPC. The
received Module B live adapter still has no implementation of protected
report listing/signing. Keep this feature gated in production until A/B
approve and test the real authorization and storage path.

The combined local rehearsal uses the exact bytes of newly uploaded
fictional files from B's existing in-memory upload/submission workflow.
Seeded metadata without a corresponding file explicitly shows no original
file. The rehearsal adds no production table, file bucket or RPC. Never
use real patient data in this preview. Mock data expires on reload.

## Team contract and production wiring
- Module A owns the actual verified doctor role, approved active workplace,
  normal care route, expiry, inactivity, role changes and revocation.
- Module B owns record_attachments, the private medical-files bucket, upload
  validation and the patient `api.records.getSignedFileUrl(attachmentId)`
  operation. Keep that patient contract unchanged. Doctor downloads use the
  separate scoped transport below. The authorized doctor attachment-list RPC
  is `b_list_authorized_report_attachments` with patient, session, workplace
  and record IDs.
- Inject `createSignedReportFilePort(transport, route, storageOrigin)` into
  ClinicalRecords.reportFiles for the actual A-authorized care route.
  Recreate the port on identity/workplace/session change. Do not create a
  mock fallback in Supabase mode. The body map uses the same optional port.
- `transport.listAuthorizedAttachments(scope)` adapts the existing B RPC.
  Scope keys: patientId, sessionId, workplaceId, recordId. Return those same four verified values,
  authoritative expiresAt (at or before session expiry), files array of
  {id, name, mime, size}. Return only attachment IDs explicitly associated
  with the current authorized active shared lab or patient-uploaded record.
  Return [] only for an authorized record that really has no attachment.
  The server must derive actor and effective scope from authenticated
  context, not trust client scope claims. Never issue links for pending,
  declined, quarantined or private content, admin or lab role, other
  patients, expired/ended routes, or unauthorized workplaces.
- The doctor transport's `getSignedFileUrl(id, {sessionId, workplaceId})`
  calls `b-report-download` with `{attachmentId, sessionId, workplaceId}`.
  Keep Module B's patient adapter call `{attachmentId}` unchanged. The Edge
  signer requires doctor route scope and the server derives and rechecks the
  authoritative A/C context; supplied IDs never grant access. It signs only
  the specific immutable authorized attachment and returns {url, expiresAt}.
  Recheck all access and audit file open/issuance on every request. Enforce
  TTL no more than 5 minutes and no longer than remaining session or
  attachment authorization. A/B coordinate transaction locks and invalidation.
  Keep storage paths, permanent links, raw credentials and clinical content
  out of attachment-list responses, logs and notifications.
- Configure storageOrigin from the trusted project's HTTPS origin (no path).
  This port expects an absolute signed URL under
  /storage/v1/object/sign/medical-files/ with a token on that origin.
  If the final B deployment has a different trusted URL shape, review the
  allowlist together rather than accepting arbitrary hosts or public paths.
  Preserve the original bytes and source; replacement content must have a
  new attachment identity/version. The server is the security boundary.
- MIME: application/pdf, image/jpeg, image/png. Size is exact byte count,
  1–10 MiB. The existing upload validation is authoritative; the client
  also verifies MIME/signature, exact declared size and stream bound.
  No direct URL is rendered; the file is fetched without credentials,
  redirects, local app caching or referrer. Use a local Blob URL in memory.
  For PDF the clinician opens the browser's built-in PDF viewer; JPG/PNG
  display inline. No embedded arbitrary HTML, public URL or bulk download.
- Read metadata first, sign/fetch requested file, recheck scope/list after
  bytes arrive, then display. UI refreshes on focus and every 15 seconds
  while visible, clears and revokes its Blob URL on close, local expiry,
  route change, unmount, failed authorization or removed attachment. This
  is periodic display refresh, not instantaneous server revocation. A/B
  Realtime invalidation needs team integration. A browser tab that already
  opened a PDF or a saved copy cannot be remotely recalled; a signed URL
  itself may remain valid through its TTL. No claim of DRM or immediate
  revocation. No emergency attachment access is introduced by this feature.

## Rehearsal validation
101 C standalone Node tests, 144 combined C/B tests (27 files), typecheck,
and browser test passed. The browser test submits a newly generated fictional
PDF from lab, accepts and shares it, uploads and shares a fictional PNG,
fetches the exact local bytes in scope, opens image on body map, revokes
local PDF URL on close and ends the chart. Native PDF rendering depends
on browser support; the automated test verified the PDF preview link and
original bytes, not the operating system's PDF viewer rendering.

No SQL migration in this step. Existing 29-group disposable C database
suite remains the last SQL validation. Live B protected file issuance,
RLS/storage policies, cross-role access, expiration and actual audit remain
release gates, not complete production claims.

## Phase 3.6C follow-up — pending A/B approval (2026-12-22)

The original five-minute signed-preview contract above is superseded **for
ordinary appointment doctor downloads only** by the reviewed security design.
C is prepared to call the dedicated `b_list_authorized_report_attachments`
RPC with patient/session/workplace/record UUIDs and the `b-report-download`
Edge function with attachment/session/workplace UUIDs. No patient-only signing
fallback, Storage path request, emergency authorization or browser service-role
client is introduced. UUIDs, response scope, active doctor account/workplace,
expiry, MIME, size and file signature are checked before display. The server
still owns exact grant authorization at every stage.

The requested server TTL is at most 60 seconds, bounded by session expiry.
The reviewed ae4a58c Edge implementation reported a conservative expiry bound
including a five-second clock allowance, not an exact token expiry. C accepts
that bound only up to 65 seconds from receipt and within the current authorized
metadata deadline; local preview deadline is at most 60 seconds from the signing
request start (earlier if any deadline is shorter). The viewer clears expired
previews on its local timer; actual timer delivery depends on the browser.
Late signer responses are rejected before fetching after local expiry or
cancellation, and bytes are reauthorized before publishing. This does not revoke an already-issued
URL or a downloaded file. A/B must confirm the final bound semantics and test
real Storage before enabling the viewer. Existing mock and separate emergency
preview policies remain unchanged. Keep the HTTPS origin and `medical-files`
allowlist until B's patient-upload mapping is explicitly agreed.

`AppointmentChart` now accepts optional `reportService` (transport and trusted
HTTPS origin) and passes the scoped port to the authorized chart. The current
Portal does NOT supply it. After the corrected combined candidate and A/B
release gate are approved, the Portal composer may inject the approved service
through this prop, with no replacement of C's chart closure or notification
implementation. A must retain the server default-off gate and prevent ticket
creation while disabled. B must fix the SQL field, encoding, bucket and SQL test
issues. The frontend checks are defense in depth, never an authorization grant.

# Phase 3.8D integration handoff

Started from review/phase37-combined at cf5c3f80766ebfcd2735238632df4009ba0bf8a0.
Reserved range 20261222143000–20261222143959 for D. No migration created or applied to hosted services. Confirm the ledger and dependencies with A before using this range.

## Evidence review

Main Admin → Verification queue → Doctors. Preview licence, degree or photo from the selected verification, never from a user or doctor ID. The current d_dashboard queue lists pending doctors. The resolver also permits info_requested if the queue returns it. The D queue adapter invokes a-doctor-evidence with verificationId and kind. It checks the active reviewer before requesting and after fetching. The A resolver enforces the case and role and audits access. Hospital administrators have no preview controls.

The preview accepts a 60-second response from the expected HTTPS storage origin and evidence bucket. It uses credential-free, no-store retrieval, rejects redirects, checks file signatures and caps streams at 10 MiB. A canvas shows the image or one PDF page at a time using a local PDF.js worker. No links or interactive PDF forms. Closing, navigating away, losing the session, hiding the page or reaching the time limit removes the preview. A previously issued URL remains usable until expiry.

Zayan should keep the server gate off until the approved environment has verified Admin origin, private bucket, scan/cleanup and reauthorization requirements. Test with fictional evidence, two Main Admin cases, a Hospital Admin denial, forced expiry, logout, tab hiding and a case decided in another session. Confirm the signed-link host matches the configured Supabase origin and the audit records contain no URLs. No hosted activation was attempted. Clinic documents require a separate approved interface.

## P0 handoffs

- A — Organization lists, verification review, staff assignment and individual account status use existing APIs. For hospital/lab suspension and reactivation provide an audited organization-specific transition with a reason, enforced scope and session invalidation. Individual account suspension is not an organization operation.
- A — Policy editing stays unavailable. Provide authorized settings reads, validated ranges, recent password confirmation bound to the exact action and an audited update. The existing update_platform_setting type has no corresponding implementation here.
- Fatima and Zayan — Confirm the recipient contract for durable booking, reschedule, cancellation and outcome events. C should identify the affected hospital in the same transaction and A should target only active admins of that hospital, deduplicate retries and deliver a refresh signal without patient identifiers, names or clinical details. D already refreshes on focus, reconnect, changes and foreground polling. Confirm delivery with two hospitals and a signed-out recipient. See ROUTES_D.md for the existing scheduling interface.
- D — Main Admin can filter emergency review states, flag events with reasons, filter audit metadata by actor and action, check integrity and record investigation notes on open flags. The exposed directory returns open flags only. Historical note reading, closing flags and hospital-level recent activity have no approved scoped interface in this baseline. Never use platform activity as a hospital fallback.

## Phase 3.8R-D review requests

- Fatima — Compared 3f53e5e2c12e9b77db9a62a6d2213f264e5f1089 and the newer A/C head a6c36525648d0facac42e24ba4305aea16c79f5d in isolated snapshots. Keep doctorId = doctors.id, not profiles.id or affiliations.id. Use the session hospital ctxId = hospitals.id for location_id. The C workspace projection separates doctorId from userId, and provider eligibility still requires active hospital privileges. Please retain these IDs and confirm notification recipients for bookings and outcomes with A.
- Zayan — Confirm evidence activation only after reviewing case status, expiry, revocation, upload scanning, origin and bucket controls. D now checks the authorized queue again after file transfer. The 60-second window is an upper bound. Newly shortened sessions reduce the preview lifetime. Permission denial must conceal the preview. The server remains responsible for every grant.
- A — Please confirm the Main Admin-only authorization and error contract for organization status, policy reads and password-confirmed writes, scoped investigation history and audited closure of an open flag. Existing add_investigation_note only permits creation against open flags. Distinguish forbidden, expired session and stale decision errors. No new RPC names assumed.
- A/C — Hospital recipients must lose access on role removal or suspension. Browser polling and active-screen notices do not guarantee persistent delivery. Verify delivery to the affected hospital only using two organizations and a status change while offline.

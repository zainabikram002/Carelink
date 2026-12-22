# Phase 3.7B P0 readiness matrix

**Candidate base:** `ae4a58ce7aebaae3e7cc6b84ca5da70843b563dc`  
**Module B baseline:** `29791ea7bd5a7724f444b536ce2492aa1d374f86`  
**Reference:** CareLink Master PRD v6, F2–F4 and Section 7.2; supplied Portal and laboratory HTML prototypes.

This matrix separates source implementation from runtime evidence. “Implemented, unverified” means the adapter, UI, SQL or Edge implementation is present, while the required P0 end-to-end path has not been independently demonstrated for this exact correction branch.

| PRD feature | P0 status | Evidence / remaining work |
| --- | --- | --- |
| Patient registration and identity (F2) | **Mock-only; live blocked** | Registration UI and mock registration exist. The live patient registration API remains pending; A’s approved identity, duplicate identity, consent, and account creation service is required. Do not persist raw identity numbers. |
| Patient authentication and route access (F1) | **Implemented by A; dependency** | B screens use shared guarded Portal routes. Sign-in, suspension, account status, and session behavior belong to A and are not certified by this B matrix. |
| Patient overview | **Partially implemented; unverified** | B profile and health reads exist. Next appointment and active medication data depend on C/shared APIs; access activity is pending. |
| Profile and identity changes | **Implemented with limits; unverified** | B profile read/update exists. Sensitive re-verification, consent history, active-session management, and deactivation require approved shared services. |
| Medical timeline, details, filters, attachments (F3) | **Implemented; partly verified** | B live adapter and SQL are present. Unit tests pass. Zayan reports accepted patient download authorization passed; full B SQL and browser suites still need results against this exact corrected checkout. |
| External patient report upload (F3) | **Implemented; runtime pending** | `b-external-upload` validates bounded multipart bodies and report type/content. It uploads to `b-private-reports`; the created active patient-owned attachment remains in that bucket. |
| Privacy and sharing | **Implemented; runtime pending** | B per-record visibility and quarantine RPCs exist. Verify that private records remain absent from every doctor read path under the current A/C contract. |
| Health/emergency profile | **Implemented in B; A dependency** | B profile read/upsert exists. Shared emergency access and some account/session controls depend on A authorization APIs. |
| Health card (F3) | **Blocked by A** | Issue/revoke/resolve token APIs are part of the shared A contract; B does not provide those live operations. |
| Patient access activity (F3) | **Missing live API** | `pendingB.getAccessActivity` remains pending; the UI cannot claim a live “who accessed my record” history. Requires A’s access-log API. |
| Patient notifications and inbox | **Implemented through shared A; unverified** | B lab writes use notification workflows and the shared notification adapter provides inbox/read actions. Delivery and access isolation need the combined runtime checks. |
| Lab identity verification (F4) | **Implemented with approved DOB path; unverified** | Live verification supports DOB and rate limiting. Last-four identity verification is fail-closed until A’s trusted identity service supports it. |
| Lab submit and patient pending inbox (F4) | **Implemented; partly verified** | Upload uses the `quarantine` bucket and pending reports remain outside the timeline. Zayan reports lab reservation concurrency passed; the corrected full SQL test has not yet been run here. |
| Accept/reject and duplicate acceptance (F4) | **Implemented; partly verified** | Acceptance moves the object from `quarantine` to `medical-files`, preserves the attachment ID, and creates one record. Zayan reports reservation concurrency passed; the full duplicate-acceptance/lifecycle test still needs a result for this branch. |
| Cancellation, expiry, and purge (F4) | **Implemented; runtime pending** | B lifecycle RPCs and purge/reaper functions exist. Verify exact migration sequence, storage cleanup, recovery, and notification behavior in the independent disposable environment. |
| Patient report download tickets | **Implemented; partly verified** | Browser request remains `{ attachmentId }`; patient uploads use `b-private-reports`, accepted lab files use `medical-files`, pending lab files use `quarantine`. Patient ticket, confirmation, and expiration diagnostics were independently exercised by Zayan per handoff. |
| Doctor report downloads | **Disabled** | Keep the server feature gate off until A/C authorization, database and concurrency tests, and Deno runtime checks pass. |

## Storage bucket map

| Workflow | Upload bucket | After acceptance | Attachment metadata bucket | Download path |
| --- | --- | --- | --- | --- |
| Patient external upload | `b-private-reports` | No lab acceptance transition; it is a patient-authored active record | `b-private-reports` (default set by the attachment schema) | Patient ticket can sign `b-private-reports` for an active owned record |
| Laboratory submission | `quarantine` | Storage object is moved to `medical-files` by the acceptance orchestrator | `quarantine` while pending; `medical-files` after finalization | Patient ticket can sign pending `quarantine` attachment or active accepted `medical-files` attachment |

The current ticket migration permits both patient-owned buckets (`b-private-reports` and `medical-files`) and the pending inbox bucket (`quarantine`). The doctor path is limited to `medical-files`. No shared migration was changed for this bucket review. Zayan owns any required forward-only migration correction; the above mapping should be confirmed against his disposable database output before integration.

## Verification notes

- Available candidate checks after the targeted code edits: TypeScript, ESLint, full Vitest (290/290), report-download Vitest (12/12), Portal production build, and the doctor Node suite (84/84) passed. The focused signer test covers the conservative reported expiry and latency/skew rejection bound.
- Zayan’s reported PostgreSQL 15.20 / Deno 2.9.9 checks and the two Module B browser tests are independent handoff results, not executions performed by this checkout.
- PRD reference for B scope: F2–F4. Relevant safety checks include Section 7.2 items 16–23 (ownership, pending/declined visibility, duplicate acceptance, lab isolation, file type/size and signed URL expiry).

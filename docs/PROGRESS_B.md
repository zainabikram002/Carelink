# Module B — Progress

**Owner:** Zainab
**Branch:** `feature/patient-lab`
**Baseline:** `dd064b5da404df12b3679bb0f39db83a527f7d21`
**Updated:** 2026-12-19

This file distinguishes B-owned source implementation and local tests from shared dependencies and runtime verification. PRD v6 is authoritative.

## Completed B-owned source work

- Patient registration screen and validation; patient workspace, profile, health profile, records timeline/detail, privacy/quarantine and correction request UI and adapters.
- Patient record JSON/PDF/CSV export and account JSON/PDF export for available B data, including SHA-256 PDF footers.
- Laboratory portal lookup, duplicate-confirmed submission, organization-scoped history/cancellation, patient decision inbox, acceptance/decline and notifications integration through the existing notification API.
- B-owned migrations, submission/upload/decision/download/purge Edge Function source, attachment authorization and storage lifecycle orchestration. Acceptance copies from private `quarantine` into private `medical-files`, verifies SHA-256, finalizes metadata, then attempts source cleanup. Purge dispatch selects the candidate bucket/path and matching marker RPC for `purge`, `rollback_move`, and `cleanup_source`; failures are returned for retry.
- File extension/MIME/signature and size validation for allowed uploads. PRD §3.1 (p.17) specifies magic-byte validation, 10 MB cap, private storage, random paths, and five-minute signed downloads; it does not specify a malware-scanning service.
- Tests for patient/lab mock flows, validation, exports, adapter calls, lookup throttling, acceptance orchestration and purge dispatch/failure paths.

## Incomplete B-owned functionality

- **F2 live patient onboarding:** UI and approved `register_patient(payload)` / `transition_minor_to_adult(patient_id)` adapter calls exist. Live signup, consent version persistence and sensitive-field re-verification cannot be completed until the shared authenticated registration and identity-hashing interface is available. Minor registration fails closed without approved guardian verification/linking.
- **F3 patient access activity and account settings:** mock/activity and inbox behaviors exist, but live access history, consent history, active-session management, password/phone recovery and deactivation need shared APIs described below. `ModuleB.patient.getAccessActivity()` is in the approved API contract and mock, but no `v_patient_access_log` view definition exists in the available repository; B must not guess its schema or replace its patient-level authorization. Changing email remains fail-closed pending auth support.
- **F3 health card:** UI/mock opaque token exists; live token issue/revoke/resolve is not implemented in B because the approved token API is A-owned.
- **F3 sharing/security enforcement:** B self-scoped RPC source exists, but end-to-end provider access enforcement is not verified until shared active-session/security functions are present and the migrations run.
- **F4 last-four identity confirmation:** mock supports the fictional alternate; live path supports DOB only. B must not store or compare raw identity digits. Live last-four remains unavailable until an approved trusted verifier is supplied.
- **F4 lifecycle runtime:** source and unit coverage exist, but database migration execution, Edge runtime, actual private Storage operations, expiry/purge schedule execution and signed URL expiry have not been verified against Supabase.
- **F3 P2 data export:** patient record export includes the patient's shared and private timeline records in JSON/PDF, with a SHA-256 footer; account export also includes available B-owned profile, health profile, pending report metadata, active records and attachment metadata. PRD §3.3 and F3 specify records in JSON plus PDF, not attachment bytes, so attachment-byte export is not treated as a missing requirement. Shared access/consent/session data are not available through current approved APIs.

## External dependencies

- **Module A (Zayan):** authenticated patient signup boundary; trusted identity hashing and last-four verification; guardian verification/linking and adult transition; active-role/session/security helpers; audit and notification services; health-card token issue/revoke/resolve; patient access-log view; consent history; password/phone recovery, active-session and deactivation APIs. B implementations must fail closed when required checks are absent.
- **Module C (Fatima):** doctor-authored clinical records, active medications, appointment data/booking route, episodes and clinical filter values. B owns patient shell/link integration only; booking and doctor workflows are not B responsibilities.
- **Module D (Ayesha):** shared design-system/shell integration and display of B lookup security events in admin monitoring. B owns patient/lab screens and B lookup event generation.
- **Shared runtime/operations:** disposable Supabase/Postgres, migration runner, Deno/Supabase Edge deployment and secrets, private Storage, and configured scheduler invocation. No production database was accessed.

## Verification

Latest local full check (Module B worktree; run 2026-12-19):

- `npm.cmd test`: **114 passed across 15 files**.
- `npm.cmd run typecheck`: **passed**.
- `npm.cmd run lint`: **passed** after removal of an unused import in the purge function.
- `npm.cmd run build`: **passed** for portal and admin; build-isolation tests **2 passed**.
- `git diff --check`: **passed**.
- Focused storage tests: **9 passed across 2 files** (acceptance orchestration and purge dispatch).

These results verify local tests/builds only. Supabase SQL/pgTAP, deployed Edge Function execution, actual Storage lifecycle, scheduled expiry/purge, Playwright browser flows and production behavior remain **unverified**.

## Git snapshot

At the documentation reconciliation, branch `feature/patient-lab` tracked `origin/feature/patient-lab` with zero commits ahead and zero behind. The working tree contained uncommitted B-owned changes; see the session report for the complete status list. No commit or push was made.

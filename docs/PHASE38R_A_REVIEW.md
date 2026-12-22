# Phase 3.8R-A — P0 security continuation

Baseline: `cf5c3f80766ebfcd2735238632df4009ba0bf8a0`.
Reviewed A/C implementation: `3f53e5e2c12e9b77db9a62a6d2213f264e5f1089`
and descendant `a6c36525648d0facac42e24ba4305aea16c79f5d`.
Work branch: `feature/phase38r-a-services`.

## Implemented in this continuation

Added A migration `20261222141100_a_admin_evidence_confirmation.sql` after
patient access activity `20261222141000` and before B's reserved
`20261222142000` range. The Admin evidence Edge flow now rechecks the active
Main Admin login, Admin site, pending verification and exact unchanged private
object after signing. A failed or changed final check suppresses the URL. The
existing 60-second signed URL and default-off gate remain. The new RPC returns
only a boolean and records a separate delivery-confirmation audit event.

This migration depends on A's existing login/evidence schema through
`20261219122600_a_evidence_access.sql`; it does not depend on B, D or C SQL.
It is additive and does not edit previously named migrations.

## Owner and dependency review

- **B / patient enrollment:** B's latest enrollment handoff still requests
  A's trust-boundary decisions. The current frozen patient payload contains
  raw identity and password and cannot be forwarded to a transaction. A/B
  must first approve the service/receipt, identity types and normalization,
  authoritative consent version source, retry/duplicate behavior and whether A
  or B writes consent rows. Until that reply and shared contract approval,
  there is no live patient transaction or A/B bridge migration. Adult-only;
  minors remain disabled.
- **C / doctor workspace:** reviewed `3f53e5e` and its continuation use the
  exact appointment grant for clinical writes and server-derived workspace
  projection. The adapter reads confirmed professional identity and keeps
  credentials out of evidence payloads. A's doctor evidence staging and C
  completion remain default-off pending evidence scanning/quarantine, rate
  limits, orphan cleanup and isolated Auth/Storage/SQL verification. No
  enrollment privilege is granted here.
- **D / organization and policy administration:** existing A suspension and
  reactivation APIs act on user profiles. They are not organization status
  controls. No D-approved organization operation, policy key schema, or
  action-bound reauthentication contract was present; no new mutation was
  invented. D's evidence screen must call the gated `a-doctor-evidence`
  function and display only its short-lived URL.
- **C and D / hospital booking notices:** the current booking refresh is
  foreground UI feedback, not persistent delivery. A durable event needs an
  agreed event key, recipient derivation, notification type/payload allowlist,
  retry/idempotency and delivery/read contract. No push or hosted event path
  was introduced.
- **B/C/D / emergency:** A currently binds emergency sessions to a resolved
  patient QR reference and sends metadata-only patient/Main Admin inbox
  notices. Emergency-contact account ownership and Hospital Admin recipient
  eligibility are not defined by current schema/contracts. B must define
  verified patient matching and per-category reads; D must approve workplace
  recipients; contact delivery requires a separate approved channel. No
  recipient broadening occurred.
- **B / lab Edge:** source review shows patient decision operations remain
  routed through the storage orchestrator and bounded JSON helper. This
  environment has no `psql`, Deno, Docker or Supabase CLI, so disposable SQL
  and Deno runtime verification is not claimed. Run B's lab decision,
  attachment authorization and Edge test suites with disposable PostgreSQL
  and Deno before release.
- **Production site isolation:** this branch retains the split Portal/Admin
  entries, separate Auth storage keys, Admin evidence module placement and
  strict site checker. Re-run `scripts/check-carelink-sites.mjs` and inspect
  both production bundles on the final candidate.

## Verification state

The focused Admin evidence tests passed 8/8. Full Vitest passed 343/343 across
48 files. Strict TypeScript, ESLint, both production builds, 4/4 build
assertions, and both strict Portal/Admin site-isolation checks passed.

The disposable PostgreSQL 19 binary was available through the repository's
embedded test package, but the combined rehearsal stopped before applying any
SQL: the approved baseline's unchanged `20261219121700_a_enrollment_service.sql`
did not match the older `PHASE37A_MIGRATION_REHEARSAL.csv` digest. No digest
was bypassed or rewritten. The new rollback-only SQL test therefore remains
unexecuted. Deno is not installed, so the B lab decision Edge runtime also
remains unverified. No hosted migration, deployment, integration merge, push,
P1/P2 activation or AI work was performed.

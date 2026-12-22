# Module A progress — Phase 3.9A

## Current state

- Branch: `feature/phase39-a`
- Baseline: `97b2d9d2bf88e9336e9b96eff40178ea39fe604b`
- Early shared interface checkpoint: `198623945d4b1366e7636f8eae26d32e0a632a32`
- Phase 3.9 implementation is locally complete for review; new migrations are not registered or hosted.

## Implemented

- Default-off Portal adult patient enrollment Edge boundary; confirmed Auth identity and phone, server-side CNIC/passport normalization and HMAC, exact consent versions, rate limiting and idempotency fingerprint passed to B transaction.
- Authoritative enrollment policy/version guard and transactional consent validation helper.
- Default-off doctor enrollment context endpoint for confirmed identity and approved hospital choices.
- Main Admin action-bound fresh-password operation challenge and service-only confirmation for organization status, policy version, and investigation closure.
- Exact emergency session/category helper and scoped durable notification fanout for matching hospital admins.
- Phase 3.9 migration digest ledger and rehearsal runner ordering support.

## Live gates and owner dependencies

- Patient enrollment remains disabled until Zainab confirms and implements the B transaction signature, duplicate ownership behavior, schema fields, consent ledger behavior, and disposable DB integration tests.
- Doctor enrollment remains disabled until Fatima integrates the context and confirms evidence path/receipt integration; evidence scan, quarantine, retention and cleanup remain required.
- Main Admin UI integration requires Ayesha to consume the operation interface. D must confirm the policy controls and investigation workflow.
- B must call the emergency category helper using row-derived patient/category, and D must confirm emergency notification presentation and recipients.
- C/D must verify hospital appointment notification coverage and reschedule semantics against the transactional booking bridge.
- No live migration, production deployment, or live enrollment was run.

## Verification

- Vitest: 356/356 passed.
- Focused enrollment/login guard: 19/19 passed.
- ESLint: passed.
- TypeScript: blocked by existing missing `pdfjs-dist` dependency in `src/areas/admin/evidencePdf.ts`.
- Combined PostgreSQL rehearsal: blocked before migrations by stale Phase 37 digest for `supabase/migrations/20261219121700_a_enrollment_service.sql`; file left unchanged.
- Production build: portal build completed; admin build blocked by missing `pdfjs-dist`.

## Next

1. Get B/C/D owner review of `PHASE39A_INTERFACE_DECISIONS.md` and confirm the exact handoffs.
2. Resolve the existing baseline rehearsal digest discrepancy and run Phase 38 then Phase 39 in disposable PostgreSQL.
3. Add B transaction and D/booking integration tests after owners confirm contracts.
4. Keep all gates disabled until required live activation verification is complete.

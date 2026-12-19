# Team review · Phase 0

**Suggested PR title** — Prepare the shared CareLink foundation and proposed v6 contracts

Two static role previews, one typed adapter boundary, canonical fictional IDs and a default-deny database baseline are ready for review. Do not enable feature work from an unreviewed contract. No shared database changes, sign-in, live RPCs or team approval are implied.

## Review by owner

- [ ] **Zayan (A)** — Confirm core IDs, assignment contexts, auth site binding, audit fields and the SQL checks. Coordinate the seed and the internal function signatures.
- [ ] **Zainab (B)** — Check identity, guardian, record and file DTOs, visibility rules, lab confirmation and pending report IDs.
- [ ] **Fatima (C)** — Check booking payloads, C's later appointment FK, access lifecycle, clinical writes through B and both workplace links.
- [ ] **Ayesha (D)** — Review temporary token values, route boundaries, F6 tables and decisions, metadata-only views, both build outputs and headers. Replace the temporary preview during shell work.
- [ ] **All** — Compare against the current team repository, run both previews and tests, approve the remaining decisions and record the agreed base commit before freezing interfaces.

## Resolve together before freezing

| Issue | Proposed handling | Affected |
| --- | --- | --- |
| The HTML sample uses B+ and offers identity-based patient sign-in. | Use O-negative, severe penicillin allergy and F1 email/password/role. Doctor licence and affiliation reviews run in parallel. No admin signup. | A, B, C, D |
| F7 and the early matrix abbreviate private emergency access. F8 and test 11 require three steps. | Summary, justified shared expansion, then reauthenticated private category access. §4.4 lacks a category parameter and doctor close-out RPC. Agree how to pass the category and submit the 24-hour outcome before enabling either. | A, B, C, D |
| §3.1 calls for idempotency keys for booking and lab decisions. §4.4 omits these arguments. | Keep the current call signatures. Agree on server-derived retry identities or a reviewed transport addition. Enforce uniqueness and transactional locking regardless. | A, B, C |
| §4.4 omits several client reads and identity checks. | Confirm proposed client DTOs, list/read methods for slots and incoming reports, sensitive-change reverification, guardian registration, and an opaque server-bound proof for identity-confirmed emergency and lab actions. A hash of the full identity cannot verify the last four digits alone. Start with DOB confirmation. | A, B, C |
| A verification request and its organization each carry a status. | A's verification transaction must update both consistently. Agree on approval, suspension and initial pending-organization creation. D consumes metadata. | A, D |
| Optional screens exist in the prototype. | Enforce the §0.5 P0 gate. Leave MFA, lookups, record versions, advanced rescheduling, handover, body map and exports inactive. | All |

## Integration sequence

1. The initial team commit 3051ad1 contained only README.md. This proposal keeps that commit as its base. Check for any subsequent changes on main before review.
2. Have the team review [contracts](RPC_REFERENCE.md), [routes](ROUTES.md), [fixtures](../supabase/seed/SEED.md) and [checks](SECURITY_TESTS.md). Review the foundation commits separately from Day 1 auth changes on `feature/core-security`.
3. After agreement, use the four assigned feature branches from the approved base. Day 1 covers runnable mocks and guards. Day 2 covers real P0 APIs. Day 3 requires a live cross-site journey and isolation. Days 4 and 5 cover security QA, deployment verification, reset and rehearsal.

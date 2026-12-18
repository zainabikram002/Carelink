# Zayan · Module A · Day 1

**19 December 2026, Asia/Karachi** — Work on `feature/core-security` based on `chore/foundation` at `16261fe`. Zayan requested local development ahead of GitHub integration. Contracts remain proposals. Day 1 preserves the proposed contract, migration history and other owners' adapters.

## Current milestone

- `f30501d` adds the development-only auth adapter. The implemented mock methods are `signIn`, `signOut`, `getSession`, `resolveActiveRole`, `switchRoleContext`, `requestPasswordReset`, `resetPassword` and `verifyOtp`. Consent and non-auth feature APIs remain pending.
- `39b58ac` preserves known-account failure counts across reloads in the current tab.
- `50ebc3b` adds the two sign-in screens, `SessionProvider`, `useSession()`, `RequireRole`, 403 handling, sign-out, Switch access, the idle warning, password recovery and Playwright coverage. Temporary role destinations clearly label unfinished dashboards.
- The mock checks role assignments, account status and organization relationships using the shared fixtures. Credentials never enter session storage. The recovery password exists in memory only. Session storage and in-memory audit events provide no server security. Production mode cannot sign in yet.
- Test results are recorded in [SECURITY_TESTS.md](SECURITY_TESTS.md). Follow [DEMO.md](DEMO.md) to exercise each website.

## Integration and remaining work

1. Ayesha can replace the root landing page and temporary UI with the shared kit. Zainab and Fatima supply the two signup forms. Each owner mounts protected routes within the matching guard and consumes the active context from `useSession()`.
2. Review whether laboratory staff should use the 15-minute staff timeout. Agree on a live idle-session refresh operation with A, B, C and D. The current mock-only activity hook is separate from the clinical `touch_session` RPC. Keep that distinction in the live design.
3. Next, implement the local server-side auth and role checks, tested default-deny RLS and the login guard. Include common-password rejection, true server lockout and immutable event logging. Follow with access sessions, QR, emergency, notifications, seed and integration tests. No real Supabase project or GitHub operation was used in Day 1.
4. Review the shared interfaces and the clinical access boundaries with the team before merging. The initial remote README has been incorporated.

## Phase 0 archive

The foundation proposal on `chore/foundation` predates Day 1. Team approval remains outstanding.

## Completed

- Read the shared instructions, all 40 v6 PRD pages, and inspected the five embedded HTML pages, styles, interaction logic and project documentation.
- Prepared the shared React 18 toolchain and two independently runnable previews. Ayesha owns final shells, components, deployment and the design system.
- Proposed the [typed APIs](RPC_REFERENCE.md), [routes](ROUTES.md), canonical fixture IDs and shared error/status sets. Added a development adapter boundary, site-specific Supabase client configuration and safe missing-configuration behavior.
- Created the 22-table core migration and local SQL checks. No shared database writes. No active policies granting access.
- [Local checks](SECURITY_TESTS.md) passed after resolving the lockfile and artifact scan issues. Live integration and PRD §7.2 sign-off are pending.

## Phase 0 implementation boundary

At the foundation commit the previews had no credential forms, session guards, application RPCs, live seed or dashboards. A resettable factory reserved IDs for each owner's data. The Day 1 branch supersedes the preview behavior described here.

## Git handoff

The original project was prepared locally. The review branch is based on the team repository's initial README commit 3051ad1. The foundation remains a proposal pending all four owners' review.

| Commit | Change |
| --- | --- |
| e8094ac | Instructions, ignores and environment example |
| abea776 | Shared tools and directory structure |
| 77bfad8 | Lockfile correction and client configuration checks |
| 4137da5 | Proposed contracts, adapters and fixture IDs |
| a861841 | Two previews, Vitest and Playwright checks |
| 36e6300 | Core schema and SQL tests |
| b80ef5e | Production isolation checks and Netlify headers |

Use git log --oneline for the current branch tip.

See the [team review checklist](FOUNDATION_REVIEW.md) for open foundation decisions. Optional work remains behind the Day 3 gate.

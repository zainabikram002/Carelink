# Module A review — AI quota migration promotion

Candidate: `integration/team` at `42d6e7eef36d5cfc95334fb08be16aadcf060f26`.

## A review

The additive SQL uses a private RLS-protected counter table, revokes direct table access, exposes only an authenticated security-definer reservation routine, revalidates the current Portal login and role, restricts the task list by role, serializes reservation updates, and uses UTC minute/day windows. It does not store prompts, clinical text, record identifiers, or provider responses. The Edge function independently checks authorization before quota reservation and rechecks the same live identity/role/context after the provider call. The hosted function was deployed separately with JWT verification enabled and `CARELINK_AI_HOSTED_ENABLED=false`.

**Module A security review: conditional approval for promotion preparation only.** Per the latest user instruction, Module C accepts these quota values for disabled integration testing only; this does not approve the full task contract or production activation. Module B's review remains outstanding. Do not apply this migration or enable AI until the reservation RPC abuse path, bounded counter retention, and provider spend controls are resolved. The current RPC is executable by `authenticated`, so a caller can bypass the Edge origin and exhaust the shared global quota. It should become service-role-only, with the Edge passing a caller-bound login identifier and SQL rechecking the live portal session and role. The table stores each user's stable UUID in `scope_key` and has no cleanup or expiry. Proposed bounded retention is 48 hours after the last UTC quota day; this requires an owner-approved cleanup schedule and disposable rehearsal. Direct authenticated calls currently make the global 30/minute and 250/day limits a shared availability/spend concern.

## Promotion mapping

- Historical reviewed deployment: 46 migrations, unchanged source SQL.
- Supplemental candidate: `supabase/migrations/20261223100000_b_ai_presentation_budget.sql`.
- Source remains byte-identical at `supabase/migration-sources/ai-review/20261223100000_b_ai_presentation_budget.sql`.
- Supplemental deployed version: `20261223100000`, after `20261222156200`.
- Supplemental source SHA-256: `see docs/HOSTED_MIGRATION_PROMOTION.csv row 54`.
- Supplemental deployable SHA-256: `see docs/HOSTED_DEPLOYABLE_MIGRATIONS.csv row 47`.
- The manifest now describes 54 reviewed source inputs and 47 deployable SQL files. The existing eight-input report/security atomic cutover mapping is untouched.

## Verification evidence and limits

The exact promotion package was rehearsed on disposable Windows PostgreSQL 19.0 after adding the AI quota regression. `node scripts/promote-hosted-migrations.mjs` passed with 54 source inputs, all source digests valid, the eight-input cutover preserved, and 47 deployable migrations. `node scripts/rehearse-promoted-migrations.mjs --phase38 --phase39 --phase39-d --promoted-deployment` passed: 47 migration files applied, 34 SQL test groups passed, 0 failed, process exit 0. The new AI SQL regression checks five-per-minute allowance and sixth denial, role/task denial, unbound and suspended users, private-table access denial, and global daily exhaustion. The candidate's existing AI review also records 51 focused Vitest tests across five files. These are local results, not hosted migration or live Gemini verification. No hosted migration was applied.

## Required follow-up

1. Module B approves the task allowlist and per-account limits.
2. Module C approves doctor tasks and the clinical workflow contract; its quota-value acceptance is limited to disabled integration testing.
3. Add a service-role-only reservation path that revalidates the caller-bound live login in SQL.
4. Agree and rehearse the proposed 48-hour counter retention/cleanup schedule.
5. Configure Gemini provider spend budgets/alerts in the approved provider project before any live call.
6. Keep browser and server flags false until separately authorized activation checks pass.

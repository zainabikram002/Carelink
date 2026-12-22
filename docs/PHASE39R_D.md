# Phase 3.9R-D · correction review

## Follow-up review against A 9a1ccd6f3a8bb5e952e1f6917a17999fb9275c65

D approves retaining **20261222154000** in the combined migration order.
A approved both trigger removals in PHASE39R_A_HANDOFF.md. Retain C's
workplace-scoped private booking delivery only. The SQL tests verified
trigger removal, private-table restrictions, scoped acknowledgement and
denial after assignment revocation. This approval does not authorize
hosted application. Keep hospital emergency fanout disabled until an
authorized workplace-specific delivery path is reviewed.

The original SQL failures below are resolved **in the isolated candidate**
with A 155100 and B 156000. D does not carry those migrations. D now
explicitly allows only organization status and investigation closure in
its action type, so adding a new action to A cannot silently expand D.
Local-only operation gates remain unchanged.

### Numeric policy decision for Zayan

PRD v6 page 15 requires password confirmation and audit for changes.
The PRD gives operating values but does not approve the proposed minimum
of 1 or arbitrary changes within these ranges. Preserve the defaults.

| A setting | Tested SQL bounds | PRD and runtime review |
| --- | --- | --- |
| access_idle_minutes | 1–15 | Clinical access expires after 15 minutes idle with warning at 13. Authentication idle limits are separately 30 for patients and 15 for doctors/admins. |
| emergency_minutes | 1–120 | Two hours maximum. A 155300 line 94 still computes a fixed two hours. |
| evidence_mib | 1–10 | PRD file limit is 10 MB. A doctor enrollment stage.ts line 3 uses 10 MiB (10,485,760 bytes). Confirm units and file scope before approval. |
| login_attempts | 1–5 | Five failures in 15 minutes trigger a 15-minute lock. A auth migration 20261219010000 lines 220–224 hard-codes these values. |

A 155100 validates provisioned rows and prepares, confirms and audits changes.
D tested 0, 1, maximum and maximum plus one for every key. These are
storage checks. A's handoff explicitly leaves provisioning and runtime
wiring pending. No other server consumers of those four keys were found.
Clinical access still uses fixed idle checks in 20261219020000 and
20261219090000. Please confirm units, warning behavior, permitted ranges
and enforcement across all readers with changed-value tests before enabling
any edits. Numeric writes and policy publication stay disabled.

### Reproduction

Use an isolated A archive with D changes overlaid and B migration 156000
from 95d690be59a3c43246bfd2be52a9ce4a2598ea81 as pinned by A. Use A's
disposable --phase38 --phase39 runner with D's SQL fixture after each
matching A scenario plus a sixth carelink.test_case of bounds. Do not
run the bounds case without A 155100. All 36 groups passed with 49 inputs.
Both organization scenarios suspend and reactivate using distinct challenges
and assert old staff sessions stay ended. Closure checks the receipt,
resolution timestamp and note. Stale state, expiry and replay are denied.
No hosted sessions, credentials, services or deliveries were tested.

D branch passed typecheck, lint, 383 Vitest tests (89 focused), 11 mock
and 9 intercepted browser scenarios, both builds, four artifacts and four
offline release checks. The isolated candidate passed typecheck and 387
Vitest tests. Strict isolation passed in both trees with zero foreign
modules across 34 Portal and 7 Administration chunks.

## Earlier findings on the original review baseline

Baseline 7b2541ffc65da888000c336877124480b22c89b8. Supersedes the
provisional contracts in PHASE39_D.md. No D migration required. Reserve
20261222157000–20261222157959 for D. Release blocked.

## A handoff

Checked A's confirmed interfaces at 9f5bc4841408b9241f8ffa9e9108795b058d94c9.
D uses supabaseA.adminOperations for preparation, password confirmation via
a-login-guard and reads. Require a fresh challenge, same active reviewer
and a receipt matching the exact operation ID, target and outcome. History
uses p_flag_id and nested ordered notes. Strip entity and author identifiers
before caching. A resolved flag offers no close action.

In 20261222150100_a_admin_operation_authorization.sql PostgreSQL reports
42702 on line 199 (returning kind) for flag closure and line 209
(result=result) for hospital and lab suspension. A should qualify the flag
column and rename the local result variable in a corrective migration.
Do not edit published history. Retest successful receipts, replay denial,
workplace session termination, reactivation, and closure notes after repair.
Preparation denied Hospital Admin. Expiry and stale-state cases passed.
A successful confirmation was never reached in SQL. The browser checks
and simulated receipts cannot establish successful live mutations.

PRD v6 page 15 requires password re-entry and audit for platform_settings
(session lengths, emergency limits, file limits and lockout thresholds).
A exposes enrollment policy versions and hashes only. Show these read-only
in local rehearsal. Numeric controls require A's supported keys, bounds
and audited update contract. Publication requires verified authoritative
text and matching digest. Keep both disabled. No production activation.

## C handoff

Retain the combined Admin-only RPC allowlist and full scope cache key.
Use C's private feed alone. No generic inbox or duplicate fanout. The
combined delivery SQL and C scoped feed passed. Hospital emergency delivery
still needs an approved workplace-scoped contract and owner review of 154000.
No hosted trigger or delivery changes.

## Local verification

- npm run typecheck and npm run lint passed. npm test passed 380/380,
  including 86 focused src/test checks. Both production builds passed,
  4/4 artifact and 4/4 release checks. Strict checker found zero foreign
  modules in 34 Portal and 7 Administration chunks.
- Chromium passed 11/11 mock D scenarios and 9/9 intercepted setup cases.
  Includes keyboard dismissal, focus restoration, role boundaries, denied
  evidence preview, masked cancellation, schedule refresh and logout.
- Temporary local copy of scripts/rehearse-phase37.mjs with --phase38
  --phase39 and five additional cases below applied 43 inputs to disposable
  PostgreSQL. 19 groups passed, 5 failed. Three A confirmation failures above
  plus existing B registration 22P02 and emergency fixture 23514. RLS enabled
  on 41/41 public tables. No hosted Auth, Storage or database verification.

To reproduce, add this loop to a disposable runner copy after Phase 39
inputs and before B tests. The fixture rolls back and the runner rolls
back any failed case. Use only the embedded local database.

```js
for (const scenario of ['hospital','laboratory','flag','stale','expired']) {
  console.log(scenario)
  await client.query("set carelink.test_case='" + scenario + "'")
  await check('supabase/tests/d_admin_confirmation.sql')
}
```

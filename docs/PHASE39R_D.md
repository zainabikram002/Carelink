# Phase 3.9R-D · correction review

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

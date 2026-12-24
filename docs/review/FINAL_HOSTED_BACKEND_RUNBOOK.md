# Final hosted backend runbook

**Reviewed source:** `integration/team` at `efd1ecaf0451da52966c6ac841b171ff1a6561f4`.
**Project:** CareLink Supabase `oraqeznveveqgqumrjyl`.
**Status:** doctor recovery is prepared behind an exact Auth UUID allowlist;
doctor enrollment remains blocked by scanner infrastructure. Gemini activation
is documented but not performed. Patient records and hosted data were not changed.
The last observed Supabase server AI gate was false. Netlify's current Portal
build-variable value was not inspected in this pass.

## Doctor password recovery

The flow follows PR #18's native Supabase recovery-link design. It uses a
non-persistent Auth client, requires a confirmed non-anonymous Auth identity,
checks the recovered UUID against one configured UUID, and signs out after the
password update. It does not create an Auth user, assign a role, or call doctor
enrollment.

1. Fatima privately supplies her exact existing Auth email and UUID. Confirm the
   UUID from the existing Auth row; do not provision a replacement account.
2. In the Portal build environment, set `VITE_C_DOCTOR_RECOVERY_USER_ID` to that
   UUID. It is intentionally blank in `.env.example`; blank or malformed values
   hide the recovery link and deny recovery. Do not add Fatima's email or UUID to
   source control, logs, screenshots, or a public issue.
3. Add the exact Portal URL
   `https://carelink-portal.netlify.app/recover/doctor` to Supabase Auth's
   allowed redirect URLs. This uses the team's documented Portal origin and
   exact callback route. Do not enable doctor enrollment as part of this change.
4. Coordinate the Portal build with Fatima. Fatima requests a link using her
   existing email and opens it herself. The recovery page accepts only that
   configured UUID. Fatima enters and confirms her own new password.
5. Verify that the temporary session signs out, then have Fatima sign in through
   the ordinary doctor sign-in page. Because her doctor role is not assigned,
   ordinary doctor access may still be rejected; password recovery must not
   change that state.

## Phone, scanner, and doctor enrollment readiness

Doctor enrollment is **not ready**. Hosted checks previously showed the scan
gate and doctor evidence-review gate disabled, with no scanner HTTPS URL
configured. Keep them disabled. A clean worktree or passing local test does not
clear these hosted requirements.

Before any doctor enrollment activation, the infrastructure owner must approve
the managed scanner host and HTTPS route, provision the worker token without
printing it, and run synthetic clean, detected, invalid digest, altered digest,
wrong token, timeout, and worker-outage cases. Confirm failed scans create no
Storage objects or verification rows. Then verify Fatima's confirmed email and
phone through Supabase Auth, and use the reviewed stage and completion
transaction. A scan result alone does not approve a licence or assign the role.

The current route supports Supabase phone-change OTP but this runbook does not
claim live SMS readiness. Confirm Auth phone confirmations, provider settings,
Fatima's controlled destination, and delivery before any phone test. No OTP may
be requested from or recorded by an operator; Fatima enters her own code.

## Controlled hosted Gemini activation for Zainab

Do not enable either gate until Zainab confirms the exact model, approved Google
AI Studio project, current model limits, monthly project spend cap, billing
alerts, and who monitors them. Gemini limits vary by model and project; check
the current AI Studio values before the first call. Google's Project Spend Cap
is a cost control with enforcement latency, so keep billing alerts and the
CareLink request budget in place as separate controls. [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits),
[Google AI Studio Project Spend Caps](https://blog.google/innovation-and-ai/technology/developers-tools/more-control-over-gemini-api-costs/).

### Pre-activation checks

1. Confirm the Portal origin in Supabase is the exact production HTTPS origin.
   Administration must remain separate. Keep `GEMINI_API_KEY` and `GEMINI_MODEL`
   server-only; do not put either value in Vite, Netlify frontend variables,
   source, or logs.
2. Confirm `b-ai-insights` is the reviewed hosted generic-order implementation
   and `verify_jwt = true`. Deploy that reviewed function only if the hosted
   source is stale:

   ```powershell
   supabase.cmd functions deploy b-ai-insights --project-ref oraqeznveveqgqumrjyl
   ```

3. Keep `CARELINK_AI_HOSTED_ENABLED=false` and
   `VITE_CARELINK_AI_HOSTED_ENABLED` absent or `false` while preparing the
   Portal build. Do not change migrations, quotas, cleanup, enrollment, scanner,
   or other feature gates as part of AI activation.
4. On the exact source intended for release, run:

   ```powershell
   npm.cmd test -- tests/ai/hosted-generic.test.ts
   npm.cmd run lint
   npm.cmd run typecheck
   npm.cmd run build:portal
   ```

   The hosted generic suite covers default-off behavior, exact origin and
   method, invalid/prompt/record fields, wrong-role denial, budget denial,
   access recheck, fallback, and the separation between the caller JWT and
   service-only reservation. Quota and cleanup checks are already recorded and
   are not repeated here.

### Enable in a controlled window

1. Set only the Supabase server gate. The CLI asks for confirmation; verify its
   target says CareLink production before accepting:

   ```powershell
   supabase.cmd secrets set CARELINK_AI_HOSTED_ENABLED=true --project-ref oraqeznveveqgqumrjyl
   ```

2. In the **Portal Netlify site only**, set
   `VITE_CARELINK_AI_HOSTED_ENABLED=true` and publish the reviewed Portal build.
   Do not set this variable for Administration. Supabase Edge secrets take
   effect without another function deployment; the browser value requires a
   new Portal build.
3. With fictional controlled accounts only, exercise one patient task and one
   doctor task. Confirm the Edge response says `generatedBy: "gemini"` and
   `order` is a permutation of the complete supplied constant template. Do not
   treat `generatedBy: "fallback"` as a successful Gemini test.
4. Verify wrong-role, Administration-origin, expired/revoked session, malformed
   body, and provider-error behavior. These cases must deny or return the
   deterministic fallback only after live access is rechecked. Confirm no names,
   IDs, clinical values, record text, prompts, or tokens are sent to Gemini or
   written to logs. Watch AI Studio usage and billing during the smoke test.

### Rollback

Disable the Edge gate first to stop provider calls immediately, then rebuild and
redeploy Portal with its browser gate false or absent:

```powershell
supabase.cmd secrets set CARELINK_AI_HOSTED_ENABLED=false --project-ref oraqeznveveqgqumrjyl
```

In Netlify Portal, set `VITE_CARELINK_AI_HOSTED_ENABLED=false` (or remove it)
and publish the rollback build. Keep the key and model secret values intact;
do not rotate them unless the provider owner finds exposure. If a key is
suspected exposed, revoke it in the approved Google project and coordinate
replacement privately. Do not alter patient data or quotas during rollback.

## Local verification status for this recovery branch

Doctor recovery adapter and route tests: 10/10 passed on the UUID-bound code.
ESLint on changed files, full TypeScript, `git diff --check`, and the Portal
production build passed using the existing repository dependency install via a
temporary worktree junction. No hosted password recovery, SMS, scan, Gemini
call, activation, or deployment was performed.

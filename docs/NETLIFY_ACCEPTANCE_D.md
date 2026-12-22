# CareLink · Netlify preparation and administration acceptance

Approved source 858e28ff6566c67a5f541d0f53783410cc9c75a7 on integration/team.
The configuration and new checks are in the local preparation branch. Use the
same approved revision containing these files for both sites after team review.
No hosted configuration, deployment or activation has been performed.

## Two site configurations

Keep automatic publishing and deploy previews off during preparation. Connecting
a repository can start a build, so wait for authorization before linking sites.
In each Netlify site's monorepo settings leave Base directory unset (repository
root). Set Package directory in the UI as below so Netlify discovers the correct
netlify.toml. Verify the resolved configuration paths in the first authorized
build log. Never publish the parent dist directory or a local test artifact.

| Site | Package directory | Command from root | Publish directory |
| --- | --- | --- | --- |
| Portal | apps/portal | node scripts/netlify-env.mjs portal && npm run build:portal | dist/portal |
| Administration | apps/admin | node scripts/netlify-env.mjs admin && npm run build:admin | dist/admin |

Both files request Node 24 and npm 11. Keep package-lock.json. Vite generates
_headers and copies each site's _redirects. Check the SPA rewrite
`/* /index.html 200` on both. Require self-only scripts, connect-src restricted
to self plus the shared HTTPS and WSS origins, frame-ancestors and object-src
none, base-uri self, X-Frame-Options DENY, no-referrer and one-year HSTS.

## Zayan · confirmation required before hosting

- [ ] Return the exact distinct Portal and Admin HTTPS origins, without paths,
  credentials or trailing slashes. No production hostnames have been confirmed.
  Use CARELINK_PORTAL_ORIGIN and CARELINK_ADMIN_ORIGIN as server-only Edge
  settings. Match scheme and host exactly. Reject opposite-site and unknown
  origins. Do not allow arbitrary Netlify previews. Coordinate B_ALLOWED_ORIGINS
  with Zainab for Portal endpoints only.
- [ ] Confirm the shared project origin (previously supplied
  https://oraqeznveveqgqumrjyl.supabase.co) and public publishable key. Set
  VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in both Netlify build environments.
  The files set VITE_DATA_MODE=supabase and VITE_LOCAL_MAILPIT=false.
  Leave VITE_D_LOCAL_* unset. No service keys, signing secrets or .env.local
  in Git, build logs or browser bundles. Keep CARELINK_LOCAL_MAILPIT off.
- [ ] Agree the Supabase Auth Site URL and exact authorized redirect destinations
  for both sites. Verify site-specific recovery and invite links. The existing
  a-account-setup handler is local-only. Do not enable Mailpit to bypass this.
- [ ] Verify reviewed migration order, RLS, private evidence storage, scanning,
  cleanup, authenticated Edge calls, login rate limits and session expiry.
  Check Realtime authorization and deny cross-site sessions. Never use real
  medical information in acceptance tests.
- [ ] Approve each release gate separately. The hospital emergency and booking
  panels and privileged organization/policy/closure controls have local-only
  rendering guards. An environment flag alone cannot activate them in a
  production bundle. Keep numeric edits off and retain PRD defaults. Require
  reviewed production wiring, hosted authorization tests and approval before
  changing delivery gates. Keep doctor downloads disabled.

## Reproducible local checks

Use a clean checkout with Chromium available. Set PLAYWRIGHT_CHANNEL for the
installed browser if necessary. No hosted credentials are required. Use a
disposable database for the final command.

```sh
npm ci
npm run typecheck
npm run lint
npm test -- --maxWorkers=2 --testTimeout=30000
npm run test:e2e -- d-admin --workers=2
VITE_D_LOCAL_EMERGENCY_UPDATES=true npm run test:setup -- --workers=1
npm run test:release
node --test tests/netlify-admin.test.mjs
export VITE_SUPABASE_URL=https://synthetic.supabase.invalid
export VITE_SUPABASE_ANON_KEY=sb_publishable_synthetic
export VITE_LOCAL_MAILPIT=false VITE_DATA_MODE=supabase
node scripts/netlify-env.mjs portal && npm run build:portal
node scripts/netlify-env.mjs admin && npm run build:admin
node --test tests/build.test.mjs
node scripts/check-carelink-sites.mjs
npm ci --prefix src/areas/booking/backend/tests
node scripts/rehearse-phase37.mjs --phase38 --phase39 --phase39-d
```

The release suite must precede the new test because it generates the synthetic
Admin artifact. The mock suite here ran with separately launched local Vite
servers and CARELINK_REUSE_SERVERS=1. The new test intercepts browser traffic
and verifies the PDF under the generated CSP. Its PDF is fictional.

## Acceptance record and hosted replay

Local results on Node 24.22.3 and npm 11.19.1. Both lockfile installations,
TypeScript, ESLint and both site builds passed. Vitest 427/427. Chromium
11/11 mock administration, 10/10 intercepted setup, 4/4 offline release.
New tests 3/3 including two environment guards and one Chromium evidence test.
Artifact assertions 4/4. Strict isolation found zero foreign modules or markers
in 34 Portal and 7 Admin chunks. Disposable PostgreSQL 39/39 groups on 53
inputs, RLS enabled on 41/41 public tables. No hosted sign-off implied.

After authorization use fictional accounts and record actual results against
the deployed SHA. Each item remains pending hosted verification.

- [ ] Refresh /signin and /app/patient on Portal and /hospital/schedules and
  /admin/verification on Admin. Verify guarded redirects, wrong-site denial,
  cross-tab sign-out, suspended accounts and no demo controls.
- [ ] Main Admin reviews doctor, clinic, hospital and lab queues. Confirm case
  identity, short-lived access, denial after reassignment, no signed link in
  the DOM, keyboard dismissal and audit records. Verify rejection requires
  the appropriate reason. Preview evidence only for an authorized open case.
- [ ] Hospital Admin can review own affiliations only. Test two hospitals,
  switch while a request is pending, revoke membership and check stale pages
  disappear. Deny Main Admin routes, professional files and clinical data.
- [ ] Create, edit and remove an eligible slot, book concurrently, reject
  duplicate bookings and prevent deletion of a booked slot. Verify masked
  appointment status and reason-required cancellation refresh counts.
- [ ] Verify emergency and booking feeds separately when approved. Confirm
  metadata only, correct hospital, cursor pagination, explicit acknowledgement,
  one audit transition, no cross-workplace copy and removal on logout. Main
  Admin monitoring must remain separate.
- [ ] Check 320, 390, 768, 1024 and 1280 px layouts, keyboard focus, Escape,
  overflow, empty/loading/error states, and actual headers on both domains.
- [ ] Stop release on any unexpected disclosure or access. Preserve sanitized
  evidence, notify owners and restore the last approved pair of site builds
  under the team's rollback procedure.

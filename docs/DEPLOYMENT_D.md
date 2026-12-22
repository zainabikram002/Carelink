# Netlify deployment checklist for review

Phase 3.2 verified both production bundles locally. No deployment was performed. These are settings for two Netlify projects using the same reviewed repository revision and shared Supabase project. Configure the repository root as base, Node 24 and npm 11. Use the committed lockfile and verify npm ci on a clean checkout.

| Site | Build command | Publish directory |
| --- | --- | --- |
| CareLink Portal | npm run build:portal | dist/portal |
| CareLink Administration | npm run build:admin | dist/admin |

Both builds use vite.config.ts and site-specific public files. There is no checked-in netlify.toml. Set each site's command and directory independently. Keep VITE_DATA_MODE=mock for local development. For hosted builds set VITE_DATA_MODE=supabase, VITE_LOCAL_MAILPIT=false, VITE_SUPABASE_URL to the shared HTTPS origin and VITE_SUPABASE_ANON_KEY to its public publishable or anon key. Production forces Supabase mode. Never include service-role keys or upload .env.local.

Before release, coordinate both allowed auth origins and recovery URLs with A. Confirm the shared backend, RLS, reviewed migrations, Edge Functions and Realtime are ready. Do not enable live scheduling until C's booking service is integrated.

Inspect each build's index.html, assets, _redirects and _headers. Both generated bundles were checked locally. The SPA rewrite is `/* /index.html 200`. Require CSP with self-hosted scripts, only self and the expected Supabase HTTPS/WSS connections, no frames or objects, self base URI, X-Frame-Options DENY, Referrer-Policy no-referrer and HSTS max-age=31536000.

After a separately authorized deployment, inspect actual response headers, refresh deep links, test sign-in, wrong-site denials and logout on both origins, then verify masked admin data and mobile navigation. Roll back to the previous reviewed site build on failure. A static bundle check cannot verify hosted settings.

## Phase 3.6D release gates

- [ ] Run npm ci, npm run check, npm run test:release and node scripts/check-carelink-sites.mjs from the same reviewed revision. The last command inspects both in-memory Vite builds including lazy chunks. It must exit zero. The older build checks alone do not prove module isolation.
- [ ] Coordinate with A to split site entry imports in mountAccess, sign-in copy and Supabase factories. Keep shared guards, session clearing and C's hospital booking transport. Keep doctor chart and evidence clients out of Admin. Keep platform oversight and admin-only subscriptions out of Portal.
- [ ] Run npm run test:setup -- --workers=1 and npm run test:e2e. Check wrong-site navigation, cross-tab sign-out, account changes, suspension, keyboard focus, mobile menu Escape, horizontal table scrolling and deep-link refresh on both origins.
- [ ] Rehearse two independent hospital logins and a patient booking on approved infrastructure. Confirm masking, conflict behavior, cancellation with reason, account revocation, notification scope and emergency review. Verify Realtime delivery, latency and loss recovery. No live sign-off from intercepted traffic.
- [ ] Before deployment, block on outstanding policy, evidence and organization status interfaces. Confirm agreed C migration order, authenticated server checks and isolation results with Fatima and Zayan. This checklist grants no deployment approval.

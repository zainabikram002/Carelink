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

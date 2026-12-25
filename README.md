# CareLink · CODE STORM 2026

Health and well-being

Team VORP's **Module A Day 2 work in progress** adds server-side authentication, verification and emergency access checks to the proposed foundation. The two React 18 frontends share one migration history. Development still defaults to fictional mock sign-in. Hosted integration and clinical screens are pending.

Read [AGENTS.md](AGENTS.md) and both v6 references before development. Keep the supplied PDF and HTML together locally. They are ignored by Git and neither is shipped with the apps. The PDF governs behavior and ownership. Use the HTML for layout and interactions.

## Run both previews

Use Git, Node 24 LTS and npm 11. The lockfile was tested with Node 24.11.1 and npm 11.6.2. From the repository root, run `npm ci` once. On Windows, use `npm.cmd` if PowerShell disallows npm scripts.

| Run in separate terminals | Local URL | Production command | Netlify publish directory |
| --- | --- | --- | --- |
| `npm run dev:portal` | http://127.0.0.1:5173 | `npm run build:portal` | `dist/portal` |
| `npm run dev:admin` | http://127.0.0.1:5174 | `npm run build:admin` | `dist/admin` |

Open either root or `/signin`, select a role, choose **Use demo details**, then **Sign in**. Never enter real credentials. Each role lands on a temporary protected page with Switch access and Sign out. Registration and domain dashboards await their owners. See [local auth behavior](docs/DEMO.md).

Stop the servers before Playwright starts its own instances. Each build emits SPA redirects and Netlify security headers. D coordinates the actual sites after review.

## Environment

See [account setup and session cleanup](docs/ACCOUNT_SETUP.md) for opt-in fictional staff invitations, password recovery via local Mailpit and the optional scheduler. The default demo stays in mock mode.

Development defaults to `mock`. To exercise client configuration, copy `.env.example` to an ignored root `.env.local` and restart Vite. Set `VITE_DATA_MODE=supabase`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` using the team's single project and **public** anon or publishable key. Never put privileged keys, passwords, tokens or real patient data in client variables, Git, screenshots or fixtures.

Production builds force Supabase mode and omit the mock adapter and demo credentials. Configured sign-in requires the [Module A backend](docs/PROGRESS_A.md), including a provisioned fictional Auth user, matching profile and active assignment. The two sites use distinct storage keys. Browser configuration and URL filtering cannot enforce server permissions.

## Verify locally

```sh
npm ci
npm ls --depth=0
npm audit
npm run check
npx playwright install chromium
npm run test:e2e
```

`check` runs strict TypeScript, ESLint, Vitest, both builds and artifact checks. For an existing Chrome installation, set `$env:PLAYWRIGHT_CHANNEL = "chrome"` in PowerShell and skip the browser download. Run the [SQL checks](docs/SECURITY_TESTS.md) separately on a disposable local database.

## Integration

- Review the [proposed contracts](docs/RPC_REFERENCE.md), [route and permission matrix](docs/ROUTES.md), [seed plan](supabase/seed/SEED.md) and [team review checklist](docs/FOUNDATION_REVIEW.md) together. All four owners must approve before freezing shared interfaces.
- Import `api` from `src/data/index.ts` in feature code. Implement the matching area in your own `src/data/mock/<letter>.ts` and later `src/data/supabase/<letter>.ts`. The supplied client getter is lazy. Replace a pending method only when real behavior and tests are ready. Reuse `createFixtures()` for isolated snapshots.
- Keep UUIDs and UTC timestamps on the wire. Format displayed dates in `Asia/Karachi`. Use the shared English keys and tokens. Ayesha owns the UI kit and final shells. The temporary preview is disposable.
- Apply [000_core.sql](supabase/migrations/000_core.sql) first. Subsequent migrations use unique UTC timestamps such as `20261219090000_b_records.sql`. Coordinate the sequence across owners. Preserve applied history. Keep Edge names prefixed with `a-`, `b-`, `c-` or `d-`.
- Branch from the **reviewed shared base**. Zayan uses `feature/core-security`, Zainab `feature/patient-lab`, Fatima `feature/doctor-appointments` and Ayesha `feature/admin-portals`. Use focused reviewed PRs. Never push directly to main.

See [Module A progress](docs/PROGRESS_A.md), [security results](docs/SECURITY_TESTS.md) and [demo scope](docs/DEMO.md).

## Doctor evidence scanning

Professional evidence is scanned inside the `a-evidence-scan` Supabase Edge Function using Cloudmersive Virus Scan API. The function accepts only PDF, JPEG, and PNG bytes with matching signatures, caps each file at 3.5 MB, and requires the internal Supabase service-role bearer. It sends the file as multipart `inputFile` with the server-only `Apikey` credential. It returns a clean receipt only for an HTTP-successful JSON response with `CleanResult: true`, bound to the locally calculated SHA-256. Provider errors, timeouts, rate limits, and malformed responses fail closed.

Configure `CLOUDMERSIVE_API_KEY` and keep `CARELINK_SCAN_ENABLED=false` until the deployed function has passed synthetic clean, EICAR-detection, oversized-file, and provider-credential failure checks. The Cloudmersive free tier currently allows 600 API calls/month and a maximum 3.5 MB file, with lower availability. Never put the Cloudmersive key in Vite variables, frontend code, or Git. A clean malware scan only means the provider found no malware; it does not authenticate a medical licence or grant doctor access. Doctor evidence review and enrollment gates remain separate. See the [deployment and verification checklist](docs/review/CLOUDMERSIVE_EVIDENCE_SCANNER.md).

Cloudmersive receives the uploaded file bytes for scanning. Use fictional/synthetic evidence during demo validation and confirm your team is allowed to send real evidence to this external processor before handling it.

## Doctor email enrollment

The Portal can create a doctor Auth identity using email confirmation only; no phone number or SMS code is collected. Auth confirmation creates no CareLink role. A submitted application stays pending manual licence review, and hospital affiliation remains separately pending. The `VITE_C_DOCTOR_EMAIL_ONLY_ENROLLMENT_ENABLED` UI switch and three `CARELINK_DOCTOR_*` server gates stay false until the database migration, Edge functions and scanner are deployed together. The scanner's `CARELINK_SCAN_ENABLED` gate is separate. Review the hosted `/signup/doctor` email redirect in Supabase Auth URL Configuration before enabling the UI.

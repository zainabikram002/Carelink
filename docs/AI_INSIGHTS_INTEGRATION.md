# Isolated AI-only integration (not website integration)

## Scope and provenance

- Patient branch: `feature/ai-patient-explainer`, user-confirmed tip `0e8ae15`.
- Doctor branch: `feature/ai-doctor-summary`, tip `62dbdda02dcde8d63376213ae0434151b5fd3e25`.
- Common ancestor: `1e1314d0d537f126305fc4802bdd247843ae03fb`.
- Target: `integration/ai-insights` only. A three-way merge of the two exported source trees succeeded in a disposable synthetic repository. The real Git history must be merged in a separate local worktree. Do not merge or modify integration/team, main or other feature branches.
- This does not wire the unfinished Module C website routes, migrate databases or deploy. Doctor testing uses an isolated development-only preview of Fatima's actual components; patient testing uses Zainab's existing portal with fictional login.

## What the shared gateway does

Both components use the same local endpoint and version-2 demo transport. The older patient and doctor proposed schemas remain internal to their UI adapters. The gateway accepts ONLY a typed task and allowlisted categorical reference labels, and returns an exact permutation of source references. No raw record, result, prescription, attachment, patient ID, session ID, provider credential, or arbitrary prompt is accepted. Gemini can organize the references for readability; it does not write clinical text, determine clinical priority, calculate ranges or change instructions. The client retains the authorized source wording and deterministic comparisons. Provider errors or invalid results produce an explicitly labelled source-based fallback.

The current role and record checks remain mock-only; a gateway request cannot retrieve any patient information. Patient access is checked again after the provider round trip; doctor sources and scope are rechecked before results are shown. This is NOT a production authorization mechanism. Actual clinical use requires Module A/B/C agreement, authenticated server-owned fact retrieval, RLS, privacy review and approval of the actual provider. The preview is automatically disabled outside development mock mode. The Edge wrapper additionally denies hosted Supabase environment and requires explicit local-only demo configuration. No provider key in VITE_* or Git.

Both demo lab presentations use the same original fictional sample from `src/data/ai-demo-fixtures.ts`. The isolated B/C bridge converts only explicit same-unit inclusive ranges for the doctor preview; other formats remain uncomparable. No shared database/API contract is frozen or changed.

## Run locally (Windows)

Use Node 24 and npm. Run `npm.cmd ci` once in the new isolated worktree. Do not enter real credentials or other patient data.

### A. Local demo gateway, no Docker needed

Create an ignored root file `.env.ai.local`:

```dotenv
CARELINK_AI_LOCAL_DEMO=true
CARELINK_AI_PROVIDER=mock
```

Terminal 1 (same worktree; local loopback only):

```powershell
node scripts/ai-demo-server.mts
```

This Node runner uses the exact same HTTP handler as the Edge Function. For the Vite clients, set the **non-secret** local URL in each terminal before starting Vite:

```powershell
$env:VITE_DATA_MODE = "mock"
$env:VITE_AI_DEMO_GATEWAY_URL = "http://127.0.0.1:8787/ai-insights"
npm.cmd run dev:portal -- --port 5175
```

Navigate to http://127.0.0.1:5175/signin?role=patient, use demo details and open medical records. Verify all three patient actions. For the actual doctor components, open a separate terminal:

```powershell
$env:VITE_DATA_MODE = "mock"
$env:VITE_AI_DEMO_GATEWAY_URL = "http://127.0.0.1:8787/ai-insights"
npm.cmd exec -- vite src/areas/ai-insights/preview --config vite.config.ts --mode portal --port 5176 --strictPort
```

Open http://127.0.0.1:5176. Generate overview, explain CBC, end the fictional appointment and confirm results disappear. This is a local demo fixture, not sign-in as a real doctor.

### B. Actual Gemini, still fictional data only

After provider approval and obtaining a Gemini API key, edit the ignored `.env.ai.local` (do not paste the key into chat):

```dotenv
CARELINK_AI_LOCAL_DEMO=true
CARELINK_AI_PROVIDER=gemini
GEMINI_API_KEY=YOUR_LOCAL_KEY
GEMINI_MODEL=YOUR_APPROVED_GEMINI_MODEL_ID
```

Restart the local gateway and repeat both demos. Only a validated Gemini response is labelled "Organized by Gemini"; failures are visibly labelled fallback. A successful mock response is not evidence of an actual provider connection.

Google reference: https://ai.google.dev/api/generate-content and https://ai.google.dev/gemini-api/docs/structured-output. Choose an available approved model, not a hard-coded model inferred from old documentation.

### C. Supabase Edge Function local runtime (optional until Docker/Supabase CLI available)

The isolated endpoint is `supabase/functions/b-ai-insights/index.ts`. It imports the same handler, requires the local demo flag, and refuses hosted environments. **Do not link or deploy to the hosted project.** To use it locally, use a disposable Supabase stack; confirm migrations can run before starting. Serve using a local ignored env file and local-only runtime; mock sessions are not real JWTs, so only this isolated fixture endpoint may be served with JWT verification bypassed in the local stack. Never disable verification on hosted or clinical functions. Set Vite gateway URL to `http://127.0.0.1:54321/functions/v1/b-ai-insights`.

Supabase reference: https://supabase.com/docs/guides/functions/development-environment. The Edge runtime and live Gemini require separate manual verification; local Node/mock HTTP and simulated upstream tests are not live provider calls.

## Checks

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test -- --maxWorkers=2
node --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts
npm.cmd run build
```

No database migration, deployment, key creation, hosted API call or remote Git write was performed by the isolated rehearsal.

Rehearsal results: both exported trees merged without conflicts. 277 Vitest and 134 Node doctor/booking tests passed in the combined candidate; TypeScript, ESLint, both production builds and two build-artifact checks passed. The shared mock HTTP server returned HTTP 200 for all five tasks and rejected a request with a patient identity (HTTP 400). The upstream Gemini call was simulated and validated; no API key was available for a live call. The Vite doctor-preview entry point served and transformed successfully; real browser interaction and the Supabase local Edge runtime remain pending.

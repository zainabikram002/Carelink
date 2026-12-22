# Hosted AI presentation integration — review candidate

Based on the approved core at c3307710c2952e2557da0c13d35b67ccf6ea5dbc and the isolated AI merge b436565b019f976d57779111aac29fdcf44b70f6. No deployment or shared branch push is part of this review.

## Scope and privacy

The existing patient explanations and doctor record/lab overviews retain their source-based content and source references. Gemini only returns a permutation of a **constant task-specific category template**, independent of the selected patient or record. No real names, identifiers, clinical values, text, record count, record-specific section list, authentication token, or generated advice is sent to Gemini. The provider does not summarize clinical text, diagnose, recommend treatment, or establish medical priority. Original authorized B/C data stays in the portal. Existing reread and stale-result checks are retained. The Edge handler checks current caller-bound Portal role and session before reserving quota and rechecks the same active identity/role/context after the provider response. Authorization failure is not a clinical fallback; an unavailable or malformed provider response yields the fixed identity order only after successful reauthorization.

## Deliberate default-off and promotion boundary

- Browser build flag: VITE_CARELINK_AI_HOSTED_ENABLED=false (or absent).
- Server secret: CARELINK_AI_HOSTED_ENABLED=false (or absent).
- Exact HTTPS CARELINK_PORTAL_ORIGIN; JWT verification on.
- GEMINI_API_KEY and GEMINI_MODEL are server-side only. Never use a VITE key or commit secrets.
- The additive proposal supabase/migration-sources/ai-review/20261223100000_b_ai_presentation_budget.sql is intentionally outside the deployable migration directory. No previously published migration bytes, migration history or gate changed.
- Proposed counters: 5 per minute / 50 per UTC day per account; 30 per minute / 250 per UTC day project-wide. Counters store only account key and time/count windows, not prompts or clinical data. These defaults need owner approval. Authenticated authorized users may invoke the reservation RPC directly and exhaust the bounded budget; review abuse protection, counter retention and provider spend limits before activation.
- A/B/C must review the new contract, approve and promote the additive migration in the deployment manifest, and rehearse it. Verify exact hosted role isolation, replay/rate limits, expiry/revocation, provider failure, source data reauthorization, and Netlify site isolation before any activation. Keep prior core gates unchanged.
- No new real data, no real clinical requests, no biomarker graph.

## Actual local verification

- Focused Vitest: 51 passed across 5 files, including 10 hosted generic endpoint/client cases.
- Disposable PostgreSQL: applied the 46 existing deployment files and proposed quota SQL. The existing login contract bound a fictional patient. Unbound session, wrong role, unknown task and private counter access denied; five per-minute reservations passed and sixth denied; global daily quota and suspended account rejection passed. These are local tests, not hosted proof.
- Portal build (default off): passed.
- Portal build (flag on, no real credentials): checked locally.
- TypeScript: no new AI diagnostics; full check blocked by missing existing pdfjs-dist dependency in the cached environment (two admin diagnostics). Full Admin build, strict two-site isolation, complete browser suite and full release checks must be rerun after npm ci on the team's machine.
- No actual Gemini request made by this environment. A configured local demo gateway can test the provider using a constant fictional reference list. A returned fallback is not a successful Gemini test.

## Hosted release steps, only after approval

Review and merge through an isolated PR; promote the new additive migration and confirm its rehearsal/dry-run separately. Provision server-only secrets, deploy b-ai-insights with JWT verification, verify hosted allowed/denied calls with fictional accounts, check provider budget and complete all existing acceptance tests, then explicitly authorize both feature flags and rebuild Portal. Administration remains separate. Do not enable core enrollment, scanning, downloads, emergency delivery, or other security gates as part of AI integration.

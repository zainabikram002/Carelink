# AI review candidate on the deployed CareLink core

Prepared 2026-12-23 as isolated review work, not deployment approval.

- Core baseline: `c3307710c2952e2557da0c13d35b67ccf6ea5dbc` (merged PR #7).
- Original AI integration: `35540801d8f734124f9000bf104c6f723a3da55e`.
- Both parent histories are preserved. The single conflict in Doctor `ClinicalPages.tsx` was resolved by retaining the newer lab/imaging/upload preview and review controls, adding the original AI overview and lab-only explanation, and guarding both at the render boundary with development mock mode. Patient AI changes merged without conflict. No migration, package manifest, lockfile or deployed security configuration changed.

## Local verification

- Doctor/booking Node tests: 155 passed, 0 failed (including AI tests).
- Four focused Vitest AI files: 41 passed, 0 failed.
- Changed TS/TSX/MTS files: ESLint passed.
- Portal production build passed; checked that AI demo UI markers were absent from Portal JS artifacts.
- Full environment caveat: `npm ci --offline` failed because the dependency cache lacks an archive. Tests and Portal build reused an existing local dependency tree with matching declared top-level versions, except `pdfjs-dist` was missing. Full TypeScript consequently reported two diagnostics in unchanged `src/areas/admin/evidencePdf.ts`; Admin build and full suite were not verified. Full lint reported seven pre-existing issues in unchanged migration promotion/rehearsal scripts. Clean dependency installation, all tests, both builds/artifact checks, browser verification and independent review remain required on the team's machine.

## Important: AI is not yet a hosted clinical feature

The original AI branch is a fictional development demo. It sends only allowlisted categorical reference labels to a local gateway and supports optional Gemini reference reordering, not clinical content generation. The Edge entry point refuses hosted environments. Neither AI UI is enabled in production. No Gemini key, real patient data, live provider request or hosted Edge deployment was used. A mock result is not a verified Gemini response.

Do not redeploy the current live sites or deploy `b-ai-insights` from this review. Hosted AI requires specific A/B/C agreement on server-owned fact retrieval, authorization rechecks, privacy, provider configuration, rate limiting, and security tests. Keep hosted enrollment and other gates unchanged. Use the original `docs/AI_INSIGHTS_INTEGRATION.md` for the explicitly local demo instructions, and use only fictional data. Complete core hosted testing and approve a separate hosted AI activation plan before any release.

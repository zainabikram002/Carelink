# CareLink Insights — isolated Module B prototype

Owner: Zainab (Module B). Shared gateway prototype for later Module A review; Fatima owns the doctor UI.

## Isolation and provenance

- Supplied archive: CareLink-AI-Base.zip, archive comment `f97d0938a97bba881ed036555109c851f26aff01`.
- The ZIP does not contain Git history or remote branch metadata. The local synthetic import is `9027579`; the isolated working branch is `feature/ai-patient-explainer`. The archive's original commit and remote branch status have not been independently verified.
- No remote is configured. No original Module B branch, integration branch, main, hosted Supabase, deployment, schema, auth or shared contracts were modified.
- The review patch is intended for the exact exported base, after team approval. Do not apply it to a different or dirty checkout or merge it into any team branch without review. The consolidated `CareLink-AI-Final.patch` includes the prototype and final patient-friendly UI; use it alone on the original base, not in addition to the two earlier patches. For publication, clone the real GitHub repository, verify the original base commit, and create only the new AI branch. Never push the synthetic ZIP history.

## Preview (Windows PowerShell)

In a **separate copy extracted from the provided ZIP**, save the supplied patch somewhere outside the copy (e.g. Downloads). From the copy:

```powershell
git init
git switch -c feature/ai-patient-explainer
git apply --check "$env:USERPROFILE\Downloads\CareLink-AI-Final.patch"
git apply "$env:USERPROFILE\Downloads\CareLink-AI-Final.patch"
npm.cmd ci
npm.cmd run dev:portal
```

If the check reports a conflict, stop; do not use force, reset, or blindly edit the team repository. Use only demo credentials on the local mock sign-in. Open http://127.0.0.1:5173/signin?role=patient, select Use demo details, sign in, and open Medical records. In the original consolidated preview, select Complete blood count, Lipid profile (no structured results), Annual follow-up, or Vitamin D supplement. With the record-action follow-up below, use the dedicated explanation button on each record instead. The existing details and attachments remain accessible. The preview is available only in development mock mode; production bundles do not enable it. No clinical provider is contacted by the UI.

## Patient features

- `src/areas/patient/ai/lab.ts`: private structured preview DTO. Each row requires `testName`, `result`, `unit`, and a same-unit `referenceRange` object containing `lower`, `upper`, `unit`, `lowerInclusive`, `upperInclusive` to perform a numeric comparison. `abnormalFlag` is kept separately; recognized contradictions are marked. The exact decimal comparator avoids floating-point rounding; no guessed ranges, unit conversions or PDF/OCR extraction. Qualitative data is retained. Educational glossary links to MedlinePlus; unknown tests receive no invented definition. Large or unsupported structured rows are marked incomplete, with the original record remaining available.
- `insights.ts`: organizes only clinician-authored, verified consultations and prescriptions, with explicit missing fields. Source wording stays intact; the individual prescription view never synthesizes a schedule from multiple prescriptions. No clinical conclusion or dose is generated. Explicit single-time-of-day labels only; frequency alone never determines timing.
- `reader.ts`: uses the existing B service and shared auth API, verifies patient role, active session, own record, correct task and final session/profile. Local consistency checks supplement existing guarded authorization; they are not RLS or server-side enforcement.
- `PatientExplainer.tsx`, `insights.css` and `presentation.ts`: contextual timeline actions and an accessible centered dialog; choose one lab test for a plain-language explanation without numerical values by default, with that test’s exact recorded quantities and flags available through an explicit disclosure; recorded consultation sections and medicine instructions use the original wide dialog layout. Pending/unavailable/missing-data states, verification indicators, limitation notice and return to the original record are preserved. A centered variant of the existing B-owned `AccessibleActionDialog.tsx` reuses its focus trap, Escape handling and focus restoration; existing dialog defaults are unchanged.
- Existing live payloads are not guaranteed to contain structured test values or complete prescription fields. The mock demo extends only B-owned fictional source records. The current record-detail interface does not resolve a separately stored doctor's review into the lab record; no interpretation is invented. Module C/A must approve any linkage/data shape before live use.

## Shared gateway contract (prototype, not deployed)

`prototype/ai-gateway/gateway.ts` exports `AiProvider`, `RateLimiter`, `GatewayRequest`, `GatewayResponse`, `gatewayResponseSchema`, `createGateway`, `readConfig`, `mockProvider`, `openAiProvider`. It has no HTTP route and is not imported in either app. Integrators can inject a mock transport with the same request/result schema.

Input is a JSON string of at most 1024 characters. Strict schema:

```json
{"schemaVersion":1,"task":"patient_lab_explanation","fixtureId":"demo-lab"}
```

Supported matching pairs:

| Task | Fixture |
|---|---|
| patient_lab_explanation | demo-lab |
| patient_consultation_explanation | demo-consultation |
| doctor_record_summary | demo-doctor |

No user/record IDs, extra keys, arbitrary text, or medical data are accepted. A provider sees only a fixed fictional task and request-local source refs (s1, s2, ...), allowed template kinds, and missing-information flags. The provider must return exactly `{"schemaVersion":1,"task":"...","orderedRefs":["s1", ...]}` with every expected ref present exactly once. Strict validation rejects extra fields/free text, invalid references and mismatched tasks. The gateway deterministically returns `{ok:true,data:{schemaVersion,task,sections:[{section,sourceReferences,missingInformation}],limitation,generatedBy}}`; safe failure codes are DISABLED, INVALID_REQUEST and RATE_LIMITED. A provider failure, timeout, refusal, invalid JSON or invalid plan yields the original deterministic order and generatedBy=fallback. Clinical values and wording do not originate from the model. In the local patient preview, deterministic source templates are rendered directly; the gateway is independently testable, not wired to the UI.

Mock CLI example (Node 24+, no service credentials required):

```powershell
$env:CARELINK_AI_ENABLED = "true"
$env:CARELINK_AI_PROVIDER = "mock"
$env:CARELINK_AI_DEMO_ONLY = "true"
node --experimental-strip-types prototype/ai-gateway/demo.ts '{"schemaVersion":1,"task":"doctor_record_summary","fixtureId":"demo-doctor"}'
```

Defaults: disabled, mock, demo-only. An expressly approved local real-provider demo additionally requires `CARELINK_AI_ALLOW_REAL_PROVIDER_LOCAL=true`, provider=openai, a server-only `OPENAI_API_KEY` and a configured `OPENAI_MODEL`. GPT-5 mini is one candidate documented to support Responses API and structured outputs (https://platform.openai.com/docs/models/gpt-5-mini); confirm team approval and account availability. Nothing hardcodes the model into UI code. This adapter uses a fixed Responses API URL, strict structured output, `store:false`, 1000 max output tokens, bounded response bytes, abortable timeout, no retries or tools. Its provider inputs contain no real or fictional patient identifying details. The in-memory rate limiter is a prototype; the integrated server must derive the rate-limit key from validated authentication. Do not add server-only secrets to Vite env variables or commit them.

## Future team approvals

- A/Zayan: approve gateway, authenticated server-side authorization, live data handling, rate limiting, privacy/provider review, logging and deployment only after approval.
- C/Fatima: own doctor chart UI; coordinate template response contract and verified consultation/prescription/review linkage with A/B. No C files changed.
- D/Ayesha: review visual integration/accessibility. No D files changed.
- B/Zainab: clinical/record schema review; verify supported structured fields and missing data paths against reviewed contracts. Do not add schema or migrations without coordination.
- This is a fictional development preview, not clinically validated, not suitable for use on real patient records. No live-provider request or hosted integration test is part of this patch.

## Changed files

- Modified: `src/areas/patient/PatientWorkspace.tsx`, `src/data/mock/b.ts`, `src/areas/patient/AccessibleActionDialog.tsx`.
- Added: `src/areas/patient/ai/{PatientExplainer.tsx,insights.css,insights.ts,lab.ts,presentation.ts,reader.ts}`.
- Added: `prototype/ai-gateway/{gateway.ts,demo.ts}`.
- Added: `tests/patient/{ai-insights.test.ts,ai-gateway.test.ts,ai-preview.test.tsx}`, `tests/e2e/ai-patient.spec.ts`, this handoff.

## Verification

Run `npm.cmd run check` and `npm.cmd run test:e2e` from the isolated copy. Chromium must be installed for Playwright; the repository's normal test setup applies. Actual local verification:
- TypeScript and ESLint passed. Both Vite production builds and both artifact tests passed; production JS search found no preview action strings or OpenAI API endpoint.
- Initial full Vitest run: 249/250 passed; existing admin audit UI test timed out while checking the log badge. That test passed on an untouched baseline when run alone. No admin files were edited. Controlled full-suite rerun (`vitest run --maxWorkers=2`): 250/250 passed. All 25 new focused AI logic/gateway tests passed. One additional patient card jsdom interaction test passed separately, bringing the verified AI test count to 26.
- Playwright test added but not executed successfully: system Chromium executable is missing and Playwright's browser CDN download was blocked. Browser/mobile layout verification remains pending.
- Standalone mock CLI returned schema-versioned source-reference sections. No live API request was made.
- Patch passed `git apply --check` on a clean copy of the archive baseline. No commit, push, merge or deployment of feature changes was performed.

### Patient-friendly UI follow-up (previous revision)

This earlier revision replaces the earlier modal UI patch. The full explanation opens in a wide centered dialog. The original record remains selected when it closes. Lab results are explained in patient-friendly cards using controlled descriptions and an existing deterministic comparison; raw result numbers, units, reference ranges and flags are not mounted in the main explanation. The patient can explicitly open **View original report values** to see the exact recorded data. The glossary descriptions are simplified; the numerical comparison engine and all access guards remain unchanged. Conflicting flags are visibly marked for confirmation and unavailable data is never guessed. Consultations display recorded clinician wording under simple headings; absent fields are listed through a disclosure. The prescription view keeps exact dose, frequency and timing if provided, explicitly marks missing fields, and never creates a new medication instruction or schedule.

To upgrade a copy that already contains the initial AI patch (but not the earlier modal UI patch), apply only the patient-friendly UI patch after `git apply --check` succeeds. It includes the earlier wide-dialog changes. No merge, branch switch, push or deployment is required. Browser visual and mobile testing remains pending because the Chromium binary is unavailable in this environment.

Revision verification: TypeScript, targeted ESLint, 27/27 focused AI Vitest tests, both production builds and both build-artifact checks passed. An updated browser/mobile test is included but has not been run in a real browser here. This patch was checked on a clean copy of the initial AI preview; no remote or hosted service was modified.


### Record actions and single-test explanations

Upgrade the existing AI feature branch at the user-confirmed published commit `2f96e2d3c5fdd2545a95a097d40b4563913ff9dc`, not the original archive or integration branch. Check the branch and clean working tree first, then apply the incremental `CareLink-AI-Record-Actions.patch` with `git apply --check`. No commit, push, merge or deployment is required for local review.

- Eligible medical record cards have a visible separate **Understand this report**, **Understand my consultation**, or **My medicine instructions** action. The original card still opens the unchanged record-detail interface. These actions are absent from the privacy timeline and remain development mock-only.
- The action opens the original wide, centered explanation dialog directly, without selecting the original record. The normal right-side record details panel is unchanged and the original record can also be opened from the explanation footer.
- Lab reports ask which actual test the patient wants to understand. Only the chosen test is explained; **Choose another test** returns to the choices. The optional original-values disclosure shows only the chosen test and closes when switching tests. Missing structured data continues to use the existing safe explanation-unavailable state.
- The authorized reader, comparison engine, consultation and medication source content, shared API contracts, database, authentication, fixtures, gateway and other modules are unchanged.

Automated revision verification: all 28 focused AI Vitest tests passed, including the actual medical-records route and the single-test selection flow. Browser visual verification is pending because the Chromium executable is missing in this workspace.

### Centered explanation correction

After applying the record-actions patch, apply the incremental `CareLink-AI-Centered-Explanation.patch`. This restores the original centered explanation dialog, including the earlier desktop consultation and medicine layouts, while keeping the record actions and individual lab-test choices. No changes to the original record details or shared infrastructure are made.

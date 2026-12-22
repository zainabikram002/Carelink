# Module C — optional AI insights (isolated branch)

## Scope and release status

Branch: feature/ai-doctor-summary; core parent eb65b10ad7a89153bf040f73bd030276b230dcc5.
No changes to the core branch, shared API, migrations, environment variables, or provider credentials.
Both cards are explicitly mock-only and require a current, explicit appointment route.
Lookup, emergency, unknown access type and Supabase mode do not activate them.
No real patient data should be used in the mock demonstration. P1 release gates remain unchanged.

## Doctor workflow

1. Open My patients and select an authorized appointment chart.
2. Generate overview. The doctor sees the recorded facts grouped by canonical topic, with source, date and links to source records.
3. In the lab group select Explain This Report. Only structured values and the report-specific reference metadata are compared. Original files and records remain unchanged.
4. Refresh re-fetches and rechecks the records. The cards clear on route, workplace, patient, mode, access expiry, record-list or record-metadata changes, or when the chart is unmounted.

Generation loads scoped record details, validates exact scope and metadata, validates output, and reads details again before displaying a result. Changed facts or failed authorization discard results. The stable scope key does not reset on the countdown or fresh array identity. The UI never shows raw service errors. No persistence, background access, clinical recommendations, or invented medical facts.

## Shared gateway handoff — proposed, NOT frozen

Task: doctor_record_summary. Proposed schema version 1.1 supersedes the unapproved 1.0 draft solely in C.
The local request has patient/session/workplace references and sourceFacts, each with a local opaque fact ref, known section, source record ID, title, date, provenance and exact recorded or deterministically formatted text.
The response accepts **only** this shape (no arbitrary text, diagnoses, section titles or metadata):

```json
{"task":"doctor_record_summary","schemaVersion":"1.1","sections":[{"key":"consultations","factRefs":["fact-1"]}]}
```

All supplied fact references must appear exactly once in their original section; unknown references, duplicate sections, omissions and extra fields are rejected. Client renders validated references using canonical headings and original source facts. If mock generation fails, a source-only fallback is allowed only after the same authorization and content revalidation. Empty sections are labelled "No information available." The mock organizes existing information; it is not a generative clinical AI.

Zainab and Zayan must agree on the actual shared contract before enabling transport. A future server gateway must authenticate and authorize the selected doctor/patient/appointment/workplace, fetch its own allowlisted source facts (never trust client content), independently assign/resolve server-scoped source references and revalidate sharing / expiry / scope before returning. Use correlation-safe request identifiers and server-authoritative reference mapping; local sequential refs here are for the mock only. No browser provider calls, secrets, record logging, persistent cache, or automatic export. External data processing of real patient data is NOT authorized by this branch. Keep server feature flags disabled until reviewed. A/B must also supply explicit appointment access type, authoritative session state and propagate revocations/record revisions into the mounted chart; client checks do not replace RLS or server authorization, or guarantee instantaneous revocation of an already rendered snapshot.

## Structured laboratory facts — proposed B/C bridge

Use the existing authorized RecordDetail.facts with section laboratory and text containing one JSON object or array of the following shape:

```json
[{"testName":"Fictional measurement","value":5,"unit":"sample unit","referenceText":"6–10 sample unit","referenceLow":6,"referenceHigh":10,"referenceUnit":"sample unit","flag":"L"}]
```

The example is a fictional contract fixture, not a medical reference range. Value can be a finite number or exact string. Unit, numeric bounds, referenceText, referenceUnit and flag may be absent; no missing value is manufactured. B must preserve original reported values and ranges and never guess a value from a PDF, name, or OCR. Text must contain the literal interval or inclusive single bound and matching unit (in reference text or supplied referenceUnit). Only plain decimal numeric values are comparable. Contradictory bounds, unit mismatch, conflicting known flags, qualitative or qualified values, absent ranges, and ambiguous/exclusive range notation produce Cannot determine. No universal normal ranges or unit conversions. Malformed/unstructured facts display an unavailable state; open the original report instead. Existing narrative lab facts are quoted as recorded, not interpreted. B owns the authoritative structured data and source files; A owns permissions. This patch does not make B emit these measurements or add new sample records to production fixtures.

## Verification commands

```powershell
npm run typecheck
npm run lint
node --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts
npm test -- --exclude "src/areas/doctor/tests/**" --exclude "src/areas/booking/tests/**"
npm run build
```

The doctor and booking suites use Node's test runner (including the revised AI tests); the other shared tests use Vitest. Do not change the shared foundation test to hide its known pending-vs-UNAUTHENTICATED mismatch.

Review copy results: 134/134 Node tests (107 existing plus 27 AI tests), strict typecheck and lint, both builds and two artifact checks passed. Shared Vitest: 54/55, the unchanged foundation.test.ts:77 assertion expects AdapterPendingError rather than UNAUTHENTICATED. Production integration, actual external AI, and live Supabase were not tested. Interactive browser verification remains pending (Chromium executable unavailable in review environment).

# A2 review and deployment handoff

Local work on `feature/core-security` for baseline `1e1314d0d537f126305fc4802bdd247843ae03fb`. No push, PR, hosted migration or live account creation. Use fictional data only.

## Phase 3 PR description draft

**Title** — Bind Module B mocks to active sessions and authorize doctor enrollment and chart access

**Proposed base** — `integration/team`. Ayesha reviews the A changes.

- Connect the optional B factory behind the existing role and workplace checks. Retain the previous B entry point until its factory lands. No private mock helper enters the public API.
- Build a temporary copy of current A/B/C/D files. Report overlapping changes, duplicate migration versions, test and strict type failures. Run C Node suites separately and include TSX tests.
- Add `20261219121000_a_team_access.sql` in the reserved A1 helper interval. Existing migration filenames and shared TypeScript contracts stay unchanged. The new SQL restricts provider listing, enrollment and chart audit helpers to trusted callers.
- Review the proposed server handoffs below. Hold hosted deployment until the team resolves migration collisions, B's purge signature, the professional evidence requirements and D's signup affiliation workflow.

**Checks** — See [A2 results](SECURITY_TESTS.md). The shared validation gate is still red. A standalone and A+C+D database tests used disposable PostgreSQL and simulated services.

## Member handoffs

**Zainab** — Export `createModuleBMock(): ModuleB` from `src/data/mock/b.ts`. Return the contract-only subset from a fresh instance using the same underlying fictional state as the B workspace. Keep extras private. The guarded API returns `UNAUTHENTICATED` before calling protected methods when logged out. Update the pending-profile assertion. Preserve the rejection of cross-patient and cross-lab calls.

For unapplied files, move B patient/lab to `20261219090500`. PostgreSQL 15 rejected the replacement of `b_reports_due_for_purge()` at line 239 of `20261219120000_b_report_storage_lifecycle.sql` with SQLSTATE 42P13. Its original two output fields become four. Coordinate a compatible declaration or an explicit dependency-reviewed replacement with service-only grants. Verify the purge consumer and run the B SQL suite again. B must supply authorized record helpers, including `c_doctor_shared_details`, and enforce the active session and privacy filters at each read.

**Fatima** — Review the [strict typing proposal](review/module-c-strict.patch) against current code. Use the approved timestamp sequence for registration, appointments, clinical and patient read. Rescheduling and demo safety stay on hold. C's doctor registration draft rejects raw registration numbers and files. PRD F5 requires a professional registration number, licence, degree and photo. Keep raw uploads out of C's RPC and agree on trusted collection and verification before enabling signup. Do not accept photo-only professional verification.

**Ayesha** — Move the unapplied D migration to `20261219120500`. Coordinate the signup-only affiliation helper described below. Existing authenticated affiliation submission requires an established login. Keep both admin flows metadata-only. Coordinate the public router and guarded B/C imports with A.

## Trusted signup and chart contracts for review

The server must authenticate and verify the fictional user, check duplicate identities, apply rate limits, validate upload ownership, content and quarantine state, and record consent before issuing a short-lived, one-use enrollment. An owner-only insert is exercised by SQL tests. No public grant issuer exists. Do not grant table access to the client or install a test issuer on hosted Supabase.

A's private enrollment row binds the verified email, user, E.164 phone, full name, normalized registration number, three private evidence paths, professional fields, workplace and consent version. The proposed path format is a user UUID followed by a slash and an opaque filename. The professional evidence and file upload contract still needs team approval. Preserve expiry cleanup and compensation for orphaned Auth or Storage objects as deployment gates.

C's trusted service calls `register_doctor` with enrollmentId, qualification, specialty, numeric yearsExperience, verificationConsent=true, workplace and, for hospital enrollment, hospitalId and department. No raw file, password, status or identity override. A consumes the matching grant transactionally, inserts the unscoped role and pending verification, audits and notifies. Independent enrollment grants no clinical privilege. For hospital requests A expects the proposed owner-only `public.d_enroll_affiliation(doctor_id uuid, hospital_id uuid, department text) returns uuid`. The caller verifies the returned pending affiliation. Missing or invalid affiliation rolls back the transaction.

C's `c_bookable_providers()` uses active assignment and approved licence and workplace checks. Older doctors without an enrollment specialty show “Unspecified”. Chart and report reads require an active appointment with the same patient, login, workplace and session. C must match the supplied session against the context. Emergency access stays separate. A's audit helper excludes free text. B remains responsible for row-level visibility. Summary operations still require C's own export gates.

## Deployment procedure for a later approved phase

1. Confirm the exact candidate SHA, shared project reference, backup and rollback owner. Review the actual hosted migration ledger and any drift before assigning versions. Never renumber applied files. Confirm A's new 121000 slot with all owners.
2. Use an isolated Supabase test stack first. Apply core, A's existing migrations, B's corrected chain, D, then A's 121000 bridge and the approved remaining helpers before C. Ensure each version is unique. Validate the clean installation and upgrade path. Do not include temporary bootstrap SQL, clinician fixtures, scheduler stubs or plain PostgreSQL seed scripts in a hosted deployment.
3. Check RLS, RPC grants and private Storage with real test JWTs for all five roles. Verify each Auth identity has a matching profile and approved assignment. Check wrong-site sign-in, suspended accounts, unverified doctors, workplace changes, private attachments, QR-only denial, emergency expiration and the audit chain.
4. Configure CARELINK_PORTAL_ORIGIN and CARELINK_ADMIN_ORIGIN for the two approved origins and public client settings. Keep privileged credentials in server secrets. Deploy reviewed Edge Functions with the correct pre-login and authenticated gateway settings. Keep local Mailpit disabled on hosted projects. Follow [account and scheduler instructions](ACCOUNT_SETUP.md). Confirm actual reaper execution and session closure. Verify notifications and authorized Realtime recipients.
5. After explicit approval, preview the hosted migration plan against the verified ledger and apply only reviewed changes. Stop on drift or a failed precondition. Use a corrective migration for database issues. Keep the last working frontend and function versions available for rollback.
6. Only after live verification, switch the test environment to Supabase mode. Confirm both sites use the same project and distinct auth storage. Run the complete fictional journey, collect the four owner reports at one SHA, and have the team decide release readiness.

## Phase 2.5 corrections and open decisions

This section supersedes earlier requests where the feature tips changed.
D 6337043 supplies the private signup helper at 120500. A 121500 calls it
inside the same pending-verification transaction. C collects the three F5
documents and professional number. The trusted Auth and private evidence
service remains outstanding. Do not expose service credentials or let a
browser stage a grant. Validate identity, ownership and content before staging.
Bind completion to that same verified account and never log the grant.

B dfcb539 provides the contract-only mock factory. A injects the shared auth
into C and D and the site into D. During integration retain this composition
when reviewing the competing mock index edits. Review any newer variants.

### B and C clinical handoff for review

Use the existing A appointment-only chart_read and report_read gates.
Validate patient, session, workplace, expiry and active doctor on every read.
C emits patient.chart_read or patient.record_read through c_clinical_event
with patientId, sessionId and recordId for a detail view. B must enforce
visibility and eligibility again inside its helpers. Never infer file access
from a chart result. Reauthorize the current session against the stored record
before issuing any temporary file access. Emergency reads require their own
scope, matching stored category and separate audit. No general chart access
from emergency or QR alone.

Proposed B slot 20261219122000_b_clinical_bridges.sql is after A 121500
and before C 123000. Confirm the ledger and team agreement first. The seven
signatures are in C's PHASE2_HANDOFF.md. Lock and recheck the review target,
return only eligible and patientId, and update review metadata atomically.
Review only active shared eligible reports. Pending, rejected, hidden and
unrelated records must fail closed. Agree the exact upload eligibility and
protected attachment transport before enabling them. Keep the initial B
version and purge correction on hold until applied history is verified.

## Phase 2.6 integration handoff

A proposes 20261219121700_a_enrollment_service.sql before B's proposed
122000 and C's 123000 reservations. Confirm ordering before deployment.
The SQL issuer is restricted to trusted service callers. Only a verified
private upload processor may call a_stage_doctor_enrollment. It must bind
the Auth identity, verified phone, consent revision and evidence, inspect
content in quarantine, reject unsafe files, enforce rate limits and arrange
orphan cleanup. Path validation is supplementary. No such processor or
storage policy is deployed. Do not wire client input directly to this RPC.

The resulting single-use UUID expires in ten minutes. Complete through
completeDoctorEnrollment on the Portal. The a-doctor-enrollment function
uses the verified Auth user as owner and checks the receipt against the
selected workplace. Use a_complete_doctor_enrollment, never call C's
register_doctor directly from a browser. Keep CARELINK_DOCTOR_ENROLLMENT_ENABLED
unset until trusted ingestion and C registration are available, the Portal
origin is configured and the team has reviewed the workflow. This function
requires HTTPS and the server-side Supabase configuration. Do not expose
service credentials to Vite.

For D use mockBooking from src/data in mock mode. In live mode supply
bookingRpc to C's createBookingBackend. Pass the resulting backend with
api.auth, current administrator user ID and hospital context ID to C's
createHospitalSchedule. Recreate on identity or workplace change. Preserve
D's admin-only exports and site restrictions during PR review. The temporary
runner recognizes only the reviewed D export additions. It still rejects
unreviewed overlaps and duplicate migration numbers.

## Phase 3 PR review checklist

Target integration/team in A, D, B, C order. Review each source branch
against the current target before merging. Do not apply migrations from
individual PRs. Confirm the assembled candidate with npm run test:team
-- --candidate and the browser and SQL checks before release.

- A retains the session-bound B factory, the single C mock store and the
  D auth and site arguments in src/data/mock/index.ts. Preserve both A
  and D exports in src/data/index.ts and the admin-only D adapter in
  src/data/supabase/index.ts. Review any newer branch changes manually.
- Use an empty disposable PostgreSQL cluster and local_bootstrap.sql.
  Provide a local storage.buckets metadata fixture with id, name, public,
  file_size_limit and allowed_mime_types. Run core and the sorted module
  migrations. A 090000 precedes B 090500. B 120000 precedes D 120500
  and A 121000, 121500 and 121700. B 122000 supplies all seven bridges.
  Skip a_clinical_fixture.sql when B is present. It is a standalone stub.
- Review C registration, appointments, clinical and patient reads in
  reserved order 123000, 124000, 125000 and 130000. Do not promote P1.
  Verify the B 090500 test, d_admin, a_enrollment, a_trusted_enrollment
  and a_security, then job idempotency, fictional seed and booking race.
- Keep live enrollment off pending trusted evidence inspection, private
  storage, rate limiting and cleanup. Gate clinician file transport and
  emergency private categories until their authorization and delivery
  contracts are approved. Confirm the actual Portal mounts and hosted
  policies separately. Mock browser tests do not verify live workflows.

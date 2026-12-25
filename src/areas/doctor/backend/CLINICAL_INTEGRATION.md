# C clinical workflow integration (F9/F10)
The forms and typed adapter are a draft. Use the existing shared shell, with
ClinicalActions mounted only within ClinicalRecords and an active authorized
patient session. Pass the stable signed-in ClinicalPort, B's filtered records,
actual workplace/session from A, approved sample formulary/ICD codes and a
server-derived fictionalDemo flag. Wire chart review to api.review, then
refetch the chart. On session/identity switch purge all data and pending
responses. UI expiry is only defense in depth; every read and write must be
checked at the server. A must implement session revocation/inactivity handling.
No full app, real prescribing or clinical checker is implemented.

## Shared API
- Consultation and diagnosis call B's create_medical_record(patient_id,type,
  payload,ctx). B validates exact payload and linked consultation belongs to
  patient and is accessible; verifies ICD codes; sets source/version, scope,
  author, visibility and audit itself. Forms do not send a source or actor.
- C calls check_prescription_safety(patient_id,drug,dose), create_prescription,
  stop_prescription, get_active_medications, create_report_review.
- Mutation adapter expects id or recordId in successful response. Confirm B's
  and C's actual DTOs and error envelope. No auto retry after unknown result.
- C SQL is a proposed migration, not run. Before applying, add canonical
  foreign keys, verify exact B record enums (including separate interpretation
  type), payload schemas and approved read projections, and review A/B
  privilege/concurrency locking. Add C DTOs to agreed shared contracts.
- Coordinate the B-side signed URLs and review card: signed URLs are issued
  and audited by B/A, with five-minute expiry; never persist or use public URLs.

## Required trusted, internal bridges (names proposed; use actual approved ones)
All bridge functions are server-internal, EXECUTE revoked from app roles.
Do not provide fake implementations for deployment.
- c_clinical_context(patient uuid, permission text) -> jsonb: verifies signed
  identity, role, active doctor workplace, verified privilege and live
  session/appropriate scopes, including underlying approval and expiration.
  Return allowed=true, userId, patientId, role, workplaceId, sessionId.
  clinical_write must be doctor with write scope, NEVER summary-only emergency
  access. medications_read may be patient for self, or authorized doctor with
  the correct read scope. Current role/context must be selected on server.
- c_demo_allergy_tags(patient uuid) -> jsonb array or SQL NULL. Only returns
  synthetic fixture tags for a server-allowlisted fictional demo patient and
  explicitly demo-only deployment. Every caller already requires valid
  access. Return NULL outside demo, including real/unknown patients. Confirm
  locking so allergy/privacy/privilege changes cannot race a write.
- c_clinical_write_record(patient uuid,type text,payload jsonb,ctx jsonb)
  -> uuid: B uses canonical create_medical_record logic, independently
  validates current context, writes correct source, author, version,
  visibility, audit. Must participate in same DB transaction and raise on
  failure. No direct writes to B's tables by C.
- c_clinical_visible_record(record uuid) -> boolean: B enforces current
  patient's own or doctor's current authorized record privacy/filtering.
  Active medication list exposes no unauthorized private details.
- c_clinical_stop_record(record uuid,reason text) -> void: update canonical
  medication status/version, preserving historical prescription, with
  prescriber/authorization checks. Throw if cannot confirm update.
- c_clinical_report_target(record uuid) -> jsonb: resolve only active,
  visible shared lab or patient-uploaded report eligible for review, not
  unrelated/hidden/quarantined content. Return eligible=true, patientId.
- c_clinical_mark_reviewed(record uuid,review uuid) -> void: update
  reviewed_by_doctor metadata and link interpretation to report without
  modifying original source, file, payload/version. Validate again.
- c_clinical_event(action text,payload jsonb) -> void: A writes audit using
  current authenticated actor; restrict override reason to authorized audit
  viewers. Coordinate B/C audit ownership to avoid duplicate primary
  mutation events; severe overrides additionally audit prescription.override.

## Limits and decisions
- P0 only: sample allergy warning by drug class and explicit reason minimum
  15 characters; server rechecks immediately before write. No genuine clinical
  decisions, doses, drug interactions or treatment guidance. No-match is NOT
  medical clearance. The smaller sample formulary is intentional, with the
  larger formulary/ICD dictionary and interaction catalog deferred per priority.
- SQL draft uses one review per doctor per source report to prevent duplicate
  submissions. Confirm this rule with B; any need for revisions must preserve
  original report and history.
- C prescription operations fail closed when the demo allowlist is absent.
  Consultation and diagnosis server validation belongs to B.
- P1/P2 corrections, episodes, body map, updates/addenda and clinical
  interactions remain deferred unless P0 demo is ready.
- No live database/RLS, React build, browser or medical validation performed.

## QA with shared foundation
1. Verify anonymous, wrong role/workplace, suspended doctor, expired session,
   summary-only emergency context, other patient and private report all fail.
2. Fictional warning appears, requires adequate override, persists and audits;
   recheck after change or before save. No real patients can use the demo RPC.
3. Authorized consultation/diagnosis source and version set only by B;
   inaccessible linked consultations denied.
4. Same authorized patient/doctor sees active medication; unrelated/hidden
   records excluded. Prescriber stop preserves history, double stop rejected.
5. Separate review record and metadata, original source and file hash unchanged;
   invalid/non-shared report denied; duplicate/concurrent review rolls back.
6. Force failures in B write/stop/review/audit bridges: all relational changes
   roll back. Validate concurrent expiry or privacy change. Check timing and
   access, typecheck, browser, accessibility and shared mock integration.

### Optional P1 sample checks
Apply `c_demo_safety_p1.sql` after `c_clinical.sql` only after P0 gate. It
adds deliberately invented sample A–J and exactly 15 fictional pairs (not
real drug interactions), duplicate-drug/class detection over authorized active
records, and reuses the override flow. The base migration serializes safety
recheck/save per patient to prevent concurrent duplicate bypass. Do not deploy
on real patient data. No actual clinical safety assurance is implied by an
empty warning list. B must provide authoritative current visible-record checks.

### Optional P1 patient-specific summary/read contract
Step 21 replaces the client-only snapshot download with the actual scoped C
SQL read/export RPCs. See PATIENT_READ_INTEGRATION.md for the implementation,
migration order, server bridge contract, security checks and remaining gates.

# Phase 3.8R-C — appointment clinical action integration

Baseline: `3f53e5e2c12e9b77db9a62a6d2213f264e5f1089`,
`feature/phase38-ac-services`. This is an independent C-owned incremental
candidate, not a merge of the other Phase 3.8 branches.

## Proposed interface and ordering

Reserve `20261222144100_c_appointment_clinical_actions.sql` within the
C migration range, subject to coordination with A/B/D. Apply in a disposable
combined rehearsal after the existing A/B clinical bridges, the four reviewed
C drafts, A activity and C doctor workspace inputs. No existing migration or
contract signature was changed. The new endpoint is additive:

```ts
c_appointment_clinical_action({
  patient_id: UUID,
  session_id: UUID,
  action: 'consultation' | 'diagnosis' | 'report_review' | 'active_medications',
  payload: ConsultationDraft | DiagnosisDraft | { recordId: UUID, remarks: string } | {}
})
```

- The explicit session is an expected grant, not caller authority.
  The server derives the active doctor, patient and workplace through A's
  existing appointment scope; if the selected session changes, deny rather
  than silently using another visit for the same patient. The transaction
  rechecks scope before returning.
- Consultation and diagnosis delegate to the B-owned canonical record writer
  with the server-derived context. A/B remain responsible for the active
  affiliation, session timing, references, source, visibility, history and
  audit. Report review checks that B's eligible report belongs to the same
  patient before using the existing C review function. No direct client table
  access, no patient/emergency or old RPC fallback. Active medication reads
  use the existing scoped C projection. No new prescription write route.
- The Portal replaces its previous workplace-only write path with the exact
  session RPC. Old deployments without the migration must deny rather than
  silently fall back. The shared legacy RPCs are unchanged: this proposal is
  not a guarantee that every external client of those legacy interfaces is
  exact-appointment-bound.
- Chart route display retains the original access type and cannot extend its
  initial grant deadline. Clinical review now uses an in-flight guard,
  ignores unmounted completions and refreshes after a confirmed success.
  The clinical screen explicitly states when allergy information is not
  confirmed and when the optional ICD catalogue is unavailable.
- No clinical mutation or monitoring loop automatically touches the inactivity
  timer. A retains the inactivity model and authoritative closure.
- Prescription writes and safety checks from the appointment chart remain
  gated. The fictional allowlist/formulary/override backend still requires
  A/B-approved demo eligibility and UI integration. No clinical checker,
  medication recommendation or actual patient data was added.

## Coordination with owners

A: review the exact-grant bridge, its existing transaction/lock semantics,
and emergency, enrollment and authorized allergy-projection dependencies.
B: review existing record writer and target contract, including patient-uploaded
imaging, report review metadata, separate review cards and visibility signals.
D: no new admin behavior; preserve workplace projection and site isolation.
C: preserve doctor registration mock, verified professional workspace,
booking/cancellation/outcomes, report ticket default-off and P1/P2/AI hold.

Remaining independent review includes the authoritative ICD catalogue; a
fractional UI dropdown must not claim that the 200-item PRD list is shipped.
Emergency patient matching/read services, full enrollment activation,
clinical prescription demo eligibility and protected original-file downloads
continue to await shared owner confirmation. Prior signed URLs cannot be
recalled by frontend state changes. No hosted deployment, migration, or live
clinical validation was performed.

## Reproduce

```sh
npm run check
node --experimental-strip-types --test src/areas/doctor/tests/*.test.ts src/areas/booking/tests/*.test.ts
node scripts/check-carelink-sites.mjs
npm run test:release
npm --prefix src/areas/booking/backend/tests ci
node scripts/rehearse-phase37.mjs --phase38-activity --phase38-doctor --phase38-clinical
```

The added rollback-only database test covers two live grants for the same
patient, a second patient, stale grants, exact-scope consultation/diagnosis,
cross-patient and private report denial, separate review/original file metadata
preservation, active medications, disabled prescription operations, wrong
roles, closed and idle-expired grants and grants/ACLs. Existing A/B SQL checks,
RLS and booking/report contention remain in the rehearsal.

# Module C — patient body map (P2)

The body map is an optional navigation view of the existing authorized chart.
It does not diagnose, recommend treatment, generate records, or introduce a
new data store or production RPC. The front and back illustrations are reused
from the team's original CareLink prototype.

## Integration contract
- A/B must authorize the same normal care route as Clinical records, bound to
  current doctor, patient, workplace, session and expiry. No emergency access
  expansion through this screen. Use the existing C chart/read-detail RPCs.
- B's canonical shared record projection should include optional
  `record.bodyRegion: string | null`, from explicitly recorded region metadata.
  C bounds the metadata and projects it only with the authorized record.
  B must persist explicit bodyRegion on the agreed create_medical_record
  diagnosis payload; the new C entry control uses the existing field.
- Rows without recognized region metadata appear under Unclassified.
  General/Systemic means an explicitly recorded general/systemic region,
  not missing information. Markers group by recorded region; they do not
  infer a specific organ disease from a note or label.
- The record preview uses the existing authorized record-detail endpoint.
  Original records and attachments remain unchanged. Original file access
  requires B's protected attachment service.
- On patient/workplace/session change, clear old chart, detail and filter.
  Region selection and focus re-read the authorized chart; visible polling
  is every 15 seconds. Local display expires on the server-provided deadline.
  Polling is not immediate revocation or a substitute for server checks.
  A's production realtime invalidation and full A/B bridge review remain
  necessary before a real-patient deployment.

## Rehearsal
The local integration copy uses B's actual seeded mock records. Untagged
records stay unclassified, private records do not appear, and a new fictional
diagnosis with an explicitly selected region can be grouped in the body map.
The standalone module contains a reusable page and unit tests; the preview
patch wires patient selection, same-session Clinical records navigation and
the matching sidebar. No changes to other owners' modules.

## Validation
95 standalone Node tests, 115 combined C Vitest tests, 29 disposable
PostgreSQL groups (31 with the core schema and test bridges), typecheck,
production builds, and interactive browser checks of the local mock review.
Test bridges are not production authorization. Never deploy the fixtures.

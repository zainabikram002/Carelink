# Shared fictional seed plan

The single source of fixture identifiers is [fixtures.ts](../../src/data/mock/fixtures.ts). A fresh `createFixtures()` returns a deterministic snapshot. Use its named identities, account UUIDs, organization links and UTC anchor in mock tests. Do not renumber existing IDs. No credentials or Auth users are seeded in Phase 0.

| Owner | Reserved in Phase 0 | Still to supply |
| --- | --- | --- |
| A | Main admin, three hospitals with admins, six doctor accounts, affiliations, access session IDs and two emergency event links | Auth provisioning, complete session and event rows, demo reset |
| B | Amina Yusuf, CL-DEMO-0042, O-negative, severe penicillin allergy, four other patients, two labs, 12 record IDs including two private, three pending submissions and five notifications | Medical content, lab files and patient fixtures |
| C | Dr. Samira Khan, City General, Central Hospital, West End Clinic and seven days of slot IDs and times | Booking data and fictional allergy examples |
| D | Eight pending affiliations, three pending clinic IDs, two pending labs and one pending hospital in addition to active organizations, 40 audit IDs, two flags and one dispute ID | Queue details and metadata fixtures via the authorized writers |

A single snapshot preserves links between names and arrays. Discard it and call the factory again to reset local test state. Mock OTP is development-only and must be visibly labelled when enabled.

For the eventual demo, A coordinates an idempotent seed with each module owner. Provision fictional users first, then organizations and role links, then B/C/D dependent rows. Generate audit entries via the approved writer. Anchor slots relative to an agreed demo day while preserving IDs. Verify counts and all role links before rehearsal. Never run a destructive reset against the shared project.

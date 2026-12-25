# Shared fictional seed plan

## Local Module A rehearsal

Use `npm run seed:preview` to print the fictional SQL. This command opens no connection. Apply only to a fresh disposable plain PostgreSQL database initialized with [the local test bootstrap and all A migrations](../../docs/SECURITY_TESTS.md). The generator requires the test-only `carelink_test.add_fictional_user` helper. It cannot provision hosted Auth users. Do not install that helper on Supabase.

Run the following in PowerShell from the repository root after the local SQL suite. Repeating the seed checks that duplicate rows are skipped. No existing rows are reset.

```powershell
1..2 | ForEach-Object {
  npm.cmd run --silent seed:preview | psql -h 127.0.0.1 -d carelink_test -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw 'Local seed failed' }
}
psql -h 127.0.0.1 -d carelink_test -v ON_ERROR_STOP=1 -f supabase/tests/a_seed.sql
```

The generator uses the shared fixture snapshot for 17 synthetic identities, three hospitals, two labs, six doctors, 16 affiliations, West End Clinic, five patient identifiers and two closed historical emergency examples. It creates no usable sessions. Identity hashes and verification paths are placeholders. No passwords, OTPs, clinical records, live appointments or other modules’ workflow data are supplied. The remaining team seed work below still applies to live integration.

## Shared fixture ownership

The single source of fixture identifiers is [fixtures.ts](../../src/data/mock/fixtures.ts). A fresh `createFixtures()` returns a deterministic snapshot. Use its named identities, account UUIDs, organization links and UTC anchor in mock tests. Do not renumber existing IDs. No credentials or Auth users are seeded in Phase 0.

| Owner | Reserved in Phase 0 | Still to supply |
| --- | --- | --- |
| A | Main admin, three hospitals with admins, six doctor accounts, affiliations, access session IDs and two emergency event links | Auth provisioning, complete session and event rows, demo reset |
| B | Amina Yusuf, CL-DEMO-0042, O-negative, severe penicillin allergy, four other patients, two labs, 12 record IDs including two private, three pending submissions and five notifications | Medical content, lab files and patient fixtures |
| C | Dr. Samira Khan, City General, Central Hospital, West End Clinic and seven days of slot IDs and times | Booking data and fictional allergy examples |
| D | Eight pending affiliations, three pending clinic IDs, two pending labs and one pending hospital in addition to active organizations, 40 audit IDs, two flags and one dispute ID | Queue details and metadata fixtures via the authorized writers |

A single snapshot preserves links between names and arrays. Discard it and call the factory again to reset local test state. Mock OTP is development-only and must be visibly labelled when enabled.

For the eventual demo, A coordinates an idempotent seed with each module owner. Provision fictional users first, then organizations and role links, then B/C/D dependent rows. Generate audit entries via the approved writer. Anchor slots relative to an agreed demo day while preserving IDs. Verify counts and all role links before rehearsal. Never run a destructive reset against the shared project.

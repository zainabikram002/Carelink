# A2 combined checks

Fetch origin first. Run `npm run test:team` from the committed A branch with Node 24, npm, Git and tar. The runner copies HEAD and the changes on the three fetched feature tips into an ignored temporary directory. It stops on overlapping edits or deletions that need human review. It installs the snapshot lockfile with lifecycle scripts disabled. It reports exact SHAs, migration collisions and independent logs for strict TypeScript, the A/C emergency port, C Node tests, Vitest and both builds. Use `npm run test:team -- --candidate` after all modules are integrated to inspect only committed HEAD. This is a source check, not a Git merge or a SQL deployment.

For A2, D `2fd5fb7`, B `ce0631e` and C `a0487df` were checked together. The reference to 4162f22 below is historical. The current runner does not pin old snapshots. See the [handoff](A2_HANDOFF.md) for the open decisions.

## Day 3 historical results

These results used the previous pinned runner.

| Snapshot | Observed result |
| --- | --- |
| A with Zainab's patient and lab code at `4162f22` | Strict TypeScript and 59 Vitest tests passed, including the shared API flow. |
| Fatima's booking and doctor code at `2d27272` | 101 Node tests passed. The proposed A emergency methods matched the C interface subset. |
| A+B+C together | Strict TypeScript failed with 55 errors. See `abc-types.log` in the snapshot. |
| Ayesha's admin branch | No remote branch available for this check. |

## Review for Fatima

Two diagnostics affect application code. The clinical error lookup needs a fallback for an undefined entry and DoctorWorkspaceNav has an unused React import. The other 53 involve test fixture access and an unused argument. The [proposed patch](review/module-c-strict.patch) targets `2d27272`. It passed `git apply --check` in a disposable copy. After applying it there, combined strict TypeScript and all 101 C tests passed. No change has been applied to the team branches. Review on C before adoption, then update the pinned revision and rerun the check.

## Integration boundaries

- B's mock workflow submits a pending lab report, rejects lab acceptance, accepts it twice as Amina, verifies one private record and denies access after logout. The shared mock adapter checks the session for the single patient and lab fixture. Direct mock helpers are outside this check. B still needs to verify real identity matching, storage and record visibility under RLS.
- C can review `createDoctorEmergencyActions` in `src/data/index.ts`. The proposed adapter supports QR resolution, opening, expansion, closure and outcome. Patient matching and chart loading still require B and C integration. Confirm the override code mapping between `OVERRIDE_REQUIRED` and `SAFETY_OVERRIDE_REQUIRED`.
- The [SQL checks](SECURITY_TESTS.md) use C's booking and clinical drafts with synthetic B dependencies. Clinical writes require scoped doctor access to an appointment. Emergency access does not authorize writes. The audit helper excludes the free-text override reason. Confirm doctor registration and organization approvals with C and D.
- Verify hosted Auth, real JWT sessions, Storage, Edge Functions, administrative isolation and the full patient-to-doctor journey once the shared test environment and D branch are available. Keep live credentials out of Git.

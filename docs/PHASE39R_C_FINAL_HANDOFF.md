# Phase 3.9R-C Emergency and Enrollment Integration

**Status: verified on correction branch; ready for coordinator review.**

| Item | Value |
|---|---|
| Branch | `feature/phase39r-c-emergency-enrollment` |
| C starting SHA | `01e87bd7d041a29557c45784240ba4960770f2ef` |
| A contract SHA | `9a1ccd6f3a8bb5e952e1f6917a17999fb9275c65` |
| Shared merge/deployment | None |

## Implemented

- Portal asks for the patient's confirmed phone with CareLink ID and calls A's `a_match_emergency_identity` contract. The phone input is cleared after the request settles; the UI receives only an opaque patient reference and masked confirmation.
- Portal offers session-reference recovery through A's `a_recover_emergency`. Active recovery binds A's patient reference and expiry before B reads. Wrong workplace, expired, revoked and stale responses fail closed.
- Closed recovery is normalized to event/outcome metadata only. Clinical record reads reject closed sessions.
- Verified hospital doctor Portal access composes the emergency UI with A's actions and state and B's scoped clinical reader. Private category expansion uses A's password confirmation.
- Doctor signup obtains A's confirmed Auth identity, consent policy and approved hospital directory before rendering the password-free professional enrollment form. It remains unavailable when A's confirmed context cannot be established.

## Verification

`npm run check` passed after the final changes:

- TypeScript and ESLint, with no warnings
- Vitest: 394/394 across 60 files
- Portal and Admin production builds
- Build isolation assertions: 4/4

Focused cases cover confirmed-phone matching and clearing, successful active and closed recovery, expired sessions, wrong workplace, revoked doctor context, stale UI responses and denial of clinical reads after closure. All fixtures use synthetic data.

Hosted Auth/PostgREST/Storage behavior, trusted scanner provisioning and scheduled cleanup remain unverified. No migration, shared merge or deployment was performed.

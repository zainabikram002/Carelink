# Controlled patient enrollment after PR #27

The email-only exception from migration 20261224000200 is superseded by 20261224000300 for new registrations. The old email-only allowlist no longer grants access. Existing records remain intact. An identical previously committed receipt can still be returned by the database without creating another patient.

## Controlled access

Keep `CARELINK_PATIENT_ENROLLMENT_ENABLED=false` and `CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST` empty outside an explicitly approved test window. With public enrollment off, the Edge Function requires the controlled flag and an exact authenticated UUID in that server allowlist. Never put an account UUID in the Portal build.

New registrations require a non-anonymous identity, confirmed Auth email and confirmed matching Auth phone. The submitted international number includes the leading plus. Auth may store the same digits without it. The server validates adulthood, current consent versions and identity uniqueness. Only the service role can call the enrollment transaction. Profile, patient, consent, role, receipt and audit writes succeed or roll back together.

## Public access remains closed

Keep `CARELINK_PUBLIC_PATIENT_ENROLLMENT_ENABLED=false`, `CARELINK_PATIENT_SMS_READY=false`, `VITE_B_PUBLIC_PATIENT_REGISTRATION_ENABLED=false` and `VITE_PATIENT_SMS_READY=false`. The controlled switch alone cannot open the public form. A public server gate with SMS readiness admits eligible identities independently of the controlled list, so keep it off for restricted tests.

SMS is unavailable. Do not bypass verification or use email confirmation alone. Follow the [signup handoff](../PUBLIC_PATIENT_SIGNUP_HANDOFF.md) for staging prerequisites and rollback. This describes repository behavior and makes no claim about hosted migration or flag state.

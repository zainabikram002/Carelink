# Patient enrollment readiness, 23 December 2026

Fictional adults only. Baseline 27c1f5d. No scanner, doctor consent, evidence
bucket or doctor enrollment flag is required for this path. Keep both the
live form and Edge gate disabled during preparation.

## Outstanding decisions and dependencies

1. Review the [three patient documents and manifest](https://github.com/zainabikram002/Carelink/tree/e2a08d8feab18d9dee6259583ddc50bd212bbff9/docs/review/fictional-consent-v3).
   Zayan (Module A) takes requests privately in person at the demo and
   through the same private channel used to invite each tester. Test the
   contact and closure process. No deletion deadline is fixed. Seven days
   after the demo remains a proposal. Audit retention is separate.
   Use terms v2, privacy v3 and emergency v1. The report decision window
   runs from submission and is independent of the proposed deletion target.
   After fresh approval, a Main Admin prepares and reauthenticates each
   policy operation in patient-publication.json with enrollment disabled,
   recording the approving profile, exact version and 32-byte digest for
   each in carelink_private.a_enrollment_policy_versions. Verify the three
   current versions against the approved manifest before testing the form.
   No current records exist today. The synthetic adult context correctly
   failed with CONSENT_POLICY_UNAVAILABLE.
2. Auth currently disables signup and phone login. Email is on. Neither
   confirmation is automatic. A and the Auth operator need an approved
   fictional test account flow with both email and E.164 phone confirmed
   on the same user. Prove an unconfirmed user is rejected. Keep public
   signups closed during preparation. Never substitute a mock OTP.
3. B's PatientRegistration.tsx keeps liveEnrollmentEnabled false. The
   continuation assumes an authenticated session. B and A need confirmed
   Auth handoff and rendering of the exact approved documents. Do not
   collect an unused password. Verify the deployed Portal origin matches
   the Edge allowlist and reject a wrong origin. The configured
   server key passed a read-only PostgREST size check. Verify registration in staging.
4. In isolated staging, exercise the actual Edge function with a fictional
   adult. Repeat the same request UUID concurrently, check exactly one
   patient, role, receipt and audit event, then change the payload under
   that UUID and expect IDEMPOTENCY_CONFLICT. Test stale consent rollback,
   rate limits, receipt isolation, login and session expiry. Only consider
   patient activation after acceptance. Leave doctor and scan gates off.

## Evidence collected without hosted writes

- Hosted a-patient-enrollment version 4 is deployed with JWT verification.
  The patient feature flag is false. The identity HMAC configuration
  matches the protected local value. No credentials are included here.
- Synthetic minor context returned ADULT_ENROLLMENT_REQUIRED. The service
  key reached the adult context with an API key header. This check does
  not prove the complete Edge invocation works.
- Context, rate check and seven-argument completion RPCs allow service
  execution and deny anon and authenticated execution. The old four-argument
  completion is also unavailable to service. Receipt RLS is enabled,
  client SELECT is denied, comparison_digest exists and duplicated
  registration and consent JSON columns are absent.
- 22 Vitest tests passed across patient-enrollment-edge, enrollment,
  patient/enrollment-continuation, patient/registration-gate and
  patient/registration-validation. No hosted registration was attempted.

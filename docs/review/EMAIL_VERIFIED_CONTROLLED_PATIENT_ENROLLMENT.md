# Email-confirmed controlled patient enrollment review

Status: code prepared for team review; no hosted migration, function deployment, or gate change has been made.

## SMS availability check

The current hosted Supabase Auth settings report `external.phone=false`, `phone_autoconfirm=false`, and `sms_provider=twilio`. Supabase Phone Auth is disabled, so the configured provider name does not currently enable OTP delivery. No authenticated Vonage trial account or credentials are connected in this workspace. SMS delivery to the controlled Pakistan test number could not be attempted. Do not enable a paid provider or top-ups under the approved $0 limit.

## Proposed exception

The Edge Function recognizes a separate, empty-by-default `CARELINK_PATIENT_ENROLLMENT_EMAIL_ONLY_USER_ALLOWLIST`. An account must still appear in the existing `CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST`; the exact Auth UUID must match, the Auth email must be confirmed, and the user must not be anonymous. If an Auth phone is already attached, the submitted phone must match it; if none is attached, the registration phone is stored as unverified contact data. Only the phone confirmation prerequisite is relaxed for this exact UUID. The global feature flag remains mandatory.

The transactional RPC still binds to the supplied `p_owner_id`, locks the Auth row, requires confirmed email, validates the submitted phone format and matches any Auth phone already attached, validates current consent versions, prevents duplicate owner/identity registration, creates profile/patient/consents/role atomically, and records the verified-phone state in the existing audit event. Its existing service-role-only execute grant is preserved. It does not change Auth phone confirmation.

Emergency identity matching still requires `auth.users.phone_confirmed_at IS NOT NULL`; doctor enrollment continues to require phone verification and its existing scanner prerequisites.

## Activation prerequisites

- Zainab and Fatima review this cross-module registration and migration correction.
- Integrate the migration and Edge Function with the approved candidate; apply migration before deploying the function.
- Confirm Amina's exact Auth UUID and confirmed email from the hosted Auth record, then put that UUID in both allowlists. Leave all other identities out.
- Only after explicit approval, turn on the global patient gate for the controlled window. Keep phone-based emergency and all doctor/scanner gates disabled.
- Verify a successful controlled registration, the created patient/role/consent/audit rows, and denial for an unlisted or unconfirmed-email identity. Then close the gate.

No test account UUID is included here, and no hosted values have been changed.

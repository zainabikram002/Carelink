# Controlled pre-enrollment Auth verification

**Status (2026-12-24):** Both existing Auth identities have confirmed email. Neither has a configured or confirmed phone. The role-independent phone verification route is prepared in the Portal source at `/verify-phone`; SMS delivery and hosted rollout are pending provider setup and review.

## Identity handling

- Sign in to the existing Auth identity; this route never calls signup, invite, role assignment, profile creation, patient creation, or doctor enrollment.
- Email confirmation is checked before phone verification.
- The user enters the phone and SMS code. The code is sent only through Supabase Auth and is never logged or displayed to an operator.
- The flow uses `auth.updateUser({ phone })`, then `auth.verifyOtp({ phone, token, type: 'phone_change' })`, and reads the authenticated user back to require `email_confirmed_at` and `phone_confirmed_at`.
- A separate, in-memory Supabase client keeps this temporary no-role session out of the ordinary CareLink role/session client. It cannot call CareLink data APIs.

## Required hosted configuration before delivery tests

1. Keep Supabase Phone Auth enabled and **Enable phone confirmations** enabled. If phone confirmations are off, Supabase can apply a phone change without OTP; the screen rejects that result and does not report success.
2. Configure the Vonage trial account in Supabase Auth provider settings using the Vonage API key and secret. Do not place provider credentials in frontend variables, source, or Git.
3. Keep Vonage in trial mode. Do not add funds, enable Auto-Reload, or add a payment method for this evaluation. Trial SMS is restricted to the registered Vonage number and up to four additional verified test numbers, and includes Vonage's demo text. Stop if the trial requires paid billing.
4. Add only the two controlled destination numbers as Vonage verified test numbers through the account owner's flow. Each phone owner must receive and enter Vonage's own verification PIN.
5. Keep SMS request limits and CAPTCHA protections in place. The authorized SMS spending cap is $0; no paid usage is approved.

## Pakistan delivery acceptance

Vonage documents Pakistan-specific sender-ID and network restrictions. Some operators may overwrite sender IDs or reject unsupported sender types, so trial eligibility does not establish delivery. Send a real Supabase Auth phone-change OTP to each controlled test account only after both destinations are verified on the Vonage trial. Each account owner enters their own code. Verify Supabase's confirmed phone state afterward; record only pass/fail and never record an OTP.

## Enrollment gates

Phone verification alone does not enroll either identity. Keep patient and doctor enrollment disabled, the patient allowlist unchanged, and scanner/evidence review disabled until each feature's separate prerequisites and approvals pass.

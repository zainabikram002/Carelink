# Public patient signup handoff

## Current implementation

- Portal signup creates only a Supabase Auth identity with an email and password.
- The signup link returns to `/signup/patient`; the callback tokens are removed from browser history and held only in the route-scoped in-memory Auth client.
- The user must confirm email, then request and verify a phone-change SMS OTP. The Auth user must report both contacts confirmed and the submitted phone must equal the confirmed Auth phone.
- Consent documents and personal enrollment details are collected only after phone verification. The client sends no password to the enrollment Edge Function.
- A's `a-patient-enrollment` function remains the only enrollment entry point. The controlled gate (`CARELINK_PATIENT_ENROLLMENT_ENABLED`) admits only UUIDs in `CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST`; the separate `CARELINK_PUBLIC_PATIENT_ENROLLMENT_ENABLED` gate admits any otherwise eligible confirmed, non-anonymous Auth identity. Both default off. Requests still pass rate limiting, current consent policy, identity HMAC and adulthood checks, then B's atomic `b_complete_patient_registration` transaction.
- B's transaction now independently requires a confirmed Auth phone matching the submitted phone before creating profile, patient, consents or patient role. It checks an identical committed request receipt first, so the original result remains retrievable on retry.
- No patient role is created during Auth signup, email confirmation or phone confirmation. Only B's existing server transaction creates the patient and active patient role.

## Public gates

Keep these disabled until all acceptance checks pass:

- Portal builds default to `VITE_B_PUBLIC_PATIENT_REGISTRATION_ENABLED=false` and `VITE_PATIENT_SMS_READY=false`. The latter also hides the shared pre-enrollment SMS route and link.
- Supabase Edge Function secrets: `CARELINK_PATIENT_ENROLLMENT_ENABLED=false`, `CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST=` (empty), `CARELINK_PATIENT_SMS_READY=false`, and `CARELINK_PUBLIC_PATIENT_ENROLLMENT_ENABLED=false` (default).

Both Portal flags must be true to mount signup. The public server gate additionally requires SMS readiness. The controlled Edge flag only allows listed UUIDs. The distinct public Edge flag is required to admit general public identities; enabling the controlled flag alone never opens signup to all users. Keep both server flags and the Portal flag off until an explicitly reviewed acceptance window. Do not configure an Auth service-role key in the browser.

## Supabase owner configuration

In the authorized shared Supabase project:

1. Open **Authentication → URL Configuration**. Set the Site URL to `https://carelink-portal.netlify.app`. Add the exact redirect URL `https://carelink-portal.netlify.app/signup/patient`. Add a local development redirect only if needed; do not use broad production wildcards.
2. Open **Authentication → Sign In / Providers → Email**. Keep Email provider enabled, turn **Confirm email** on, and use a minimum password length of at least 10. This workflow intentionally stops if Supabase returns a session at signup, which indicates confirmation is not required.
3. Configure a verified custom SMTP sender for public email delivery. Required values from the email provider owner: SMTP host, port, username, password, verified sender/from email, and sender display name. Store these only in Supabase Auth settings. Supabase's default SMTP service is restricted to project-team addresses and is not suitable for public signup.
4. Open **Authentication → Sign In / Providers → Phone**. Enable Phone and phone confirmation. Select the team's approved SMS provider. The provider owner must supply that provider's account/project identifier, secret/API token, sender/service identifier (if the provider requires one), and permission for the test destination country. For Twilio/Twilio Verify, collect the Account SID, Auth Token, and Verify Service SID from the authorized Twilio owner. Enter them only in the Supabase dashboard.
5. Keep Supabase OTP cooldown/expiry and abuse controls enabled. Add CAPTCHA/rate controls before broad public opening, following the project security owner’s release checks.

Use a project-authorized test email and phone. A fixed Supabase test OTP is suitable for a non-delivery test only; it does not prove actual SMS delivery. Live acceptance must verify a real received code and must show that a wrong/expired code cannot continue.

## Scanner infrastructure owner configuration

Doctor evidence staging stays gated until the scanner owner supplies:

- An approved HTTPS scanner URL with no embedded credentials, query string or fragment.
- A random worker bearer token of at least 32 characters. It must differ from the Supabase service-role key.
- A scanner that accepts raw bytes by POST, returns HTTP 200 JSON `{ "clean": true, "sha256": "<lowercase SHA-256 of exact request bytes>" }` only for clean files, and rejects infected/invalid evidence. It must not log submitted documents.

The Supabase project owner then configures Edge Function secrets `CARELINK_SCAN_HTTPS_URL`, `CARELINK_SCAN_WORKER_TOKEN`, and `CARELINK_SCAN_ENABLED=true` only after verifying the service. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` remain Supabase-provided Edge Function secrets and must not be copied into the Portal or scanner. Verify clean file acceptance, rejected/mismatched digest denial, and unavailable scanner denial from the deployed staging route before enabling doctor enrollment.

## Hosted acceptance and rollback

1. Keep production signup disabled. Zayan should confirm that 20261224000300 is unallocated, review the new migration and run it after 20261224000200 in staging before deploying the matching Edge Function. Verify the 51-file rehearsal against the 48 original deployables and three later enrollment migrations. The original promotion ledger covers only the first 48. Preserve existing Auth users and the identity HMAC key. Confirm the approved consent text and published versions match the Portal. Use a separate staging project and origin for activation testing. Only there, once SMS is available, enable both readiness flags and both public flags. Keep controlled enrollment off.
2. Use a new fictional adult account: confirm the email, receive and verify the real SMS, submit all current consent boxes and the adult registration form, then verify exactly one patient and one active patient role, one private enrollment receipt, three consent rows and one `patient.registered` audit event.
3. Repeat idempotently and verify no duplicate profile, patient, role, consent, receipt or audit mutation. Check duplicate identity, stale consent, wrong phone, unconfirmed email, unconfirmed phone, expired/wrong OTP, rate limit and minor rejection.
4. Require security approval after staging acceptance. Zayan owns server activation and Fatima owns the Portal rebuild. If any check fails, close the public Edge gate first, disable both Portal flags and rebuild. Supabase Auth signup settings and abuse protections must be reviewed separately. A hidden form alone cannot prevent Auth account creation.

No hosted configuration or deployment was changed by this branch.

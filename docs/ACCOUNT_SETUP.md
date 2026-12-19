# Module A account setup and session cleanup

## Demo boundary

PRD §0.6 excludes real email and SMS. Staff invitations and recovery use only fictional `@carelink.invalid` addresses and Supabase Auth with the local Mailpit inbox. The local setup endpoint rejects a hosted backend, external origins and external email domains. It is disabled by default. Mock recovery remains a separate development flow. Neither path is a hosted recovery service.

## Local Supabase rehearsal

1. Use a disposable Supabase stack with the migrations in filename order. Keep `supabase/tests/local_bootstrap.sql`, the local job stubs and the plain PostgreSQL seed away from Supabase. Supply fictional Auth users with corresponding active profiles and role assignments for the actors. A confirmed main admin and approved active organization are required for invitations.
2. Keep local email capture enabled, external SMTP disabled and Auth email confirmation enabled. [Supabase's local testing guide](https://supabase.com/docs/guides/auth/testing-auth-flows#test-email-flows-locally) describes Mailpit. The local [email templates](https://supabase.com/docs/guides/auth/auth-email-templates) in `supabase/templates` display a single-use setup code. Treat it as a credential. Never share inbox access or copy codes into logs, URLs or screenshots.
3. In the ignored Vite environment set `VITE_DATA_MODE=supabase`, the local `VITE_SUPABASE_URL`, its public `VITE_SUPABASE_ANON_KEY` and `VITE_LOCAL_MAILPIT=true`. The setup controls appear only during local development with a loopback Supabase URL.
4. Serve the functions with server-only `CARELINK_LOCAL_MAILPIT=true`, `CARELINK_PORTAL_ORIGIN=http://127.0.0.1:5173` and `CARELINK_ADMIN_ORIGIN=http://127.0.0.1:5174`. Use the stack-provided API keys. Only `a-login-guard` and `a-account-setup` accept pre-login traffic. The invitation action forwards the caller's bearer to a main-admin-only database function. Keep the local mail flag off elsewhere.
5. For recovery, choose **Forgot password?** on the correct site. Enter the account's fictional address and use the complete code from Mailpit. An absent, rate-limited or wrong-site user gets the same request response. At most three requests per address reach Auth in ten minutes. Verify old sessions close, the code cannot be reused and the new password requires normal sign-in.
6. For existing confirmed users, keep using `api.verification.provisionOrgUser`. For new staff, D can call the proposed `inviteStaff(orgType, orgId, email)` from `src/data` as main admin. A successful request reserves a one-hour invitation. Hospital admins accept on Administration and lab staff accept on Portal. Choose **Use a setup code** and enter the entire invitation code and a new password. The server verifies identity and rechecks the approver and organization before assigning a role. The user must sign in separately.

Auth and database changes are separate operations. When a password update succeeds but the final RPC fails, inspect the confirmed identity and current role before retrying. An eligible main admin can explicitly provision a confirmed staff account. Avoid blindly retrying an invitation or a consumed code. The live invitation form belongs to D.

## Optional five-minute reaper job

The checked-in [installation script](../supabase/jobs/a_session_reaper.sql) is separate from migrations. It has not been installed on a shared backend. Follow the [Supabase scheduling guide](https://supabase.com/docs/guides/functions/schedule-functions) for Cron, pg_net and Vault. The current function forwards the scheduler bearer to a service-role-only RPC, so this installation expects a service-role JWT.

After deployment review, the project owner should verify the function URL and create Vault entries named `carelink_project_url` for the project's HTTPS origin without a trailing slash and `carelink_reaper_service_jwt` for the matching service JWT. Use only a trusted scheduler owner. The script resolves both entries at dispatch, rejects a missing configuration and upserts the named job `carelink-a-session-reaper`. Verify Cron execution history, the HTTP response and actual closure of an expired synthetic session. A queued HTTP request alone does not establish success.

The current evidence is [local tests](SECURITY_TESTS.md). Actual Mailpit delivery, Auth code consumption, hosted role enforcement and scheduler execution still require integration testing.

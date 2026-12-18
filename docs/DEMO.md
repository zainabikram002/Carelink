# Module A Day 1 local demonstration

1. Run both development commands from the README. Open the Portal at 360 px or wider and Administration at 768 px or wider.
2. Select any role, choose **Use demo details**, then **Sign in**. Reload the protected placeholder page. A fictional role session should remain in this tab. No medical content is served.
3. Sign in as a patient and open `/app/doctor` to see the 403. Use **Switch access** to select Doctor. Unassigned roles require a new sign-in. Only roles from this website appear.
4. On Administration try `/signin?role=patient`. On Portal try `/hospital`. Neither site accepts the other site's roles or protected URLs.
5. Use **Forgot password?** with the prefilled fictional email. The local recovery form displays the mock code. The new demo password lasts until reload. No email or SMS is sent. The demo fill button always supplies the original password.
6. Five wrong passwords in a 15-minute window lock out the sixth attempt for 15 minutes from the fifth failure. Close the tab to discard its mock state. Mock sessions and saved failures use per-site session storage. Recovery changes, OTP counters and the mock audit list reset on reload.

The development session warns two minutes before expiry. Patients idle out after 30 minutes. Doctors and administrators idle out after 15 minutes. Laboratory staff temporarily use the same 15-minute interval pending team agreement. These are browser simulations only.

After Day 3 integration, use a reset fictional seed for the PRD §7.3 rehearsal. Demonstrate licence and affiliation approvals, lab submission and acceptance, booking and allergy checks, patient privacy, limited emergency access and audit verification. The full journey, live reset, two deployments and backup recording remain pending.

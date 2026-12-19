# Module A access demonstration

## Offline backup

Run `npm run demo:record` from the repository root with Playwright Chromium and FFmpeg installed. For installed Chrome, set `PLAYWRIGHT_CHANNEL=chrome` and install the recording helper with `npx playwright install ffmpeg`. The script starts its own loopback mock servers on 5193 and 5194. It opens a fresh browser profile, blocks external requests and closes both servers at the end.

Play `dist/demo/carelink-access.webm` locally. Keep the generated clip outside Git and the two deployment directories. The verified recording runs about 28 seconds at 1440 × 960. Captions identify mock mode. The browser clock advances to show the staff timeout. Protected destinations are placeholders.

Suggested narration — “Amina signs in as a patient. Opening the doctor workspace directly gives her an access denial. The administration site requires its own login. After 13 idle minutes the administrator receives a warning. At 15 minutes the session ends.”

## Interactive rehearsal

1. Run both development commands from the README. Open the Portal at 360 px or wider and Administration at 768 px or wider.
2. Select any role, choose **Use demo details**, then **Sign in**. Reload the protected placeholder page. A fictional role session should remain in this tab. No medical content is served.
3. Sign in as a patient and open `/app/doctor` to see the 403. Use **Switch access** to select Doctor. Unassigned roles require a new sign-in. Only roles from this website appear.
4. On Administration try `/signin?role=patient`. On Portal try `/hospital`. Neither site accepts the other site's roles or protected URLs.
5. Use **Forgot password?** with the prefilled fictional email. The local recovery form displays the mock code. The new demo password lasts until reload. No email or SMS is sent. The demo fill button always supplies the original password.
6. Five wrong passwords in a 15-minute window lock out the sixth attempt for 15 minutes from the fifth failure. Close the tab to discard its mock state. Mock sessions and saved failures use per-site session storage. Recovery changes, OTP counters and the mock audit list reset on reload.

The development session warns two minutes before expiry. Patients idle out after 30 minutes. Doctors and administrators idle out after 15 minutes. Laboratory staff temporarily use the same 15-minute interval pending team agreement. These are browser simulations only.

After Day 3 integration, use a reset fictional seed for the PRD §7.3 rehearsal. Demonstrate licence and affiliation approvals, lab submission and acceptance, booking and allergy checks, patient privacy, limited emergency access and audit verification. The full journey, live reset, two deployments and backup recording remain pending.

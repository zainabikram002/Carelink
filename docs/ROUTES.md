# Proposed route and permission matrix

Day 1 mounts the sign-in shell at both roots and `/signin` until D supplies the public landing page. Use `/signin?role=doctor` to select a role. The query never grants a session. The two Portal signup URLs show pending notices. The protected prefixes below mount A's `RequireRole` with temporary signed-in destinations. An unsigned visitor goes to the correct sign-in form. An authenticated user with the wrong role sees a 403. Foreign site paths are unavailable. Live server authorization is still required.

| Website | Route | Audience | Owner and boundary |
| --- | --- | --- | --- |
| Portal | `/` | Public | D landing |
| Portal | `/signin` | Patient, doctor, laboratory | A sign-in, no admin role |
| Portal | `/signup/patient`, `/signup/doctor` | Public | A shell, B patient form, C doctor form |
| Portal | `/app/patient` and `records`, `privacy`, `card`, `health-profile`, `activity`, `notifications`, `settings` beneath it | patient | B own or authorized guardian scope, A supplies inbox and QR contracts |
| Portal | `/app/patient/appointments`, `/app/book/*` | patient | C booking, linked from B |
| Portal | `/app/doctor`, `schedule`, `patients`, `patients/:id`, `emergency`, `clinic`, `profile` beneath it | doctor | C UI, A privilege and access checks, D affiliation decisions |
| Portal | `/lab/*` | lab_staff | B own lab only, identify with confirmation, submit and track |
| Administration | `/`, `/signin` | Hospital Admin or CareLink Admin | A separate sign-in, no registration |
| Administration | `/hospital/*` | hospital_admin | D own hospital only, C slot RPCs, masked patient references |
| Administration | `/admin/*` | main_admin | D verification queues, metadata and monitoring, A security actions |

D's development gallery `/ui/gallery` is reserved. Doctor corrections, body map and handover routes, lookup queues, assisted registration, disputes and all optional exports remain inactive until their gates pass.

## Server boundaries for integration

- Resolve an active assignment and account on each request. A doctor may be signed in while awaiting verification. Clinical access requires an approved licence, approved affiliation or clinic application, an approved active workplace and an active account. Never permit self-access as a doctor.
- Patients control their own records. Only patients decide incoming lab reports. Lab staff receive a masked identity match and their own submission status, never a timeline.
- C must read doctor timelines, counts and search results through B's filtered view. Standard sessions exclude private records. Emergency access starts with a summary, then explicit shared expansion and a separate justified, reauthenticated category step for private data. A QR or ID alone never grants access.
- Administrators see metadata only. Hospital Admin cannot decide clinic applications or another tenant's requests. Main Admin cannot read clinical records, report files or prescriptions. Neither role can edit audit history.

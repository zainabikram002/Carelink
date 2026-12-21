# Doctor workspace theme handoff
The supplied CareLink workspace screenshot and team HTML prototype are the
visual reference for C. Do not change shared root styling/routes owned by D.

- DoctorWorkspaceNav exports the C-owned navigation content and original
  CareLinkBrand mark from the supplied project HTML. D can place it in the
  shared portal shell, mapping DoctorNavKey to the approved router endpoints.
  Doctor registration belongs in the public signup shell and patient booking in
  the patient portal. Neither belongs in doctor navigation, including preview.
  Read the current doctor's authoritative profile and set clinicRegistered
  from hasClinicRegistration(profile.requests); fail closed on missing/stale
  profile. Only pending/info_requested/approved/suspended clinic requests
  show the section. Rejected/withdrawn/ended or no request hide it. A pending
  clinic request does not grant access to a workplace. Route guards must
  independently enforce the server's permissions.
  DoctorProfessionalProfile exposes the optional initial clinic application;
  onStatusChanged should invalidate/refetch the current doctor profile for
  navigation. No optimistic clinic approval. The preview uses separate
  hash views for public signup, patient appointments and doctor workspace.
  No assistant role or assistant route. Lookup navigation is feature-gated
  (off unless live API is approved). Do not add inert links for P1/P2 features.
- DoctorDashboard/DoctorSchedule use icon-led cards, the reference typography,
  heading hierarchy, row spacing, pale blue accents and compact action controls.
  All counts derive from authorized data; no prototype hard-coded totals.
- Design tokens: navy #0F2744; workspace background #EEF2F6; white panels,
  border #DDE3EA; muted #526679; active nav #E5EFFB; outline icon strokes
  #60778A. DM Sans body, Manrope headings. Desktop sidebar about 248px,
  full-height white rail; white 68px topbar; 32px content inset; narrow
  viewport uses an accessible collapsible navigation drawer.
- lucide-react is the project's agreed icon dependency; use the shared lockfile
  version when main is ready. The disposable browser preview includes local
  Fontsource font files and icons. No competing package.json, route config,
  or app entry added to the shared Git repo. D owns the final topbar,
  sign-in/sign-out, role switching, notifications and shell.
- Preview account/profile labels explicitly fictional. Preview role/workplace
  switcher and reset are not authentication. The team must wire real
  role/workplace context and permissions using A and D.

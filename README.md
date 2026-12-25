# CareLink

**One Patient. One Medical History. Every Hospital.**

A patient-controlled, connected healthcare record platform built by **Team VORP** for **CODE STORM 2026** · Health and Well-Being.

[Live CareLink Portal](https://carelink-vorp-portal.vercel.app) · [Live CareLink Administration](https://carelink-vorp-admin.vercel.app) · [Source repository](https://github.com/zainabikram002/Carelink)

## The problem

When patients move between healthcare institutions, their medical information is often fragmented across paper documents, disconnected systems and individual providers. CareLink brings medical histories, consent-based sharing and institutional accountability into one connected experience while maintaining separate permissions for each healthcare role.

## The solution

CareLink gives each patient a unique CareLink ID and a centralized medical timeline. Patients can manage access to their records; approved healthcare professionals can work with information they are authorized to see; laboratories can submit reports for patient review; and administrators can oversee institutional verification and audit activity.

### Two websites, five roles

| Application | Roles | Live URL |
| --- | --- | --- |
| CareLink Portal | Patient, Doctor, Laboratory | [carelink-vorp-portal.vercel.app](https://carelink-vorp-portal.vercel.app) |
| CareLink Administration | CareLink Main Admin, Hospital Admin | [carelink-vorp-admin.vercel.app](https://carelink-vorp-admin.vercel.app) |

The Portal and Administration are separate frontends with a shared Supabase backend, shared contracts and one database migration history. Navigation connects the two websites while administration authentication remains separate.

## Features

| Role / area | Capabilities |
| --- | --- |
| **Patient** | Unique CareLink ID, medical timeline, uploaded and verified records, consultations, prescriptions, laboratory reports, notifications, selective record sharing, consent and revocation. |
| **Doctor** | Authorized patient history, clinical summaries, consultations, prescriptions, follow-up and appointment workflows, and medication allergy safety checks. Hosted professional enrollment is subject to the verification status described below. |
| **Laboratory** | Role-restricted report submission, with patient acceptance or rejection of incoming reports. |
| **Hospital and Main Admin** | Institutional and professional verification, hospital administration, role restrictions, audit inspection and integrity verification. |
| **CareLink Insights** | Patient-friendly explanations of recorded laboratory results, consultations and medication instructions; authorized clinician summaries. The hosted AI gateway uses Gemini where configured, alongside deterministic fallback and validation. |

### Privacy and safety by design

- Supabase Auth, role-based authorization, PostgreSQL Row Level Security (RLS), and server-side permission checks.
- Patient-controlled consent, selective sharing, time-limited access and revocation.
- Record provenance and tamper-evident audit logging using SHA-256 hash chaining.
- PDF laboratory extraction and patient confirmation before explaining recorded values.
- AI explanations are informational, not diagnoses or medication changes. Clinical source values and patient identifiers are not sent to Gemini in the reviewed hosted organization workflow; the gateway uses fixed task and section labels, with local explanation logic and fallback.
- Doctor enrollment requires confirmed identity, consent, evidence scanning and professional/workplace verification before clinical access is granted.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Lucide |
| Backend | Supabase Auth, PostgreSQL, RLS, RPCs, Edge Functions, Storage |
| AI and documents | Gemini integration via server-side Edge Function, PDF.js, jsPDF |
| Verification | Cloudmersive evidence-scanning integration with server-controlled activation |
| Testing | Vitest, Playwright, SQL and Edge Function tests, TypeScript and ESLint |
| Deployment | Two independent Vercel frontends sharing one Supabase project |

## Architecture

```text
  CareLink Portal                     CareLink Administration
  Patient / Doctor / Laboratory       Hospital Admin / Main Admin
            |                                    |
            +----------- Supabase Auth ----------+
                             |
                   Authorized API / RPC layer
                             |
                  PostgreSQL + RLS + audit log
                       |              |
                   Storage       Edge Functions
                                      |
                          Gemini / evidence scanning
```

## Getting started locally

### Prerequisites

- Git
- Node.js 24 LTS (recommended)
- npm 11

```bash
git clone https://github.com/zainabikram002/Carelink.git
cd Carelink
git switch main
npm ci
```

The integrated project was merged into `main` through PR #19. Windows PowerShell users can use `npm.cmd` in place of `npm`.

### Start the Portal and Administration

Open two terminals at the repository root.

**Terminal 1 — Portal**

```bash
npm run dev:portal
```

Open <http://127.0.0.1:5173/signin>.

**Terminal 2 — Administration**

```bash
npm run dev:admin
```

Open <http://127.0.0.1:5174/signin>.

The local development default is mock mode. Choose the desired role, select **Use demo details**, and sign in with the provided fictional demonstration account. Local mock mode does not require hosted Supabase credentials or external service keys. Use only fictional information when demonstrating the application.

### Environment configuration

For an authorized hosted or local Supabase connection, copy `.env.example` to `.env.local` at the repository root. Set the appropriate values:

```dotenv
VITE_DATA_MODE=supabase
VITE_SUPABASE_URL=YOUR_SUPABASE_PROJECT_URL
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
VITE_LOCAL_MAILPIT=false
VITE_CARELINK_AI_HOSTED_ENABLED=false
VITE_B_PUBLIC_PATIENT_REGISTRATION_ENABLED=false
VITE_PATIENT_SMS_READY=false
VITE_C_DOCTOR_EMAIL_ONLY_ENROLLMENT_ENABLED=false
```

The enrollment and AI feature switches are controlled by the reviewed release configuration and matching server-side gates. Do not enable a feature unless its backend prerequisites are satisfied. `VITE_C_DOCTOR_RECOVERY_USER_ID` must only be configured for the approved existing recovery identity when required.

Never place a Supabase service-role key, Gemini API key, scanner credential, password or private token in `VITE_*` variables or commit them to Git. Provider credentials belong in server-side secrets. A hosted demonstration requires pre-provisioned fictional Auth users with the appropriate profiles and approved roles; contact Team VORP for authorized access.

For backend development, use the checked-in Supabase migrations, Edge Functions, seed documentation and SQL tests. Use a disposable local database for migration rehearsals. Production changes must use the reviewed migration sequence and preserve existing data.

## Build and test

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

For browser testing:

```bash
npx playwright install chromium
npm run test:e2e
```

`npm run build` independently builds both applications and runs the production artifact checks. `npm run check` combines TypeScript, lint, unit tests and builds.

| Build command | Output directory |
| --- | --- |
| `npm run build:portal` | `dist/portal` |
| `npm run build:admin` | `dist/admin` |

Production builds force Supabase mode and exclude the mock adapter and demo credentials. Each output is deployed separately; Vercel requires SPA rewrites to `index.html` and preservation of the generated `_headers` security policies. The shared Supabase backend must be configured for the exact production origins and the required authentication redirect paths.

## Repository structure

```text
apps/portal/       Public Portal entry point
apps/admin/        Administration entry point
src/areas/         Patient, doctor, laboratory and administration modules
src/auth/          Authentication, session and role handling
src/contract/      Shared typed API and route contracts
src/data/          Mock and Supabase adapters
supabase/          Migrations, Edge Functions, seed and SQL tests
scripts/           Build, release and verification utilities
tests/            Automated tests
docs/             Technical documentation and security references
```

Read the [route matrix](docs/ROUTES.md), [RPC reference](docs/RPC_REFERENCE.md), [security test guidance](docs/SECURITY_TESTS.md) and [local demonstration notes](docs/DEMO.md) for additional details.

## Demonstration and release status

- **Source release:** the integrated project, including PR #34, was merged into `main` through PR #19 (merge commit `80f1bf3`).
- **Portal:** deployed on Vercel from integrated PR #34 merge `bf363c04bc5b43b0deae5056dabec099343af45f`. The release includes the existing-account doctor enrollment correction and Vercel SPA routing.
- **Administration:** deployed on Vercel from the earlier PR #33 integrated release. The Portal-only doctor fix did not require an Administration redeployment.
- Both deployments use hosting-specific navigation adjustments and the generated security policies translated to Vercel configuration. The latest release build passed **4/4 production artifact tests**.
- Patient/laboratory and administration workflows were verified on the prior hosted release; hosted Gemini returned a successful response identifying Gemini as the provider. Those authenticated workflows require end-to-end revalidation after the Vercel cutover.
- Existing-account doctor authentication and the transition to the professional registration form have been demonstrated; the reviewed consent policy is configured. Final hosted evidence submission, scanner acceptance and professional approval remain pending. Clinical doctor functionality is available for local demonstration with fictional mock data, not as a bypass of hosted controls.
- New public account creation and patient enrollment remain disabled. Doctor enrollment is being tested under controlled activation; unverified applicants must not receive clinical access.
- The team has prepared the one-minute demonstration video for submission.

CareLink is a hackathon prototype, not a clinically validated or regulatory-certified medical system. The demonstration uses fictional records; it is not a substitute for professional healthcare advice.

## Team VORP

| Member | Contribution |
| --- | --- |
| Zayan | Core security, authentication, Supabase and integration |
| Zainab Ikram | Patient and laboratory workflows, AI insights and deployment |
| Fatima | Doctor workflows, appointments and frontend integration |
| Ayesha | Administration, laboratory and hospital workflows, UI and demonstration |

Built for CODE STORM 2026 to make healthcare records more connected, accessible and patient-controlled.

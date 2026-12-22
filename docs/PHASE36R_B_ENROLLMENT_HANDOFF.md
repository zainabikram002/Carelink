# Phase 3.6R-B patient enrollment contract proposal

Status: blocked for implementation until A approves the trusted service and
the shared payload/response contract. No live signup route is enabled.

## Proposed boundary

The Portal submits validated registration fields to an A-owned authenticated
enrollment service. That service owns Auth account creation, password
handling, email/phone normalization and verification, rate limiting, duplicate
identity checks, and compensation if one side of account creation fails. The
browser must never call an admin Auth API or receive a service credential.

The B operation should consume a short-lived, single-use server-side
enrollment receipt, not accept a browser-provided user ID or identity hash.
The trusted service binds the receipt to the newly authenticated user. B
creates its patient-specific profile and detail rows, records versioned terms,
privacy and emergency-disclosure consents, and returns the profile ID and
generated CareLink ID. Identity normalization and peppered identity hashing
must happen in a trusted server boundary; raw identity values must not be
stored in B tables or logs. Duplicate handling must not expose whether an
identity belongs to another account.

## Guardian flow

Minor enrollment must verify the guardian account and relationship. A phone
number or name submitted by the browser is contact information, not proof of
guardianship. The relationship should reference authenticated user IDs, be
server-approved, be auditable, and be revocable/ended on the eighteenth
birthday through `transition_minor_to_adult`. B should only persist the
patient-side relationship once the trusted service supplies an approved,
single-use receipt. Do not enable minor signup until this contract exists.

## Decisions requested from A

1. Name and authentication mode of the trusted Portal enrollment service.
2. Receipt fields, expiry, one-use semantics, and rollback/cleanup behavior.
3. Normalized identity types and canonicalization rules before hashing.
4. Consent names, policy-version source, and whether consent rows are created
   by A or B in the enrollment transaction.
5. Verified guardian-account and relationship approval flow.
6. Safe duplicate-account and recovery response contract.

The existing frozen `PatientRegistration` payload includes password and raw
identity input. B will not pass it directly to a new RPC or reinterpret it as
an approved trusted receipt. Keep live signup fail-closed until A answers and
the interface is reviewed by Fatima for Portal routing.

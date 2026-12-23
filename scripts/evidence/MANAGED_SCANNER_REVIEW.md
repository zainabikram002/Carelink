# Doctor evidence pilot on an isolated managed Windows host

**Decision requested.** The infrastructure owner should name a managed Windows
host, an HTTPS origin controlled by the team, the operator, the test window,
a cost ceiling and the cleanup owner. Require approval of the provider as
a processor of fictional evidence. No deployment or feature activation is
part of this proposal. Patient enrollment can proceed independently.

## Proposed route

Use the existing synchronous Edge scan contract on a dedicated, disposable
host. The development laptop stays disconnected from this path. Keep Shields
Up enabled. No tailnet routes, peer permissions or workstation ports change.

1. Put the managed host on a private subnet with no public address. Permit
   only the managed HTTPS gateway to reach a private TLS reverse proxy.
   Verify the backend certificate and restrict administrative access to the
   provider's audited management channel. Deny unrelated inbound traffic.
2. Publish only POST /scan on HTTPS 443 with a trusted certificate. Reject
   query strings, redirects, unexpected hosts, duplicate credentials,
   encoded bodies, missing or invalid lengths and unsupported media types.
   Require an unmodified binary body and Content-Length end to end. Bound
   the body to 10 MiB and enforce the smaller runtime limit at Edge.
   Disable request body, credential and URL parameter capture, tracing
   payloads, disk buffering, caching and retries at every hop.
3. Forward locally to the reviewed guard on 127.0.0.1 port 8766. The guard
   checks the scanner bearer before reading bytes. Only the guard calls
   the loopback Defender worker on port 8765. Use a fresh dedicated scanner
   credential from a managed secret store for the isolated pilot and its
   matching staging Edge configuration. Never copy desktop DPAPI files,
   Supabase administrative keys or database credentials to this host.
4. Require current Defender protection and approved local-only sample
   handling. Disable automatic sample submission for the isolated exercise
   only if permitted by the security owner, otherwise select a compliant
   host or stop. Verify no payloads remain in logs, dumps or quarantine.
   Preserve one scan at a time and reject overload. Require HTTP 200 JSON,
   clean=true and the SHA-256 of the exact bytes within 15 seconds.
   Fail before storage on any other result. No fallback to unchecked uploads.

## Acceptance and shutdown

Use a staging scanner-only exercise with a synthetic image and an approved
harmless antivirus test fixture. Keep doctor enrollment off. Verify TLS
from Supabase, missing and incorrect credentials, altered digest, invalid
type and length, excessive size, detection, concurrency, timeout and worker
outage. Confirm no storage objects or verification rows appear on failure.
Record only result codes, latency and aggregate counts. Verify removal of
the route, secrets and host after testing. A reviewer must sign off before
any separate activation decision.

An outbound worker would require a different contract for encrypted
quarantine, atomic job leases, expiration, replay protection and deletion.
The isolated host preserves the current check before the first upload.

## Service credential preflight

The hosted service variable digest matched the project's current secret
API key. The public variable matched the publishable key. Earlier comparisons
used the legacy JWT pair, which has different bytes. No rotation was needed.
Compare only in process, report booleans and never print keys or digests.

A server HTTP client using the current key and the Edge adapter's headers
received HTTP 200 and 10485760 from the read-only size RPC. The disabled
scan function returned 403 as expected. That response alone cannot prove
the enabled handler would accept the credential. Include that check in
staging. Browser-like user agents received 401 from the data API, consistent
with [Supabase's server-key restrictions](https://supabase.com/docs/guides/getting-started/api-keys).
Never deliver this key to a browser.

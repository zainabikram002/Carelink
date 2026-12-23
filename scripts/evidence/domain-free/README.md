# CareLink | Domain-free scanner pilot

Review only. No new Netlify build, Supabase deployment, database migration, Cloudflare account or purchased domain is needed for this option. The local guard was exercised with Node 24 and the existing authenticated Defender worker. It is not a hosted connectivity result.

## Approval and trust boundary

For a temporary fictional-only pilot, approve an eligible Tailscale account, a dedicated managed Windows scanner host and a time-limited public HTTPS route. Tailscale Funnel is beta. Its relays pass encrypted traffic to the Windows node, which terminates TLS. The provider assigns a ts.net name. The URL and TLS hostname should be treated as public. Choose a neutral device name. Do not include names of people, patients or organizations in it. No inbound port forwarding is needed. Stop if setup requires an unapproved payment or network policy change.

This is authenticated public HTTPS. It is NOT a strict outbound-only queue. Internet traffic can reach the guard. Unauthenticated resource exhaustion remains possible. Use an isolated managed machine with trusted local users, no public access to loopback ports and a dedicated tailnet. If public HTTPS ingress is forbidden, do not start Funnel. A pull worker instead requires a reviewed job store, expiry, exclusive leases, per-job authorization and changes to the present synchronous enrollment protocol.

The existing service-role protected a-evidence-scan gateway checks the configured runtime size limit and forwards only binary evidence with the existing independent worker bearer. Funnel routes to 127.0.0.1 port 8766. The guard authenticates that bearer before buffering, allows one scan at a time, drops caller metadata, and passes the exact bytes to the existing loopback-only worker on 8765. The guard and worker use the same scanner credential. The guard is not a second identity factor. Defender checks the bytes. Both guard and gateway require a matching SHA-256. The guard logs no payloads or credentials. It rejects requests with no valid Content-Length. Do not relax this if a tunnel strips the header.

## Operator checklist

1. Use the [Windows installer](https://tailscale.com/docs/install/windows) only after approval. Sign in on the scanner machine to a dedicated tailnet. Enable MagicDNS and HTTPS certificates in the DNS settings. Limit the funnel attribute to the scanner node's dedicated tag using the tailnet policy editor. Example entry inside nodeAttrs follows. Assign the tag only to the scanner, restrict tag owners and preserve unrelated policy. Do not grant all members Funnel rights or enable subnet routing.

~~~json
{"target":["tag:carelink-scanner"],"attr":["funnel"]}
~~~

2. Verify the managed host has current Defender protection, the correct signed Deno runtime and worker on 127.0.0.1:8765. The supplied launcher uses the current Windows user's DPAPI-protected scanner token. This file is machine/user specific and excluded from the package. Never send the service role key or scanner token to Tailscale. Start from the extracted directory. Check both existing routes and local ports before creating anything.

~~~powershell
tailscale status
tailscale serve status
tailscale funnel status
Get-NetTCPConnection -State Listen -LocalPort 8765
Get-MpComputerStatus | Select-Object AMServiceEnabled,AntivirusEnabled,RealTimeProtectionEnabled,AntivirusSignatureAge
node --version
~~~

3. With Node 24, run Start-Guard.ps1 under an authorized script policy in a separate foreground console. On the current machine script execution is Restricted. Use the interactive command block below in a dedicated PowerShell console instead, without changing execution policy. Close this console only AFTER stopping Funnel. Check that the guard listens only on 127.0.0.1:8766. Never point Funnel at 8765. Stop if the original worker has restarted or its process path differs.

~~~powershell
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'CareLink\oraqeznveveqgqumrjyl'
$listener = Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort 8765
$worker = Get-Process -Id $listener.OwningProcess
if ($worker.Path -ne (Join-Path $folder 'scanner-27c1f5d\deno.exe')) { throw 'Unexpected scanner process' }
$start = New-Object Diagnostics.ProcessStartInfo
$start.FileName = (Get-Command node.exe -CommandType Application).Source
$start.UseShellExecute = $false
$start.WorkingDirectory = (Get-Location).Path
$start.EnvironmentVariables.Clear()
$start.EnvironmentVariables['SystemRoot'] = $env:SystemRoot
$start.EnvironmentVariables['CARELINK_SCAN_WORKER_TOKEN'] = [Net.NetworkCredential]::new('',(Get-Content -LiteralPath (Join-Path $folder 'CARELINK_SCAN_WORKER_TOKEN.dpapi') | ConvertTo-SecureString)).Password
$start.Arguments = 'guard.mjs'
$guard = [Diagnostics.Process]::Start($start)
try {
  while (!$guard.WaitForExit(500)) {
    if ($worker.HasExited) { throw 'Scanner stopped' }
  }
  if ($guard.ExitCode -ne 0) { throw 'Guard exited unexpectedly' }
} finally {
  if (!$guard.HasExited) { $guard.Kill() }
}
~~~

4. Only with approval for the public pilot and no conflicting Serve or Funnel route, open a second terminal. Keep the command in the foreground. Do not use --bg. If prompted to broaden the policy, stop and narrow the grant before continuing.

~~~powershell
Get-NetTCPConnection -State Listen -LocalPort 8766
tailscale funnel --https=8443 http://127.0.0.1:8766
~~~

5. From another terminal inspect tailscale funnel status. Use the exact assigned HTTPS origin, including :8443, with /scan appended. First try an unauthenticated POST without evidence. Expect 403. Expect 404 on GET or a different path. Confirm the TLS certificate with normal trust checks. If a different service, a redirect, a trust error, an unexpected successful response or a changed hostname appears, stop immediately. Never send credentials to an unverified hostname.

~~~powershell
curl.exe -i --max-time 10 -X POST https://REPLACE-WITH-VERIFIED-NODE.ts.net:8443/scan
~~~

6. After independent hostname verification and approval, configure only CARELINK_SCAN_HTTPS_URL in Supabase Edge Secrets with that exact URL. Do not deploy the earlier Cloudflare-specific patch. Leave all enrollment gates false. For a separately authorized scanner-only verification, check an actual authenticated Edge request with a tiny synthetic PNG and compare the returned digest. Check failures on invalid MIME, malformed or oversize input, wrong bearer, scanner downtime and wrong digest. Verify the actual Content-Length is preserved and the scanner finishes within the existing 15-second gateway timeout. Check provider detection using the approved harmless antivirus test artifact in an isolated procedure. Confirm no upload occurs on failure. Disable the hosted scan gate after verification. No doctor evidence until consent, cleanup, identity and scanner acceptance are complete.

7. At shutdown disable hosted scanning first and remove the temporary endpoint from the Edge configuration. Stop the foreground Funnel with Ctrl+C, verify status and remove only the pilot route if it remains. Verify the URL is inaccessible before stopping the guard and removing the node's Funnel grant. No global reset.

~~~powershell
tailscale funnel status
# Only if this specific pilot route is still listed
tailscale funnel --https=8443 http://127.0.0.1:8766 off
tailscale funnel status
~~~

## Verification scope

Run node verify.mjs for six local negative checks. The seventh requires the scanner credential in the test process and a healthy real worker. Never put the value in command history. The recorded local run used the Windows protected store. The public route, TLS certificate and hosted upload flow are pending. No data retention or new storage queue was introduced.

[Official Funnel guide](https://tailscale.com/docs/features/tailscale-funnel) and [CLI reference](https://tailscale.com/docs/reference/tailscale-cli/funnel).

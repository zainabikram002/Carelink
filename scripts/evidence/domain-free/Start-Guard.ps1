$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'CareLink\oraqeznveveqgqumrjyl'
$listener = Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort 8765
$worker = Get-Process -Id $listener.OwningProcess
if ($worker.Path -ne (Join-Path $folder 'scanner-27c1f5d\deno.exe')) { throw 'Unexpected scanner process' }
$start = New-Object Diagnostics.ProcessStartInfo
$start.FileName = (Get-Command node.exe -CommandType Application).Source
$start.UseShellExecute = $false
$start.WorkingDirectory = $PSScriptRoot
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

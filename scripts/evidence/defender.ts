// Windows x64 worker only. Never load native code in a Supabase Edge runtime.
import type { Evidence } from '../../supabase/functions/a-evidence-scan/scan.ts'

const system = 'C:\\Windows\\System32\\'
const wide = (s: string) => Uint16Array.from(s + '\0', c => c.charCodeAt(0))
const amsi = Deno.dlopen(system+'amsi.dll', {
  AmsiInitialize: { parameters:['buffer','buffer'], result:'i32' },
  AmsiScanBuffer: { parameters:['u64','buffer','u32','buffer','pointer','buffer'], result:'i32' },
  AmsiUninitialize: { parameters:['u64'], result:'void' },
}).symbols

// Refuse to issue a verdict if provider health cannot be established.
async function healthy() {
  const status = await new Deno.Command(system+'WindowsPowerShell\\v1.0\\powershell.exe', {
    args:['-NoProfile','-NonInteractive','-Command',
      '$ErrorActionPreference="Stop"; $s=Get-MpComputerStatus; if($s.AMServiceEnabled -and $s.AntivirusEnabled -and $s.RealTimeProtectionEnabled -and $null -ne $s.AntivirusSignatureAge -and $s.AntivirusSignatureAge -le 2){exit 0}; exit 1'],
    stdin:'null',stdout:'null',stderr:'null',clearEnv:true,
    env:{SystemDrive:'C:',ProgramData:'C:\\ProgramData',SystemRoot:'C:\\Windows',windir:'C:\\Windows',ProgramFiles:'C:\\Program Files',
      PSModulePath:system+'WindowsPowerShell\\v1.0\\Modules'},
    signal:AbortSignal.timeout(8000),
  }).output()
  return status.success
}

export async function scanWithDefender(file: Evidence): Promise<boolean> {
  if (Deno.build.os !== 'windows' || Deno.build.arch !== 'x86_64' || !await healthy())
    throw Error('Antivirus unavailable')
  const handle = new BigUint64Array(1)
  if (amsi.AmsiInitialize(wide('CareLink Evidence'),handle) !== 0 || !handle[0])
    throw Error('AMSI unavailable')
  const context = handle[0] // opaque HAMSICONTEXT on Windows x64
  try {
    const result = new Uint32Array([0xffffffff])
    const ext = file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/png' ? 'png' : 'jpg'
    const status = amsi.AmsiScanBuffer(context,new Uint8Array(file.bytes),file.bytes.byteLength,
      wide('evidence.'+ext),null,result)
    if (status !== 0) throw Error('Scan did not complete')
    // Microsoft AMSI_RESULT_CLEAN or AMSI_RESULT_NOT_DETECTED only.
    return result[0] === 0 || result[0] === 1
  } finally { amsi.AmsiUninitialize(context) }
}

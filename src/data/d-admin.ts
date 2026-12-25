import type { AdminOperation as AOperation } from './supabase/a'

// Only actions with verified inputs. Publication requires authoritative policy content.
export type AdminOperation = Extract<AOperation,{kind:'organization_status'|'investigation_close'}>
type WithoutReason<T> = T extends unknown ? Omit<T,'reason'> : never
export type Change = WithoutReason<AdminOperation>
export type Submit = (operation:AdminOperation, password:string)=>Promise<void>
export type Policy = {policyType:'terms'|'privacy'|'emergency';version:string;contentSha256:string;createdAt:string}
type History = {id:string;resolvedAt:string|null;notes:{id:string;createdAt:string;note:string}[]}
export type StoredLimit = {
  key:'access_idle_minutes'|'emergency_minutes'|'evidence_mib'|'login_attempts'
  unit:'minutes'|'MiB'|'attempts'
  value:number
}
export type AdminControls = {
  organization?: Submit
  policy?: {
    publish?:(type:Policy['policyType'],password:string)=>Promise<Policy[]>
    read:()=>Promise<Policy[]>; limits?:()=>Promise<StoredLimit[]>}
  investigation?: {history:(id:string)=>Promise<History>; close:Submit}
}

// D presentation types for A's Phase 3.9 proposal. The server owns authentication,
// permission checks, challenge consumption, the settings allowlist and audit writes.
export type Change =
  | { kind:'organization_status'; organizationType:'hospital'|'laboratory'; organizationId:string;
      expectedStatus:'active'|'suspended'; status:'active'|'suspended' }
  | { kind:'platform_setting'; key:string; expectedValue:number; value:number }
  | { kind:'investigation_close'; flagId:string; expectedResolvedAt:null }

export type AdminOperation = Readonly<Change & { reason:string }>
export type Submit = (operation:AdminOperation, password:string)=>Promise<void>
export type Rule = { key:string; label:string; unit:string; value:number; min:number; max:number }
export type Note = { id:string; flagId:string; createdAt:string; note:string }
export type AdminControls = {
  organization?: Submit
  policy?: {read:()=>Promise<Rule[]>; submit:Submit}
  investigation?: {history:(id:string)=>Promise<Note[]>; close:Submit}
}

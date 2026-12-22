import type { ModuleA } from '../../../contract/api'
import type { doctorEmergencyActions } from '../../../data/doctor-emergency'
import type { EmergencyPort } from './emergency-port'
import { EmergencyRequestError } from './emergency-port'
import { checkedEmergencyDetail, confirmEmergencyView, loadAuthorizedEmergencyDetail,
  normalizeEmergencyView, validJustification, validOutcomeNote, type EmergencyView,
  type EmergencyClosedView } from '../emergency'

type Actions = ReturnType<typeof doctorEmergencyActions>
type Reads = {
  load(id: string): Promise<unknown>
  recordDetail(id: string, recordId: string): Promise<unknown>
}
type Binding = {sessionId:string;patientRef:string}
type Options = {
  auth: ModuleA['auth']
  actions: Actions
  state(id:string):Promise<unknown>
  reads: Reads
  userId:string
  workplaceId:string
  // Only an A-authorized resolver or recovery result can supply these.
  matchCareLinkId?:(id:string,confirmedPhone:string)=>Promise<unknown>
  recover?:(id:string)=>Promise<unknown>
  existing?:Binding
  clock?:()=>number
}
type ActiveState = {status:'active';sessionId:string;workplaceId:string;
  level:'summary'|'shared'|'private';privateCategory?:string;expiresAt:number}
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const categories = new Set(['consultation','diagnosis','prescription','lab','imaging','review'])
function deny():never {throw new EmergencyRequestError('Emergency access could not be confirmed. Refresh the session.')}
function object(value:unknown) {
  if(!value||typeof value!=='object'||Array.isArray(value))return deny()
  return value as Record<string,unknown>
}
function activeScope(v:ActiveState) {return [v.level,v.privateCategory]}

// QR identity/open, scope mutation and closure are A-owned. B provides only
// clinical projections and never grants access. The ordinary chart API is
// not used. Bind every response to the chosen doctor, hospital and grant.
export function createIntegratedEmergencyPort(options:Options) {
  const {auth,actions,reads,state,userId,workplaceId,matchCareLinkId,recover,existing,clock=Date.now}=options
  if(!uuid.test(userId)||!uuid.test(workplaceId))return deny()
  const grants=new Map<string,{patientRef:string;deadline?:number;closed?:EmergencyClosedView}>()
  function bind(result:Binding){
    if(!uuid.test(result.sessionId)||!uuid.test(result.patientRef))return deny()
    const old=grants.get(result.sessionId)
    if(old&&old.patientRef!==result.patientRef)return deny()
    if(!old)grants.set(result.sessionId,{patientRef:result.patientRef})
  }
  if(existing)bind(existing)
  async function checkActor(){
    const s=await auth.getSession(),a=s?.active
    if(!s||!(Date.parse(s.expiresAt)>clock())||a?.userId!==userId||a.role!=='doctor'||
      a.accountStatus!=='active'||a.ctxType!=='hospital'||a.ctxId!==workplaceId)return deny()
  }
  async function getState(id:string):Promise<ActiveState|EmergencyClosedView>{
    if(!grants.has(id))return deny()
    await checkActor()
    const v=object(await state(id))
    await checkActor()
    if(v.sessionId!==id||v.workplaceId!==workplaceId)return deny()
    if(v.status==='closed'){
      const closed=normalizeEmergencyView(v)
      if(closed.status!=='closed'||!uuid.test(closed.eventId))return deny()
      grants.get(id)!.closed=closed
      return closed
    }
    if(v.status!=='active'||grants.get(id)!.closed||
       (v.level!=='summary'&&v.level!=='shared'&&v.level!=='private')||
       typeof v.expiresAt!=='string'||!(Date.parse(v.expiresAt)>clock())||
       Date.parse(v.expiresAt)-clock()>7200000)return deny()
    const category=v.level==='private'?v.privateCategory:undefined
    if(v.level==='private'&&(typeof category!=='string'||!categories.has(category)))return deny()
    return {status:'active',sessionId:id,workplaceId,level:v.level,
      privateCategory:typeof category==='string'?category:undefined,expiresAt:Date.parse(v.expiresAt)}
  }
  async function load(id:string):Promise<EmergencyView>{
    const first=await getState(id)
    if(first.status==='closed')return first
    const binding=grants.get(id)!
    const raw=await reads.load(id)
    const last=await getState(id)
    if(last.status==='closed')return last // never return delayed clinical data
    if(JSON.stringify(activeScope(first))!==JSON.stringify(activeScope(last)))return deny()
    const deadline=Math.min(binding.deadline??Infinity,first.expiresAt,last.expiresAt)
    const view=confirmEmergencyView(raw,{sessionId:id,patientRef:binding.patientRef,workplaceId},clock(),deadline)
    if(view.status!=='active'||view.level!==last.level||view.privateCategory!==last.privateCategory)return deny()
    binding.deadline=Date.parse(view.expiresAt)
    return view
  }
  async function active(id:string,level?:'summary'|'shared'){
    const v=await getState(id)
    if(v.status!=='active'||(level&&v.level!==level)||
      (grants.get(id)!.deadline??Infinity)<=clock())return deny()
    return v
  }
  const api:EmergencyPort={
    async resolveQr(token){
      await checkActor()
      const result=await actions.resolveQr(token)
      await checkActor()
      return result
    },
    async matchCareLinkId(id,confirmedPhone){
      if(!matchCareLinkId)return deny()
      if(!/^\+[1-9]\d{7,14}$/.test(confirmedPhone))return deny()
      await checkActor()
      const result=object(await matchCareLinkId(id.trim(),confirmedPhone.trim()))
      await checkActor()
      if(typeof result.patientRef!=='string'||!result.patientRef.trim()||
        typeof result.maskedRef!=='string'||!result.maskedRef.trim())return deny()
      return {patientRef:result.patientRef,maskedRef:result.maskedRef}
    },
    async recover(id){
      if(!recover||!uuid.test(id))return deny()
      await checkActor()
      const raw=object(await recover(id))
      await checkActor()
      if(raw.status==='active'){
        const expiry=typeof raw.expiresAt==='string'?Date.parse(raw.expiresAt):NaN
        if(raw.sessionId!==id||raw.workplaceId!==workplaceId||typeof raw.patientRef!=='string'||
          !Number.isFinite(expiry)||expiry<=clock()||expiry-clock()>7200000)return deny()
        bind({sessionId:id,patientRef:raw.patientRef})
        grants.get(id)!.deadline=expiry
        return load(id)
      }
      if(raw.status==='closed'){
        const closed=normalizeEmergencyView(raw)
        if(closed.status!=='closed'||closed.sessionId!==id||closed.workplaceId!==workplaceId||!uuid.test(closed.eventId))return deny()
        grants.set(id,{patientRef:'',closed})
        return closed
      }
      return deny()
    },
    async open(declaration){
      await checkActor()
      const receipt=await actions.open(declaration)
      await checkActor()
      bind(receipt)
      return receipt
    },
    load,
    async expandShared(id,reason){
      if(!validJustification(reason))return deny()
      await active(id,'summary');await actions.expandShared(id,reason.trim());await checkActor()
    },
    async expandPrivate(id,category,reason){
      if(!categories.has(category)||!validJustification(reason))return deny()
      await active(id,'shared');await actions.expandPrivate(id,category,reason.trim());await checkActor()
    },
    async end(id){
      const v=await getState(id)
      if(v.status==='closed')return
      await actions.end(id)
      if((await getState(id)).status!=='closed')return deny()
    },
    async outcome(eventId,note){
      if(!validOutcomeNote(note))return deny()
      const entry=[...grants.entries()].find(([,v])=>v.closed?.eventId===eventId)
      if(!entry)return deny()
      const [id]=entry
      const v=await getState(id)
      if(v.status!=='closed'||v.eventId!==eventId||v.noteStatus!=='required'||
         !(Date.parse(v.noteDueAt)>clock()))return deny()
      await actions.outcome(eventId,note.trim())
      const after=await getState(id)
      if(after.status!=='closed'||after.eventId!==eventId||after.noteStatus!=='submitted')return deny()
    },
  }
  async function loadRecord(id:string,recordId:string){
    if(!uuid.test(recordId))return deny()
    const view=await load(id)
    if(view.status!=='active')return deny()
    const result=await loadAuthorizedEmergencyDetail(view,recordId,load,
      async(s,r)=>{await checkActor();const data=await reads.recordDetail(s,r);await checkActor();return data},clock)
    return checkedEmergencyDetail(result.detail,result.view,recordId,clock())
  }
  return {api,loadRecord}
}

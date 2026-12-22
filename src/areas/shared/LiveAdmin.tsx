import { PolicyLimits } from '../admin/PolicyLimits'
import { Policies } from '../admin/ProtectedActions'
import { Evidence } from '../admin/Evidence'
import { EmergencyUpdates } from '../hospital/EmergencyUpdates'
import { BookingUpdates } from '../hospital/BookingUpdates'
import { Schedule } from '../hospital/Schedule'
import { Directory } from '../admin/Directory'
import { useState, useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { useSession } from '../../auth/SessionProvider'
import { api, hospitalEmergencyUpdates, listDirectory, listAdminQueue, watchEmergencies } from '../../data'
import type { QueueRow } from '../../data'
import type { AffiliationDecision } from '../../contract/enums'
import { Button, Input, SidebarLayout, StatCard, useToast } from '../../ui/components'
import { fmtDateTime } from '../../ui/format'
import { allowedDecisions, NOTE_REQUIRED } from './affiliationMachine'

function useAction(onSaved?:()=>void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      // A successful refetch may remove this row and its mutation observer.
      onSaved?.()
      await client.invalidateQueries({queryKey:['admin']})
    },
  })
}

function Review({row}: {row: QueueRow}) {
  const [note,setNote] = useState('')
  const toast = useToast()
  const change = useAction(()=>{
    setNote('')
    toast.show('Review saved.')
  })
  function decide(decision: AffiliationDecision) {
    const {kind,id} = row
    const reason = note.trim()
    if (kind === 'affiliation') return api.affiliations.reviewAffiliation(id,decision,reason)
    if (kind === 'clinic') return api.affiliations.reviewClinicApplication(id,decision,reason)
    if (decision === 'approve' || decision === 'reject' || decision === 'request_info')
      return api.verification.reviewVerification(kind,id,decision,reason)
    throw new Error('Invalid decision')
  }
  const waiting = row.invitation && row.status === 'pending'
  return <article className="rounded-card bg-white border border-line p-5 space-y-3">
    <h2 className="font-bold">{row.name} · {row.kind}</h2>
    {row.kind==='affiliation' && <p>{row.invitation?'Hospital invitation':'Doctor request'}{row.department && ' · '+row.department}</p>}
    <p>{row.registration} {fmtDateTime(row.createdAt)} · {row.status.replace('_',' ')}</p>
    {row.registration && row.licence !== 'approved' && <p className="text-warn-ink">Licence unverified. Approval alone does not grant access.</p>}
    {row.kind==='doctor' && <Evidence row={row}/>}
    {waiting ? <p>Waiting for the doctor to accept.</p> : row.status !== 'info_requested' && <>
      <Input maxLength={1000} aria-label={'Review note for '+row.name} placeholder="Reason for decision" value={note} onChange={e=>setNote(e.target.value)} />
      <div className="flex gap-2 flex-wrap">{allowedDecisions(row.status).map(d =>
        <Button key={d} disabled={change.isPending || (NOTE_REQUIRED.includes(d) && !note.trim())}
          onClick={()=>change.mutate(()=>decide(d))}>{d.replace('_',' ')}</Button>)}</div>
    </>}
    {row.status==='info_requested' && <p>Waiting for more information.</p>}
    {change.error && <p role="alert">Review could not be saved. Check the decision and try again.</p>}
  </article>
}

function Audit({scope}:{scope:string}) {
  const [notes,setNotes] = useState<Record<string,string>>({})
  const change = useAction()
  const events = useQuery({queryKey:['admin',scope,'events'],queryFn:api.admin.getEmergencyFeed,refetchInterval:5000})
  const [filter,setFilter] = useState('')
  const [status,setStatus] = useState('')
  const [actor,setActor] = useState('')
  const visible = events.data?.filter(e=>!status || e.status===status)
  const last = useRef<string>()
  const toast = useToast()
  const {refetch} = events
  useEffect(()=>watchEmergencies?.(()=>void refetch()),[refetch])
  useEffect(()=>{
    const newest = events.data?.[0]
    if(!events.data) return
    if(newest && last.current !== undefined && last.current !== newest.id)
      toast.show('Emergency access opened · '+newest.patientMaskedId,'error')
    last.current=newest?.id ?? ''
  },[events.data,toast])
  const activity = useQuery({queryKey:['admin',scope,'activity'],queryFn:api.admin.listActivity})
  const matching = activity.data?.filter(a=>
    (!actor || (actor==='system' ? !a.actorUserId : a.actorUserId===actor)) &&
    a.action.toLowerCase().includes(filter.trim().toLowerCase()))
  const log = useQuery({queryKey:['admin',scope,'log'],queryFn:()=>api.audit.verifyAuditChain(null,null)})
  return <div className="space-y-4 min-w-0 [overflow-wrap:anywhere]">
    <h2 className="font-bold">Emergency monitoring · refreshes every five seconds</h2>
    <div className="flex flex-wrap items-center gap-3">
      <label>Review state <select className="rounded-control border border-line p-2" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">All events</option>
        <option value="awaiting_review">Awaiting review</option>
        <option value="reviewed_ok">Reviewed</option>
        <option value="flagged">Flagged</option>
      </select></label>
      <Link className="underline" to="/admin/flags">Investigate security flags</Link>
    </div>
    {!events.error && !!events.data?.length && !visible?.length && <p role="status">No events in this state.</p>}
    {events.isLoading && <p role="status">Loading events…</p>}
    {!events.error && events.data?.length===0 && <p>No emergency events.</p>}
    {change.isSuccess && <p role="status">Review saved.</p>}
    {!events.error && visible?.map(e=><article className={'border rounded-card p-4 space-y-2 '+(e.status==='awaiting_review'?'border-danger bg-danger-soft':'border-line bg-white')} key={e.id}>
      <p>{e.patientMaskedId} · {fmtDateTime(e.openedAt)} · {e.status.replaceAll('_',' ')} · Doctor {e.doctorUserId?.slice(-8) || 'unavailable'}</p>
      {e.status==='awaiting_review' && <>
        <Input maxLength={1000} aria-label={'Review reason for '+e.patientMaskedId} placeholder="Reason required to flag" value={notes[e.id]??''} onChange={v=>setNotes({...notes,[e.id]:v.target.value})}/>
        {(['reviewed_ok','flagged'] as const).map(outcome=><Button key={outcome}
          disabled={change.isPending || (outcome==='flagged' && !notes[e.id]?.trim())}
          onClick={()=>change.mutate(()=>api.access.reviewEmergencyEvent(e.id,outcome,notes[e.id]?.trim()??''))}>
          {outcome==='flagged'?'Flag':'Mark reviewed'}</Button>)}
      </>}
    </article>)}
    <h2 className="font-bold">Audit log</h2>
    <Button loading={log.isFetching} onClick={()=>void log.refetch()}>Verify now</Button>
    {log.data && !log.isError && <p role="status">{log.data.intact?'Log Verified':'Log Integrity Failed · '+log.data.firstBrokenId}</p>}
    {events.error && <div role="alert">Emergency feed unavailable. <Button onClick={()=>void events.refetch()}>Retry feed</Button></div>}
    {activity.error && <div role="alert">Audit activity unavailable. <Button onClick={()=>void activity.refetch()}>Retry activity</Button></div>}
    {log.error && <p role="alert">Verification unavailable. Select Verify now to retry.</p>}
    {change.error && <p role="alert">Review could not be saved. Check your access and try again.</p>}
    <Input type="search" aria-label="Search actions" placeholder="Search audit actions" value={filter} onChange={e=>setFilter(e.target.value)}/>
    {!activity.error && !!activity.data?.length && <label>Actor <select className="max-w-full rounded-control border border-line p-2" value={actor} onChange={e=>setActor(e.target.value)}>
      <option value="">All actors</option>
      {[...new Set(activity.data.map(a=>a.actorUserId || 'system'))].map(id=>
        <option key={id} value={id}>{id==='system'?'System':'User '+id.slice(-8)}</option>)}
    </select></label>}
    {activity.isLoading && <p role="status">Loading audit activity…</p>}
    {!activity.error && !!activity.data?.length && !matching?.length && <p>No matching actions.</p>}
    {!activity.error && activity.data?.length===0 && <p>No activity.</p>}
    {!activity.error && matching?.map(a=><p key={a.id}>{fmtDateTime(a.createdAt)} · {a.action} · {a.actorUserId?'User '+a.actorUserId.slice(-8):'System'}</p>)}
  </div>
}

export function eligible(row: QueueRow): row is QueueRow & {doctorId:string} {
  return row.kind==='affiliation' && row.status==='approved' && row.licence==='approved' && !!row.doctorId
}

const verificationTypes = [['doctor','Doctors'],['hospital','Hospitals'],['laboratory','Laboratories'],['clinic','Private clinics']] as const

export function LiveAdmin() {
  const {session,signOut} = useSession()
  const a = session!.active
  const hospital = a.role==='hospital_admin'
  const controls = a.role==='main_admin' && a.accountStatus==='active'
    ? listDirectory?.controls?.(api.auth,a.userId) ?? {} : {}
  const root = hospital?'/hospital':'/admin'
  const scope = a.userId+root+a.ctxId
  const nav = [
    {to:root,label:'Overview',end:true},
    {to:root+(hospital?'/affiliations':'/verification'),label:hospital?'Doctor affiliations':'Verification queue'},
    ...(hospital?[{to:'/hospital/schedules',label:'Schedules and bookings'}]:[{to:'/admin/hospital',label:'Hospitals'},{to:'/admin/laboratory',label:'Laboratories'},
      {to:'/admin/people',label:'People and access'},{to:'/admin/audit',label:'Audit and emergency review'},
      {to:'/admin/flags',label:'Security flags'},{to:'/admin/policies',label:'Policies'}]),
  ]
  const path = useLocation().pathname.replace(/\/+$/, '') || '/'
  const [email,setEmail] = useState('')
  const invite = useAction()
  const stats = useQuery({queryKey:['admin',scope,'stats'],enabled:path===root,queryFn:hospital?api.admin.getHospitalStats:api.admin.getPlatformStats})
  const queue = useQuery({queryKey:['admin',scope,'queue'],queryFn:listAdminQueue,refetchInterval:30000,enabled:path===nav[1]?.to || path===root || (hospital && path==='/hospital/schedules')})
  const [params,setParams] = useSearchParams()
  const requested = params.get('kind')
  const kind = requested==='hospital'||requested==='clinic'||requested==='laboratory'?requested:'doctor'
  const rows = queue.data?.filter(row=>row.kind===(hospital?'affiliation':kind))
  if(!hospital && path==='/admin/hospitals') return <Navigate replace to="/admin/hospital"/>
  const title = hospital?'Hospital Admin':'CareLink Admin'
  return <SidebarLayout nav={nav} title={title} user={title} roleLabel={title}
    switchItems={[{label:title,current:true,authorised:true,href:root}]} onSignOut={()=>void signOut()}>
    <div className="space-y-4 min-w-0 [overflow-wrap:anywhere]">
      <h1 className="font-display text-2xl font-bold">{nav.find(n=>n.to===path)?.label??'Page unavailable'}</h1>
      {!nav.some(n=>n.to===path) && <p role="alert">This page is unavailable. <Link className="underline" to={root}>Return to overview</Link></p>}
      {!hospital && path==='/admin/policies' && controls.policy && <Policies scope={scope} service={controls.policy}/>}
      {!hospital && path==='/admin/policies' && <PolicyLimits scope={scope} read={controls.policy?.limits}/>}
      {path===root && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.isLoading && <p role="status">Loading…</p>}
        {stats.error && <div role="alert">Overview unavailable. <Button onClick={()=>void stats.refetch()}>Retry</Button></div>}
        {stats.data && !stats.error && !Object.keys(stats.data).length && <p>No statistics available.</p>}
        {!stats.error && Object.entries(stats.data??{}).map(([k,v])=><StatCard key={k} label={k.replaceAll('_',' ')} value={v}/>)}
      </div>}
      {!hospital && path===root && <section aria-label="Pending verifications" className="rounded-card border border-line bg-white p-4 space-y-3">
        <h2 className="font-bold">Pending verifications</h2>
        {queue.isLoading && <p role="status">Loading queue…</p>}
        {queue.error && <div role="alert">Queue unavailable. <Button onClick={()=>void queue.refetch()}>Retry queue</Button></div>}
        {!queue.error && queue.data && <div className="grid gap-3 sm:grid-cols-2">
          {verificationTypes.map(([key,label])=>
            <Link className="flex justify-between gap-2 rounded-control bg-paper p-3 hover:bg-ice" key={key} to={'/admin/verification?kind='+key}>
              {label}<strong>{queue.data.filter(row=>row.kind===key && row.status==='pending').length}</strong>
            </Link>)}
        </div>}
      </section>}
      {path===nav[1]?.to && <>
        {hospital && <form className="flex flex-wrap gap-2" onSubmit={e=>{
          e.preventDefault()
          if(a.ctxId) invite.mutate(()=>api.affiliations.inviteDoctor(a.ctxId!,email),{onSuccess:()=>setEmail('')})
        }}>
          <Input type="email" required aria-label="Doctor email" placeholder="Doctor email" value={email} onChange={e=>setEmail(e.target.value)}/>
          <Button loading={invite.isPending} type="submit">Invite</Button>
        </form>}
        {invite.error && <p role="alert">Invitation could not be sent. Check the email and your access.</p>}
        {invite.isSuccess && <p role="status">Invitation sent.</p>}
        {!hospital && <div role="group" aria-label="Verification type" className="flex flex-wrap gap-2">
          {verificationTypes.map(([key,label])=>
            <Button key={key} aria-pressed={kind===key} variant={kind===key?'primary':'secondary'} onClick={()=>setParams({kind:key})}>{label}</Button>)}
        </div>}
        {!hospital && kind==='doctor' && <p className="text-sm text-muted">Check each document before approval. Defer the decision if access is unavailable.</p>}
        {!hospital && kind==='clinic' && <p className="text-sm text-muted">
          Professional evidence preview is unavailable. Defer decisions that require document checks.</p>}
        {queue.isLoading && <p role="status">Loading queue…</p>}
        {queue.error && <div role="alert">Queue unavailable. <Button onClick={()=>void queue.refetch()}>Retry</Button></div>}
        {!queue.error && rows?.length===0 && <p>Queue is empty.</p>}
        {!queue.error && rows?.map(row=><Review row={row} key={scope+row.kind+row.id+row.status}/>)}
      </>}
      {hospital && path===root && import.meta.env.DEV && import.meta.env.MODE==='admin' &&
       import.meta.env.VITE_DATA_MODE==='supabase' && import.meta.env.VITE_SUPABASE_URL==='http://127.0.0.1:54321' &&
       import.meta.env.VITE_D_LOCAL_EMERGENCY_UPDATES==='true' && hospitalEmergencyUpdates &&
       a.accountStatus==='active' && a.ctxType==='hospital' && a.ctxId &&
       <EmergencyUpdates userId={a.userId} hospitalId={a.ctxId} service={hospitalEmergencyUpdates}/>}
      {hospital && (path==='/hospital/schedules'||path===root) && <>
        {import.meta.env.DEV && import.meta.env.MODE==='admin' && import.meta.env.VITE_DATA_MODE==='supabase' &&
         import.meta.env.VITE_SUPABASE_URL==='http://127.0.0.1:54321' && import.meta.env.VITE_D_LOCAL_BOOKING_UPDATES==='true' &&
         a.accountStatus==='active' && a.ctxType==='hospital' && a.ctxId && <BookingUpdates user={a.userId} hospital={a.ctxId} scope={scope}/>}
        {queue.isLoading && <p role="status">Loading doctors…</p>}
        {queue.isError ? <div role="alert">Doctor list unavailable. <Button onClick={()=>void queue.refetch()}>Retry</Button></div> :
          queue.data && <Schedule summary={path===root} doctors={queue.data.filter(eligible).map(row=>({id:row.doctorId,name:row.name}))}/>}
      </>}
      {!hospital && path==='/admin/audit' && <Audit key={scope} scope={scope}/>}
      {!hospital && (["hospital","laboratory","people","flags"] as const).map(section=>path==="/admin/"+section && <Directory controls={controls} section={section} key={section} scope={scope}/>)}
    </div>
  </SidebarLayout>
}

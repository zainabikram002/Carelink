import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { DoctorAiOverview } from '../../doctor/pages/DoctorAiOverview'
import { DoctorLabExplanation } from '../../doctor/pages/DoctorLabExplanation'
import { visibleRecords, type CareRoute, type RecordDetail, type SharedRecord } from '../../doctor/clinical'
import { aiDemoLabResults } from '../../../data/ai-demo-fixtures'
import { demoLabFacts } from '../lab-bridge'
import { demoGatewayUrl } from '../client'
import '../../../base.css'

function appointment():CareRoute {
  return {id:crypto.randomUUID(),workplaceId:'fictional-workplace',patientId:'fictional-patient',label:'Fictional patient',maskedRef:'DEMO',visit:'appointment',accessType:'appointment',expiresAt:new Date(Date.now()+15*60_000).toISOString(),active:true}
}
function Demo(){
  const [route,setRoute]=useState(appointment)
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer)},[])
  const allowed=route.active && Date.parse(route.expiresAt)>now
  const base={patientId:route.patientId,sessionId:route.id,visibility:'shared',status:'active',date:'2026-12-15T10:00:00Z'} as const
  const lab:SharedRecord={...base,id:'demo-lab-record',title:'Complete blood count',kind:'lab',source:'lab_submitted'}
  const consultation:SharedRecord={...base,id:'demo-consultation',title:'Annual follow-up',kind:'consultation',source:'hospital_verified'}
  const prescription:SharedRecord={...base,id:'demo-prescription',title:'Vitamin D supplement',kind:'prescription',source:'hospital_verified'}
  const privateRecord:SharedRecord={...base,id:'demo-private-record',title:'Private fictional record',kind:'consultation',source:'hospital_verified',visibility:'private'}
  const details:RecordDetail[]=[
    {record:lab,facts:demoLabFacts(aiDemoLabResults)},
    {record:consultation,facts:[{section:'consultations',text:'Routine fictional follow-up.'},{section:'notes',text:'Follow-up visit documented in the fictional record.'},{section:'notes',text:'Review the recorded report at a follow-up visit.'}]},
    {record:prescription,facts:[{section:'notes',text:'Vitamin D supplement · Weekly. Fictional demonstration record; complete prescription instructions were not supplied.'}]},
    {record:privateRecord,facts:[{section:'notes',text:'Private fictional note.'}]},
  ]
  const records=visibleRecords(details.map(d=>d.record),route,route.workplaceId,now)
  const load=async(id:string)=>{
    const row=details.find(d=>d.record.id===id)
    if(!row || !visibleRecords([row.record],route,route.workplaceId,Date.now()).length)throw Error('DEMO_SCOPE_DENIED')
    return structuredClone(row)
  }
  return <main className="mx-auto max-w-5xl space-y-5 px-5 py-8">
    <header className="rounded-xl border border-line bg-white p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-teal">CareLink · AI-only preview</p>
      <h1 className="mt-1 text-2xl font-bold text-navy">Doctor AI — fictional appointment</h1>
      <p className="mt-2 text-sm text-muted">This isolated demonstration runs the actual doctor AI components without mounting the unfinished doctor website. {demoGatewayUrl()?'Shared local gateway configured.':'Mock mode: no external provider.'}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="rounded-lg bg-navy px-4 py-2 font-semibold text-white" onClick={()=>setRoute(r=>allowed?{...r,active:false}:appointment())}>{allowed?'End fictional access':'Start new fictional appointment'}</button>
        <span className="text-sm font-medium text-teal">{allowed?'Appointment scope active':'Access ended or expired · AI hidden'}</span>
      </div>
      <p className="mt-2 text-xs text-muted">The private fixture is excluded from the authorized chart.</p>
    </header>
    <DoctorAiOverview route={route} workplaceId={route.workplaceId} records={records} loadRecordDetail={load} mode="mock"/>
    {records.filter(record=>record.kind==='lab').map(record=><article key={record.id} id={'carelink-record-'+record.id} className="space-y-3 rounded-xl border border-line bg-white p-5"><h2 className="text-lg font-bold text-navy">{record.title}</h2><DoctorLabExplanation record={record} route={route} workplaceId={route.workplaceId} load={load} mode="mock"/></article>)}
  </main>
}
const root=document.getElementById('root')
if(!root)throw Error('Missing preview root')
createRoot(root).render(<StrictMode>{import.meta.env.DEV && import.meta.env.VITE_DATA_MODE==='mock'?<Demo/>:<p>AI preview is only available in local mock mode.</p>}</StrictMode>)

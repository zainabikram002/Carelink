import * as React from "react";
import { ArrowLeft, RefreshCw, MapPin } from "lucide-react";
import { bodyMarkers, bodyRegions, currentBodyChart, recordsForBodyRegion, regionOf, filterRegionalRecords } from "../body-map";
import type { BodyChart, BodyRegion, BodyView, BodyMarker } from "../body-map";
import { authorizedDetail, remainingSeconds } from "../clinical";
import type { CareRoute, RecordDetail, SharedRecord } from "../clinical";
import { sourceLabels } from "../medical-summary";
import { ReportFileViewer } from "./ReportFilePreview";
import type { ReportFilePort } from "../backend/report-file-port";
const frontImage=new URL("../assets/anatomy-front.png",import.meta.url).href;
const backImage=new URL("../assets/anatomy-back.svg",import.meta.url).href;
const panel="rounded-xl border border-[#DDE3EA] bg-white overflow-hidden";
const button="rounded-[7px] border border-[#D5E1EB] bg-white px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#E5EFFB] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
type Filter=BodyRegion|"All shared records";
type MapState={kind:"loading"}|{kind:"error"}|{kind:"ready";rows:SharedRecord[];expiresAt:string};
type Props={route:CareRoute;workplaceId:string;loadChart:()=>Promise<BodyChart>;loadRecordDetail?:(id:string)=>Promise<RecordDetail>;reportFiles?:ReportFilePort;mode?:"mock"|"supabase";back:()=>void};
export function PatientBodyMap(props:Props){return <MapWorkspace key={JSON.stringify([props.route.id,props.route.patientId,props.workplaceId])} {...props}/>;}
// Re-read the authoritative existing chart, including when clicking regions.
// A/B authorization remains the security boundary. Polling is display refresh,
// not a substitute for server revalidation or eventual realtime invalidation.
function MapWorkspace({route,workplaceId,loadChart,loadRecordDetail,reportFiles,mode,back}:Props){
  const [view,setView]=React.useState<BodyView>("Front");
  const [region,setRegion]=React.useState<Filter>("All shared records");
  const [query,setQuery]=React.useState("");
  const [kind,setKind]=React.useState<SharedRecord["kind"]|"all">("all");
  const [marker,setMarker]=React.useState("");
  const [state,setState]=React.useState<MapState>({kind:"loading"});
  const [version,refresh]=React.useReducer((n:number)=>n+1,0);
  const [now,setNow]=React.useState(Date.now());
  const [detail,setDetail]=React.useState<RecordDetail>();
  const [detailError,setDetailError]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const generation=React.useRef(0), mounted=React.useRef(true);
  const latest=React.useRef({loadChart,loadRecordDetail,route,workplaceId});
  latest.current={loadChart,loadRecordDetail,route,workplaceId};
  const invalidate=React.useCallback(()=>{generation.current++;},[]);
  React.useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;invalidate();};},[invalidate]);
  React.useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
  React.useEffect(()=>{
    let live=true,seq=0;
    async function read(clear:boolean){
      const token=++seq,scope=latest.current;
      if(clear){generation.current++;setBusy(false);setState({kind:"loading"});setDetail(undefined);setDetailError(false);}
      try{
        const snapshot=await scope.loadChart();
        const rows=currentBodyChart(snapshot,scope.route,scope.workplaceId,Date.now());
        if(live&&seq===token){
          setState({kind:"ready",rows,expiresAt:snapshot.route.expiresAt});
          setDetail(d=>d&&rows.some(r=>r.id===d.record.id&&authorizedDetail(d,r,scope.route,scope.workplaceId,Date.now()))?d:undefined);
        }
      }catch{if(live&&seq===token){generation.current++;setBusy(false);setState({kind:"error"});setDetail(undefined);}}
    }
    void read(true);
    const t=window.setInterval(()=>{if(document.visibilityState==="visible")void read(false);},15000);
    const focus=()=>void read(true);
    window.addEventListener("focus",focus);
    return()=>{live=false;seq++;clearInterval(t);window.removeEventListener("focus",focus);};
  },[region,version]);
  const scopeActive=remainingSeconds(route,workplaceId,now)>0;
  const current=scopeActive&&state.kind==="ready"&&Date.parse(state.expiresAt)>now?state.rows:[];
  const regional=recordsForBodyRegion(current,route,workplaceId,now,region);
  const rows=filterRegionalRecords(regional,query,kind);
  const counts=(r:Filter)=>recordsForBodyRegion(current,route,workplaceId,now,r).length;
  function choose(r:Filter,m=""){
    generation.current++;
    setDetail(undefined);setDetailError(false);setBusy(false);
    setMarker(m);setState({kind:"loading"});setRegion(r);refresh();
  }
  function changeView(next:BodyView){setView(next);setMarker("");}
  function navigateTo(m:BodyMarker){choose(m.region,m.label);}
  async function open(r:SharedRecord){
    if(!latest.current.loadRecordDetail||!remainingSeconds(route,workplaceId,Date.now())||busy)return;
    const ticket=++generation.current;
    setDetail(undefined);setDetailError(false);setBusy(true);
    try{
      const result=await latest.current.loadRecordDetail(r.id);
      if(!authorizedDetail(result,r,route,workplaceId,Date.now()))throw Error("Record unavailable.");
      if(mounted.current&&ticket===generation.current)setDetail(result);
    }catch{if(mounted.current&&ticket===generation.current)setDetailError(true);}
    finally{if(mounted.current&&ticket===generation.current)setBusy(false);}
  }
  if(!scopeActive)return <p role="alert">Patient access expired. Return to My patients.</p>;
  const safeDetail=detail&&rows.some(r=>r.id===detail.record.id&&authorizedDetail(detail,r,route,workplaceId,Date.now()));
  const heading=region==="All shared records"?region:region==="Unclassified"?"Unclassified records":region+" records";
  return <section className="space-y-4 text-[#0F2744]">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-[#526679]">Navigation aid, not a diagnostic tool.</p><button className={button+" inline-flex items-center gap-2"} onClick={back}><ArrowLeft size={16} aria-hidden="true"/> Clinical records</button></div>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-[#DDE3EA]"><h2 className="font-bold text-lg">Anatomy view</h2><div className="flex rounded-lg bg-[#EEF2F6] p-1">{(["Front","Back"] as const).map(v=><button key={v} aria-pressed={view===v} className={"rounded-md px-3 py-2 text-sm font-semibold "+(view===v?"bg-[#DBEAFE]":"")} onClick={()=>changeView(v)}>{v}</button>)}</div></div>
        <div className="bg-[#F1F5F8] p-4 flex justify-center"><div className="relative w-full max-w-[310px] overflow-hidden rounded-lg aspect-[504/680] bg-[#F2EEE4]">
          <img className="w-full h-full object-fill" src={view==="Front"?frontImage:backImage} alt={view+" anatomy illustration for region navigation, not diagnosis"}/>
          {bodyMarkers[view].map((m,i)=><button key={m.label} type="button" aria-label={"Select "+m.label+" ("+m.region+")"} aria-pressed={marker===m.label} title={m.region+" · "+counts(m.region)+" shared records"} onClick={()=>navigateTo(m)} style={{left:m.x+"%",top:m.y+"%"}} className={"absolute grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-xs font-bold shadow focus-visible:outline-2 focus-visible:outline-[#719AC3] "+(marker===m.label?"bg-[#0F2744] ring-2 ring-[#7EB1DF] text-white":(counts(m.region)>0?"bg-teal-700 text-white":"bg-[#526679] text-white"))}>{i+1}</button>)}
        </div></div>
        <div className="flex flex-wrap gap-2 border-t border-[#DDE3EA] p-3">{bodyMarkers[view].map((m,i)=><button key={m.label} aria-pressed={marker===m.label} className={button+(marker===m.label?" !bg-[#DBEAFE]":"")} onClick={()=>navigateTo(m)}><span className="mr-1 inline-block rounded-full bg-[#E5EFFB] px-1.5">{i+1}</span> {m.label}</button>)}</div>
        <p className="px-4 py-2 text-xs text-[#526679]"><span className="mr-1 inline-block size-2 rounded-full bg-teal-700"/> Region has shared records. Not a medical finding.</p>
        <div className="flex flex-wrap gap-2 border-t border-[#DDE3EA] p-3" aria-label="Body regions">{(["All shared records",...bodyRegions] as const).map(r=><button key={r} aria-pressed={region===r} className={button+(region===r?" !bg-[#DBEAFE]":"")} onClick={()=>choose(r)}>{r}{state.kind==="ready"?" ("+counts(r)+")":""}</button>)}</div>
      </section>
      <section className={panel} aria-label="Regional records">
        <div className="flex items-center justify-between gap-3 border-b border-[#DDE3EA] px-5 py-4"><h2 className="text-lg font-bold">{heading}</h2><button title="Refresh authorized records" aria-label="Refresh authorized records" onClick={()=>choose(region,marker)} className={button}><RefreshCw size={16} aria-hidden="true"/></button></div>
        <div className="grid gap-2 border-b border-[#DDE3EA] p-4 sm:grid-cols-[1fr_auto]">
          <label className="text-sm font-semibold">Search records<input className="mt-1 block w-full rounded-lg border border-[#D5E1EB] p-2 font-normal" type="search" value={query} onChange={e=>{setQuery(e.target.value);setDetail(undefined);}} placeholder="Title, body region or date"/></label>
          <label className="text-sm font-semibold">Record type<select className="mt-1 block w-full rounded-lg border border-[#D5E1EB] p-2 font-normal" value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setDetail(undefined);}}>{[["all","All types"],["lab","Laboratory & imaging"],["consultation","Consultations"],["diagnosis","Diagnoses"],["prescription","Prescriptions"],["upload","Patient uploads"]].map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
          {state.kind==="ready"&&<p className="text-xs text-[#526679] sm:col-span-2">{rows.length} of {regional.length} records in selected region · newest first</p>}
        </div>
        {marker&&<div className="flex items-center justify-between gap-2 border-b border-[#DDE3EA] bg-[#F1F5F8] px-5 py-3 text-sm"><strong className="flex items-center gap-2"><MapPin size={16}/>{marker}</strong><span className="text-[#526679]">Selected anatomy · {region} records</span></div>}
        {state.kind==="error"?<p role="alert" className="p-5">Access or record retrieval could not be confirmed. <button className={button} onClick={()=>choose(region,marker)}>Retry</button></p>:state.kind==="loading"?<p role="status" className="p-5 text-[#526679]">Checking authorized records…</p>:Date.parse(state.expiresAt)<=now?<p role="alert" className="p-5">Patient access expired.</p>:rows.length===0?<p className="px-5 py-8 text-center text-sm text-[#526679]">{regional.length?"No records match these filters.":"No permitted records for this region."}</p>:rows.map(r=><article className="border-b border-[#DDE3EA] p-5" key={r.id}>
          <div className="flex flex-wrap gap-2 justify-between items-start"><div className="min-w-0 break-words"><h3 className="font-bold">{r.title}</h3><p className="mt-1 text-sm text-[#526679]">{r.date} · {sourceLabels[r.source]}</p><p className="mt-1 text-xs text-[#526679]">{regionOf(r.bodyRegion)==="Unclassified"?"Region not specified or unrecognized":r.bodyRegion}</p></div>{loadRecordDetail&&<button className={button} disabled={busy} onClick={()=>void open(r)}>View record</button>}</div>
          {safeDetail&&detail?.record.id===r.id&&<section className="mt-3 rounded-lg bg-[#F8FAFC] border border-[#DDE3EA] p-3 space-y-2" aria-label="Record preview"><div className="flex justify-between gap-2"><h4 className="font-bold">Record details</h4><button className={button} onClick={()=>setDetail(undefined)}>Close record</button></div>{detail.facts.length?detail.facts.map((f,i)=><p key={i} className="whitespace-pre-wrap break-words text-sm">{f.text}</p>):<p className="text-sm">No information available for the record content.</p>}{(["lab","imaging","upload"].includes(r.kind))&&reportFiles&&<ReportFileViewer record={r} route={route} workplaceId={workplaceId} port={reportFiles} mode={mode??"supabase"}/>}</section>}
        </article>)}
        {detailError&&<p role="alert" className="p-3 text-sm text-red-800">Record access could not be confirmed. Refresh authorized records.</p>}
        <p className="bg-[#F1F5F8] px-5 py-4 text-sm text-[#526679]">Records are grouped using explicitly recorded body regions. Missing or unrecognized regions appear under Unclassified.</p>
      </section>
    </div>
  </section>;
}

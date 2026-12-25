import * as React from "react";
import type { CareRoute, SharedRecord } from "../clinical";
import type { ReportFile, ReportFilePort, AttachmentPort } from "../backend/report-file-port";

const button="rounded-[7px] border border-[#D5E1EB] bg-white px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] disabled:opacity-50";
type Preview={file:ReportFile;url:string;expiresAt:string};
type Props={record:SharedRecord;route:CareRoute;workplaceId:string;port:ReportFilePort;mode:"mock"|"supabase"};
export function ReportFileViewer(props:Props){
  return <AttachmentViewer key={JSON.stringify([props.route.id,props.route.patientId,props.workplaceId,props.record.id])} record={props.record} port={props.port} mode={props.mode} expiresAt={props.route.expiresAt} authorized={props.route.active&&props.route.workplaceId===props.workplaceId}/>;
}
type AttachmentProps<R>={record:R;port:AttachmentPort<R>;mode:"mock"|"supabase";expiresAt:string;authorized:boolean};
export function AttachmentViewer<R>({record,port,mode,expiresAt,authorized}:AttachmentProps<R>){
  const [show,setShow]=React.useState(false);
  const [files,setFiles]=React.useState<ReportFile[]>([]);
  const [preview,setPreview]=React.useState<Preview>();
  const [busy,setBusy]=React.useState(false);
  const [error,setError]=React.useState(false);
  const [now,setNow]=React.useState(Date.now());
  const latest=React.useRef({record,expiresAt,authorized,port});
  latest.current={record,expiresAt,authorized,port};
  const generation=React.useRef(0),controller=React.useRef<AbortController>(),url=React.useRef<string>();
  const currentPreview=React.useRef<Preview>();
  const active=React.useCallback(()=>latest.current.authorized&&Date.parse(latest.current.expiresAt)>Date.now(),[]);
  const clearPreview=React.useCallback(()=>{
    if(url.current){URL.revokeObjectURL(url.current);url.current=undefined;}
    currentPreview.current=undefined;setPreview(undefined);
  },[]);
  const reset=React.useCallback(()=>{
    generation.current++;controller.current?.abort();controller.current=undefined;
    clearPreview();setFiles([]);setBusy(false);setShow(false);
  },[clearPreview]);
  React.useEffect(()=>()=>{generation.current++;controller.current?.abort();if(url.current)URL.revokeObjectURL(url.current);},[]);
  React.useEffect(()=>{
    if(!show)return;
    const t=window.setInterval(()=>{
      setNow(Date.now());
      if(!active()){reset();return;}
      const p=currentPreview.current;
      if(p&&Date.parse(p.expiresAt)<=Date.now())clearPreview();
    },1000);
    let checking=false;
    async function check(){
      if(checking)return;
      const token=generation.current;checking=true;
      try{
        const current=await latest.current.port.list(latest.current.record);
        if(token!==generation.current)return;
        if(!active()){reset();return;}
        setFiles(current);
        const p=currentPreview.current;
        if(p&&!current.some(f=>f.id===p.file.id&&f.name===p.file.name&&f.mime===p.file.mime&&f.size===p.file.size))clearPreview();
      }catch{if(token===generation.current){reset();setError(true);}}
      finally{checking=false;}
    }
    const poll=window.setInterval(()=>{if(document.visibilityState==="visible")void check();},15_000);
    const focus=()=>void check();
    window.addEventListener("focus",focus);
    return()=>{clearInterval(t);clearInterval(poll);window.removeEventListener("focus",focus);};
  },[show,reset,active,clearPreview]);
  async function list(){
    if(!active()||busy)return;
    setError(false);setShow(true);setBusy(true);setNow(Date.now());
    const token=++generation.current;
    try{
      const result=await latest.current.port.list(latest.current.record);
      if(token===generation.current&&active())setFiles(result);
      else if(token===generation.current)reset();
    }catch{if(token===generation.current){reset();setError(true);}}
    finally{if(token===generation.current)setBusy(false);}
  }
  async function open(id:string){
    if(!active()||busy)return;
    clearPreview();setError(false);setBusy(true);setNow(Date.now());
    const token=++generation.current,abort=new AbortController();controller.current=abort;
    try{
      const result=await latest.current.port.open(latest.current.record,id,abort.signal);
      if(token!==generation.current||!active()||Date.parse(result.expiresAt)<=Date.now())return;
      const objectUrl=URL.createObjectURL(result.blob);
      url.current=objectUrl;
      const p={file:result.file,url:objectUrl,expiresAt:result.expiresAt};currentPreview.current=p;setPreview(p);
    }catch{if(token===generation.current){reset();setError(true);}}
    finally{if(token===generation.current){controller.current=undefined;setBusy(false);}}
  }
  if(!authorized||!(Date.parse(expiresAt)>now))return null;
  const safe=preview&&Date.parse(preview.expiresAt)>now;
  return <section className="space-y-3 rounded-lg border border-[#D5E1EB] bg-white p-3" aria-label="Original report files">
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>Original report files</strong><button type="button" className={button} onClick={show?reset:()=>void list()} aria-expanded={show}>{show?"Close files":"Check available files"}</button></div>
    {mode==="mock"&&<p className="text-xs text-[#526679]">Fictional local upload preview. Files are held only in this rehearsal.</p>}
    {error&&<p role="alert" className="text-sm text-red-800">Original report unavailable or access expired. Check available files again.</p>}
    {show&&<>{busy&&<p role="status" className="text-sm">Checking authorized file…</p>}{!busy&&files.length===0&&<p className="text-sm text-[#526679]">No original file is available for this report.</p>}
      {files.map(f=><div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D5E1EB] pt-2"><div className="min-w-0"><p className="break-all text-sm font-semibold">{f.name}</p><p className="text-xs text-[#526679]">{f.mime==="application/pdf"?"PDF":f.mime==="image/png"?"PNG":"JPG"} · {Math.ceil(f.size/1024)} KB</p></div><button type="button" className={button} disabled={busy} onClick={()=>void open(f.id)}>Preview file</button></div>)}
      {safe&&preview&&<div className="space-y-2 rounded-lg bg-[#F8FAFC] p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="break-all">{preview.file.name}</strong><button className={button} onClick={clearPreview}>Close preview</button></div>
        <p className="text-xs text-[#526679]">Preview available for {Math.ceil((Date.parse(preview.expiresAt)-now)/1000)} seconds.</p>
        {preview.file.mime==="application/pdf"?<><p className="text-sm">Open the original PDF using your browser's built-in viewer.</p><a className={button+" inline-block"} href={preview.url} target="_blank" rel="noopener noreferrer">Open original PDF</a><p className="text-xs text-[#526679]">An already opened or saved copy cannot be recalled. Close it when care is complete.</p></>:<img className="max-h-[520px] max-w-full rounded border border-[#D5E1EB] object-contain" src={preview.url} alt={"Original uploaded image: "+preview.file.name}/>}
      </div>}
    </>}
  </section>;
}

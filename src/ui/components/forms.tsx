import type { ReactNode } from 'react'
import { Input } from './primitives'

export function FiltersBar({children}:{children:ReactNode}) {
  return <div role="search" className="flex flex-wrap items-end gap-3">{children}</div>
}

export function DateRange({from,to,onChange}:{from:string;to:string;onChange:(from:string,to:string)=>void}) {
  return <fieldset className="flex flex-wrap gap-3">
    <legend className="sr-only">Date range</legend>
    <label>From<Input type="date" value={from} max={to || undefined} onChange={e=>onChange(e.target.value,to)}/></label>
    <label>To<Input type="date" value={to} min={from || undefined} onChange={e=>onChange(from,e.target.value)}/></label>
  </fieldset>
}

export function Stepper({steps,current}:{steps:string[];current:number}) {
  return <ol className="flex flex-wrap gap-4" aria-label="Progress">
    {steps.map((step,i)=><li key={step} aria-current={current===i?'step':undefined}
      className={current===i?'font-bold text-navy':'text-slate2-ink'}>{i+1}. {step}</li>)}
  </ol>
}

export function FileUpload({label,onSelect}:{label:string;onSelect:(file:File|null)=>void}) {
  return <label>{label}<Input type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>{
    const input=e.currentTarget
    const file=input.files?.[0]
    const valid=!file || ['application/pdf','image/jpeg','image/png'].includes(file.type)
    input.setCustomValidity(valid?'':'Choose a PDF, JPG or PNG file.')
    if(!valid) input.reportValidity()
    onSelect(valid && file?file:null)
  }}/></label>
}

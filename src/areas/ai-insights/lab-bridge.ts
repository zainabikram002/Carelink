import { object } from '../patient/ai/lab'
import type { RecordFact } from '../doctor/clinical'

/** Preview bridge only, not a new shared record contract. Never infer a range:
 * the doctor parser accepts only literal inclusive intervals with same units. */
export function demoLabFacts(rows:readonly unknown[]):RecordFact[]{
  const converted=rows.flatMap(raw=>{
    const row=object(raw),range=object(row?.referenceRange)
    if(!row || typeof row.testName!=='string' || typeof row.result!=='string' && typeof row.result!=='number')return []
    const unit=typeof row.unit==='string'?row.unit:undefined
    const interval=range && range.lowerInclusive===true && range.upperInclusive===true && unit && range.unit===unit &&
      typeof range.lower==='string' && typeof range.upper==='string' && /^[+-]?\d+(?:\.\d+)?$/.test(range.lower) && /^[+-]?\d+(?:\.\d+)?$/.test(range.upper)
    return [{testName:row.testName,value:row.result,...(unit?{unit}:{}),...(interval?{referenceText:range.lower+'–'+range.upper+' '+unit}:{}),...(typeof row.abnormalFlag==='string'?{flag:row.abnormalFlag}:{})}]
  })
  return converted.length?[{section:'laboratory',text:JSON.stringify(converted)}]:[]
}

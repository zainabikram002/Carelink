import { labSection, ordered, organizeReferences, type Plan, type AiTask } from '../../ai-insights/client'
import type { PatientInsight } from './insights'

const consultationSections=['reason','findings','assessment','plan','medication','tests','follow_up']
const medicationSections=['medicine_name','form','strength','dose','route','frequency','timing','duration','food','instructions','start','status','stop']
type Organizer=(task:AiTask,sections:readonly string[])=>Promise<Plan>

export async function organizePatientInsight(insight:PatientInsight,organize:Organizer=organizeReferences):Promise<{insight:PatientInsight;plan:Plan}>{
  if(insight.task==='patient_lab_explanation'){
    const plan=await organize(insight.task,insight.rows.map(row=>labSection(row.test)))
    return {insight:{...insight,rows:ordered(insight.rows,plan)},plan}
  }
  if(insight.task==='patient_consultation_explanation'){
    const plan=await organize(insight.task,consultationSections)
    return {insight:{...insight,sections:ordered(insight.sections,plan)},plan}
  }
  const plan=await organize(insight.task,medicationSections)
  return {insight:{...insight,instructions:ordered(insight.instructions,plan)},plan}
}

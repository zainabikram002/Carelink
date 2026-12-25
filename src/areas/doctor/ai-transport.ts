import { organizeReferences, ordered, type OrganizationSource, type AiTask, type Plan } from '../ai-insights/client'
import { deterministicDoctorSummary, type DoctorSummaryRequest, type DoctorSummaryTransport } from './ai-summary'

/** Adapt the shared demo reference plan to Fatima's existing 1.1 response
 * contract. Full sourceFacts never leave this adapter. */
export function doctorTransport(onSource:(source:OrganizationSource)=>void,organize:(task:AiTask,sections:readonly string[])=>Promise<Plan>=organizeReferences,onOrder?:(sections:readonly string[])=>void):DoctorSummaryTransport{
  return {async generate(request:DoctorSummaryRequest){
    const plan=await organize(request.task,request.sourceFacts.map(f=>f.section))
    onSource(plan.generatedBy)
    onOrder?.(ordered(request.sourceFacts,plan).map(f=>f.section))
    return deterministicDoctorSummary({...request,sourceFacts:ordered(request.sourceFacts,plan)})
  }}
}

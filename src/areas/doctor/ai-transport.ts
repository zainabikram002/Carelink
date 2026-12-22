import { organizeReferences, ordered, type OrganizationSource } from '../ai-insights/client'
import { deterministicDoctorSummary, type DoctorSummaryRequest, type DoctorSummaryTransport } from './ai-summary'

/** Adapt the shared demo reference plan to Fatima's existing 1.1 response
 * contract. Full sourceFacts never leave this adapter. */
export function doctorTransport(onSource:(source:OrganizationSource)=>void,organize=organizeReferences):DoctorSummaryTransport{
  return {async generate(request:DoctorSummaryRequest){
    const plan=await organize(request.task,request.sourceFacts.map(f=>f.section))
    onSource(plan.generatedBy)
    return deterministicDoctorSummary({...request,sourceFacts:ordered(request.sourceFacts,plan)})
  }}
}

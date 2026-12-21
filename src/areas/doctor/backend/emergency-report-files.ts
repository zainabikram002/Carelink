import { emergencySeconds,permittedEmergencyRecords } from "../emergency.ts";
import type { EmergencyOpenView,EmergencyRecord } from "../emergency.ts";
import { createVerifiedAttachmentPort,type ReportFile,type AttachmentPort } from "./report-file-port.ts";
type Scope={sessionId:string;patientRef:string;workplaceId:string;recordId:string};
type Source={list(scope:Scope):Promise<unknown>;read(file:ReportFile,scope:Scope,deadline:number,signal?:AbortSignal):Promise<{blob:Blob;expiresAt:string}>};
// The A/B emergency attachment bridge must reauthorize every list/read, including
// the specific private category; never adapt a private row into a "shared" one.
export function createEmergencyReportFiles(source:Source,view:EmergencyOpenView,clock=()=>Date.now()):AttachmentPort<EmergencyRecord>{
  return createVerifiedAttachmentPort(source,record=>{
    const scope={sessionId:view.sessionId,patientRef:view.patientRef,workplaceId:view.workplaceId,recordId:record.id};
    if(!emergencySeconds(view,scope,clock())||!permittedEmergencyRecords(view).some(r=>r.id===record.id&&r.category===record.category&&r.visibility===record.visibility&&r.title===record.title))throw Error("Access unavailable.");
    return scope;
  },()=>Date.parse(view.expiresAt),clock);
}

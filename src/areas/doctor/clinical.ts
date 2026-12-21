// Local display models. Only use server-authorized, prefiltered data from A and B.
// These checks prevent stale display. They cannot authorize access.
export type CareRoute = {
  id: string; workplaceId: string; patientId: string; label: string;
  visit: string; accessType?: "appointment" | "lookup"; maskedRef: string; expiresAt: string; active: boolean;
};
export type SharedRecord = {
  id: string; patientId: string; sessionId: string; title: string; date: string;
  kind: "consultation" | "diagnosis" | "prescription" | "lab" | "imaging" | "upload";
  source: "hospital_verified" | "clinic_verified" | "lab_submitted" | "patient_uploaded";
  visibility: "shared" | "private" | "private_until_shared";
  status: "active" | "quarantined" | "pending";
  reviewed?: boolean;
  bodyRegion?: string | null; // explicit authorized record metadata only
};
export function remainingSeconds(route: CareRoute, workplaceId: string, now: number) {
  const end = Date.parse(route.expiresAt);
  if (!route.active || !route.id || !route.patientId || !workplaceId ||
      route.workplaceId !== workplaceId || !Number.isFinite(end) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((end-now)/1000));
}
export function findRoutes(routes: readonly CareRoute[], workplaceId: string, now: number, query: string) {
  const term = query.trim().toLowerCase();
  return routes.filter(r => remainingSeconds(r, workplaceId, now) > 0 &&
    [r.label,r.maskedRef].some(value => value.toLowerCase().includes(term)));
}
export function visibleRecords(rows: readonly SharedRecord[], route: CareRoute, workplaceId: string, now: number) {
  if (!remainingSeconds(route,workplaceId,now)) return [];
  return rows.filter(r => r.patientId === route.patientId && r.sessionId === route.id &&
    r.visibility === "shared" && r.status === "active");
}
export const recordGroups = [
  ["Consultations and diagnoses", ["consultation","diagnosis"]],
  ["Doctor prescriptions", ["prescription"]],
  ["Laboratory reports & imaging", ["lab","imaging"]],
  ["Patient uploads", ["upload"]]
] as const;

// Structured, authorized facts supplied by the record service, never inferred by the UI.
export const summarySections = [
  ["history","Medical history"],["conditions","Diagnoses and health conditions"],
  ["currentMedications","Current medications"],["previousMedications","Previous medications"],
  ["allergies","Known allergies"],["consultations","Previous consultations"],
  ["laboratory","Laboratory reports and results"],["notes","Clinical notes"],["uploads","Patient uploads"]
] as const;
export type SummarySection = typeof summarySections[number][0];
export type RecordFact = {section:SummarySection;text:string};
export type RecordDetail = {record:SharedRecord;facts:readonly RecordFact[]};
export type SummarySnapshot = {route:CareRoute;records:readonly SharedRecord[];details:readonly RecordDetail[]};
export function authorizedDetail(detail:RecordDetail,record:SharedRecord,route:CareRoute,workplaceId:string,now:number){
  const r=detail.record;
  return visibleRecords([record,r],route,workplaceId,now).length===2 &&
    r.id===record.id&&r.title===record.title&&r.date===record.date&&r.kind===record.kind&&r.source===record.source&&(r.bodyRegion??null)===(record.bodyRegion??null);
}

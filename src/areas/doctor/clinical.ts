// Local display models. Only use server-authorized, prefiltered data from A and B.
// These checks prevent stale display. They cannot authorize access.
export type CareRoute = {
  id: string; workplaceId: string; patientId: string; label: string;
  visit: string; maskedRef: string; expiresAt: string; active: boolean;
};
export type SharedRecord = {
  id: string; patientId: string; sessionId: string; title: string; date: string;
  kind: "consultation" | "diagnosis" | "prescription" | "lab" | "upload";
  source: "hospital_verified" | "clinic_verified" | "lab_submitted" | "patient_uploaded";
  visibility: "shared" | "private" | "private_until_shared";
  status: "active" | "quarantined" | "pending";
  reviewed?: boolean;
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
  ["Laboratory reports & imaging", ["lab"]],
  ["Patient uploads", ["upload"]]
] as const;

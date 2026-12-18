// FICTIONAL DEMONSTRATION ONLY. Not a clinical rules engine.
// The actual C RPC must read authorized data from B and use A's session and audit checks.
export type DemoWarning = { code: "DEMO_ALLERGY_MATCH"; severity: "severe"; message: string };
export function checkDemoPrescriptionSafety(patientFixture: { allergyTags: string[] }, drugFixture: string): DemoWarning[] {
  const tag = "demo-penicillin-allergy";
  const sample = ["amoxicillin", "ampicillin", "co-amoxiclav"];
  if (patientFixture.allergyTags.includes(tag) && sample.includes(drugFixture.toLowerCase().trim())) {
    return [{ code:"DEMO_ALLERGY_MATCH", severity:"severe", message:"Fictional demo allergy match. Review the sample warning before continuing." }];
  }
  return [];
}
export function requiresDemoOverride(warnings: DemoWarning[], overrideReason: string) {
  return warnings.some(w => w.severity === "severe") && overrideReason.trim().length < 15;
}

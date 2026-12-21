// FICTIONAL DEMONSTRATION ONLY. Not a clinical rules engine.
// Only authorized active sample medications may be supplied by the trusted demo adapter.
export type DemoWarning = { code: "DEMO_ALLERGY_MATCH" | "DEMO_DUPLICATE_THERAPY" | "DEMO_INTERACTION"; severity: "severe"; message: string };
export const demoExtraFormulary = [..."abcdefghij"].map((letter,i)=>({
  key:"sample-"+letter,label:"Fictional sample "+letter.toUpperCase(),demoClass:"fictional-class-"+Math.floor(i/2)
}));
const demoClasses: Record<string,string> = {
  amoxicillin:"demo-penicillin-class",ampicillin:"demo-penicillin-class","co-amoxiclav":"demo-penicillin-class","sample-other":"demo-other-class",
  ...Object.fromEntries(demoExtraFormulary.map(d=>[d.key,d.demoClass]))
};
export const fictionalPairs: readonly (readonly [string,string])[] = [
  ["sample-a","sample-b"],
  ["sample-a","sample-c"],
  ["sample-a","sample-d"],
  ["sample-a","sample-e"],
  ["sample-b","sample-c"],
  ["sample-b","sample-f"],
  ["sample-b","sample-g"],
  ["sample-c","sample-h"],
  ["sample-c","sample-i"],
  ["sample-d","sample-e"],
  ["sample-d","sample-j"],
  ["sample-e","sample-f"],
  ["sample-f","sample-g"],
  ["sample-g","sample-h"],
  ["sample-i","sample-j"],
];
export function checkDemoPrescriptionSafety(patientFixture: { allergyTags: string[]; activeDrugKeys?: readonly string[] }, drugFixture: string): DemoWarning[] {
  const drug=drugFixture.toLowerCase().trim(), cls=demoClasses[drug];
  const warnings: DemoWarning[]=[];
  if (patientFixture.allergyTags.includes("demo-penicillin-allergy") && cls==="demo-penicillin-class") {
    warnings.push({ code:"DEMO_ALLERGY_MATCH", severity:"severe", message:"Fictional demo allergy match. Review the sample warning before continuing." });
  }
  const active=patientFixture.activeDrugKeys??[];
  if(cls&&active.some(key=>demoClasses[key]===cls)){
    warnings.push({code:"DEMO_DUPLICATE_THERAPY",severity:"severe",message:"Fictional sample duplicate medication or class. This is not clinical guidance."});
  }
  if(fictionalPairs.some(([a,b])=>(a===drug&&active.includes(b))||(b===drug&&active.includes(a)))){
    warnings.push({code:"DEMO_INTERACTION",severity:"severe",message:"Invented interaction between fictional sample medications. This is not clinical guidance."});
  }
  return warnings;
}
export function requiresDemoOverride(warnings: DemoWarning[], overrideReason: string) {
  return warnings.some(w => w.severity === "severe") && (overrideReason.trim().length < 15 || overrideReason.trim().length > 1000);
}

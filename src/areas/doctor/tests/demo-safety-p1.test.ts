import {test} from "node:test";
import assert from "node:assert/strict";
import {checkDemoPrescriptionSafety,fictionalPairs,requiresDemoOverride} from "../demo-safety.ts";
const codes=(activeDrugKeys:string[],drug:string)=>checkDemoPrescriptionSafety({allergyTags:[],activeDrugKeys},drug).map(w=>w.code);
test("fictional duplicates match drug and class, not unrelated sample",()=>{
  assert.deepEqual(codes(["sample-a"],"sample-a"),["DEMO_DUPLICATE_THERAPY"]);
  assert(codes(["sample-a"],"sample-b").includes("DEMO_DUPLICATE_THERAPY"));
  assert.deepEqual(codes(["sample-a"],"sample-j"),[]);
});
test("all 15 invented interactions match symmetrically without real medication claims",()=>{
  assert.equal(fictionalPairs.length,15);
  for(const [a,b] of fictionalPairs){
    assert(codes([a],b).includes("DEMO_INTERACTION"));
    assert(codes([b],a).includes("DEMO_INTERACTION"));
  }
  assert(!codes(["amoxicillin"],"sample-a").includes("DEMO_INTERACTION"));
});
test("severe fictional warning requires bounded explicit override",()=>{
  const warnings=checkDemoPrescriptionSafety({allergyTags:[],activeDrugKeys:["sample-a"]},"sample-b");
  assert(requiresDemoOverride(warnings,"short"));assert(requiresDemoOverride(warnings,"x".repeat(1001)));
  assert(!requiresDemoOverride(warnings,"Fictional demo override"));
});

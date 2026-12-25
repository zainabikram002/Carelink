import type { CareRoute, SharedRecord } from "./clinical.ts";
import { remainingSeconds, visibleRecords } from "./clinical.ts";
export const bodyRegions=["Head & neck","Chest","Abdomen","Back & spine","Upper limbs","Lower limbs","General/Systemic","Unclassified"] as const;
export type BodyRegion=typeof bodyRegions[number];
export type BodyView="Front"|"Back";
export type BodyMarker={label:string;region:BodyRegion;x:number;y:number};
// Exact coordinates from the supplied CareLink HTML prototype. Markers are
// navigation controls, not findings, clinical annotations or diagnostic zones.
export const bodyMarkers:Record<BodyView,readonly BodyMarker[]>={
  Front:[
    {label:"Brain",region:"Head & neck",x:48,y:7},{label:"Lungs",region:"Chest",x:42,y:26},
    {label:"Heart",region:"Chest",x:50,y:29},{label:"Liver",region:"Abdomen",x:42,y:37},
    {label:"Stomach",region:"Abdomen",x:55,y:37},{label:"Kidneys",region:"Abdomen",x:58,y:42},
    {label:"Shoulder & arm",region:"Upper limbs",x:65,y:31},{label:"Knee & leg",region:"Lower limbs",x:56,y:73},
  ],
  Back:[
    {label:"Brain",region:"Head & neck",x:50,y:6},{label:"Lungs",region:"Chest",x:54,y:24},
    {label:"Spine",region:"Back & spine",x:50,y:28},{label:"Kidneys",region:"Abdomen",x:55,y:33},
    {label:"Shoulder & arm",region:"Upper limbs",x:66,y:31},{label:"Knee & leg",region:"Lower limbs",x:56,y:73},
  ],
};
// Explicit field values only; no parsing diagnosis names, titles, or notes.
const aliases:Record<Exclude<BodyRegion,"Unclassified">,readonly string[]>={
  "Head & neck":["Head & neck","Head","Neck","Brain","Eye","Ear","Nose","Throat","Left eye","Right eye","Left ear","Right ear"],
  "Chest":["Chest","Heart","Lung","Lungs","Left lung","Right lung","Thorax"],
  "Abdomen":["Abdomen","Liver","Stomach","Kidney","Kidneys","Left kidney","Right kidney","Pancreas"],
  "Back & spine":["Back & spine","Back","Spine","Lumbar","Cervical spine","Thoracic spine","Lumbar spine","Lower back","Upper back"],
  "Upper limbs":["Upper limbs","Shoulder","Arm","Elbow","Wrist","Hand","Left shoulder","Right shoulder","Left arm","Right arm","Left elbow","Right elbow","Left wrist","Right wrist","Left hand","Right hand"],
  "Lower limbs":["Lower limbs","Hip","Knee","Leg","Ankle","Foot","Left hip","Right hip","Left knee","Right knee","Left leg","Right leg","Left ankle","Right ankle","Left foot","Right foot"],
  "General/Systemic":["General/Systemic","General","Systemic"],
};
const normalize=(s:string)=>s.trim().replace(/\s+/g," ").toLowerCase();
export const bodyRegionOptions=Object.entries(aliases).map(([region,values])=>({region:region as Exclude<BodyRegion,"Unclassified">,values}));
export function regionOf(value:unknown):BodyRegion{
  if(typeof value!=="string"||!value.trim())return "Unclassified";
  const v=normalize(value);
  return bodyRegionOptions.find(g=>g.values.some(label=>normalize(label)===v))?.region??"Unclassified";
}
export function recordsForBodyRegion(rows:readonly SharedRecord[],route:CareRoute,workplaceId:string,now:number,region:BodyRegion|"All shared records"){
  if(region!=="All shared records"&&!bodyRegions.includes(region))return [];
  return visibleRecords(rows,route,workplaceId,now).filter(r=>region==="All shared records"||regionOf(r.bodyRegion)===region);
}
export type BodyChart={route:CareRoute;records:readonly SharedRecord[]};
// Reject a stale/mismatched server response; never reuse another patient's map.
export function currentBodyChart(snapshot:BodyChart,expected:CareRoute,workplaceId:string,now:number):SharedRecord[]{
  const r=snapshot.route;
  if(r.id!==expected.id||r.patientId!==expected.patientId||r.workplaceId!==expected.workplaceId||!remainingSeconds(expected,workplaceId,now)||!remainingSeconds(r,workplaceId,now))throw Error("Access unavailable.");
  return visibleRecords(snapshot.records,r,workplaceId,now);
}

export function filterRegionalRecords(rows:readonly SharedRecord[],query:string,kind:SharedRecord["kind"]|"all"){
  const term=query.trim().toLowerCase();
  return rows.filter(r=>(kind==="all"||r.kind===kind||(kind==="lab"&&r.kind==="imaging"))&&(!term||[r.title,r.bodyRegion??"",r.date].some(x=>x.toLowerCase().includes(term)))).slice().sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title));
}

export type LookupStatus="pending"|"approved"|"rejected"|"used"|"expired";
export type LookupRow={id:string;maskedRef:string;reason:string;status:LookupStatus;createdAt:string;expiresAt?:string};
export type LookupPort={
  list():Promise<LookupRow[]>;
  request(patientRef:string,reason:string):Promise<{id:string;status:"pending"}>;
  enter(id:string):Promise<{sessionId:string}>;
};
export function validLookup(patientRef:string,reason:string){
  return patientRef.trim().length>=5&&patientRef.trim().length<=80&&reason.trim().length>=20&&reason.trim().length<=1000;
}
export function canEnterLookup(row:LookupRow,now:number){
  return row.status==="approved"&&!!row.expiresAt&&Number.isFinite(now)&&Date.parse(row.expiresAt)>now;
}
export function normalizeLookupRows(raw:unknown):LookupRow[]{
  if(!Array.isArray(raw)||raw.length>1000)throw Error("Invalid lookup response.");
  const ids=new Set<string>();
  return raw.map(v=>{
    if(!v||typeof v!=="object"||typeof v.id!=="string"||!v.id||ids.has(v.id)||typeof v.maskedRef!=="string"||!v.maskedRef||
      typeof v.reason!=="string"||v.reason.length>1000||!["pending","approved","rejected","used","expired"].includes(v.status)||
      typeof v.createdAt!=="string"||!Number.isFinite(Date.parse(v.createdAt))||
      (v.status==="approved"&&(typeof v.expiresAt!=="string"||!Number.isFinite(Date.parse(v.expiresAt)))))throw Error("Invalid lookup response.");
    ids.add(v.id);
    return {id:v.id,maskedRef:v.maskedRef,reason:v.reason,status:v.status,createdAt:v.createdAt,expiresAt:typeof v.expiresAt==="string"?v.expiresAt:undefined};
  });
}

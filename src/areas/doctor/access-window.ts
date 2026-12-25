// UI/demo policy helpers; A must authorize reads and writes against server time.
export const appointmentWindowMs=24*60*60*1000;
export const chartIdleMs=15*60*1000;
export const chartWarningMs=13*60*1000;
export function appointmentAccessWindow(status:string,startsAt:string,now:number){
  const start=Date.parse(startsAt);
  if(status!=="booked"||!Number.isFinite(start)||!Number.isFinite(now)||now<start-appointmentWindowMs||now>=start+appointmentWindowMs)return null;
  return {opensAt:start-appointmentWindowMs,closesAt:start+appointmentWindowMs};
}
export function nextChartExpiry(hardEnd:number,lastActivity:number){
  if(!Number.isFinite(hardEnd)||!Number.isFinite(lastActivity)||hardEnd<=lastActivity)return null;
  return new Date(Math.min(hardEnd,lastActivity+chartIdleMs)).toISOString();
}

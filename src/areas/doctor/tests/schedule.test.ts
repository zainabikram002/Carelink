import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSchedule } from "../schedule.ts";
import type { DoctorDay, VisitSummary } from "../schedule.ts";
function visit(hour: number, status: VisitSummary["status"] = "booked"): VisitSummary {
  return { id:String(hour), startsAt:new Date(Date.UTC(2026,11,19,hour)).toISOString(),
    patientLabel:"Sample",visitType:"Review",status,checkedIn:true,canRecordOutcome:false };
}
function day(visits: VisitSummary[]): DoctorDay {
  return {contextId:"test",workplace:"Sample",greeting:"Hello",now:"2026-12-19T10:00:00Z",availableSlotsToday:0,visits};
}
test("today and upcoming split at midnight in Karachi",()=>{
  const data=day([visit(20),visit(18),visit(19),visit(7)]);
  const result=splitSchedule(data);
  assert.deepEqual(result.today.map(v=>v.id),["7","18"]);
  assert.deepEqual(result.upcoming.map(v=>v.id),["19","20"]);
  assert.equal(data.visits[0].id,"20");
});
test("cancelled visits are hidden and finished visits do not count as waiting",()=>{
  const result=splitSchedule(day([visit(9,"completed"),visit(10,"no_show"),visit(11,"cancelled"),visit(12),visit(23,"cancelled")]));
  assert.equal(result.today.length,3);
  assert.equal(result.booked,1);
  assert.equal(result.checkedIn,1);
  assert.equal(result.upcoming.length,0);
});
test("empty schedule has no invented appointments",()=>{
  assert.deepEqual(splitSchedule(day([])),{today:[],upcoming:[],booked:0,checkedIn:0});
});

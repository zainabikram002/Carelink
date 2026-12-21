import { test } from "node:test";
import assert from "node:assert/strict";
import { onboardingStatus, emergencyFormErrors, reportReviewDraft, scheduleForDay } from "../workflows.ts";

test("licence and workplace approval are independent", () => {
  for (const state of ["pending", "rejected", "suspended", "ended"]) {
    assert.equal(onboardingStatus("approved", state, true, true).eligible, false);
    assert.equal(onboardingStatus(state, "approved", true, true).eligible, false);
  }
  assert.equal(onboardingStatus("approved", "approved", true, true).eligible, true);
});
test("inactive organization or account prevents clinical eligibility", () => {
  assert.equal(onboardingStatus("approved", "approved", false, true).eligible,false);
  assert.equal(onboardingStatus("approved", "approved", true, false).eligible,false);
});
test("emergency declaration needs category, detailed reason and acknowledgement", () => {
  assert.equal(emergencyFormErrors("", "short", false).length, 3);
  assert.equal(emergencyFormErrors("other", "x".repeat(19)+" ", true).length, 1);
  assert.deepEqual(emergencyFormErrors("other", "x".repeat(20), true), []);
});
test("report review is a separate draft with no source changes", () => {
  assert.deepEqual(reportReviewDraft("demo", "  sample  "), {recordId:"demo", remarks:"sample"});
  assert.throws(() => reportReviewDraft("demo", " "), /VALIDATION_FAILED/);
});
test("schedule uses Karachi midnight, sorts and excludes cancellations", () => {
  const visits = ["20:00","18:59","19:00","19:30"].map((t,i) =>
    ({startsAt:"2026-12-18T"+t+":00Z",status:i===3?"cancelled":"booked"}));
  const result = scheduleForDay(visits, new Date("2026-12-19T01:00:00Z"));
  assert.deepEqual(result.map(r=>r.visit), [visits[2],visits[0]]);
});

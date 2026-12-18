// Pure UI helpers. All permissions and data filtering belong on the server.
export function onboardingStatus(licence: string, workplace: string, active: boolean, siteActive: boolean) {
  return {
    licence, workplace,
    eligible: active && siteActive && licence === "approved" && workplace === "approved"
  };
}

export function emergencyFormErrors(category: string, reason: string, acknowledged: boolean) {
  const errors: string[] = [];
  if (!["unconscious", "critical_trauma", "cannot_communicate", "other"].includes(category))
    errors.push("Choose a reason category.");
  if (reason.trim().length < 20) errors.push("Enter a reason of at least 20 characters.");
  if (!acknowledged) errors.push("Acknowledge logging, patient notification and review.");
  return errors;
}

export function reportReviewDraft(recordId: string, remarks: string) {
  if (!recordId.trim() || !remarks.trim()) throw new Error("VALIDATION_FAILED");
  return { recordId, remarks: remarks.trim() };
}

const day = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit"
});
const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit", hour12: true
});

// Input must already be scoped to the doctor's current workplace by the adapter.
export function scheduleForDay<T extends { startsAt: string; status: string }>(
  visits: readonly T[], selected: Date
) {
  return visits.filter(v => v.status !== "cancelled" && Number.isFinite(Date.parse(v.startsAt))
    && day.format(new Date(v.startsAt)) === day.format(selected))
    .sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .map(visit => ({ visit, localTime: time.format(new Date(visit.startsAt)) }));
}

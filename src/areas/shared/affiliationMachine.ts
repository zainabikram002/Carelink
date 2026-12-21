import { ApiError, type AffiliationDecision, type RequestStatus } from '../../data/d-types';

/** PRD F6 state machine. Rejected, withdrawn and ended are terminal. Any other move is INVALID_TRANSITION. */
const MOVES: Record<RequestStatus, RequestStatus[]> = {
  pending: ['approved', 'rejected', 'info_requested', 'withdrawn'],
  info_requested: ['pending', 'withdrawn'],
  approved: ['suspended', 'ended'],
  suspended: ['approved', 'ended'],
  rejected: [], withdrawn: [], ended: [],
};
const DECISION_TARGET: Record<AffiliationDecision, RequestStatus> = {
  approve: 'approved', reject: 'rejected', request_info: 'info_requested', suspend: 'suspended', end: 'ended', reinstate: 'approved',
};
/** Each decision only applies from specific statuses (reinstate is only for suspended, never for pending). */
const DECISION_FROM: Record<AffiliationDecision, RequestStatus[]> = {
  approve: ['pending'], reject: ['pending'], request_info: ['pending'], suspend: ['approved'], end: ['approved', 'suspended'], reinstate: ['suspended'],
};
export const ACTIVE_STATUSES: RequestStatus[] = ['pending', 'info_requested', 'approved', 'suspended'];
export const isActiveRequest = (s: RequestStatus) => ACTIVE_STATUSES.includes(s);
export const isTerminal = (s: RequestStatus) => MOVES[s].length === 0;
export const canTransition = (from: RequestStatus, to: RequestStatus) => MOVES[from].includes(to);

export function nextStatus(from: RequestStatus, decision: AffiliationDecision): RequestStatus {
  const to = DECISION_TARGET[decision];
  if (!DECISION_FROM[decision].includes(from) || !canTransition(from, to)) throw new ApiError('INVALID_TRANSITION', `Cannot ${decision} a request that is ${from}.`);
  return to;
}
/** Decisions a hospital admin can take from a status. Drives which buttons the UI shows. */
export function allowedDecisions(from: RequestStatus): AffiliationDecision[] {
  return (Object.keys(DECISION_TARGET) as AffiliationDecision[]).filter((d) => DECISION_FROM[d].includes(from) && canTransition(from, DECISION_TARGET[d]));
}
export const NOTE_REQUIRED: AffiliationDecision[] = ['reject', 'request_info', 'suspend', 'end'];

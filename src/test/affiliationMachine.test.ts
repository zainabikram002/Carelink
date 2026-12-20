import { describe, it, expect } from 'vitest'
import { ApiError, type AffiliationDecision, type RequestStatus } from '../data/d-types';
import { allowedDecisions, canTransition, isTerminal, nextStatus } from '../areas/shared/affiliationMachine';

const ALL: RequestStatus[] = ['pending', 'info_requested', 'approved', 'rejected', 'suspended', 'withdrawn', 'ended'];
describe('affiliation state machine (PRD F6)', () => {
  it('allows exactly the moves listed in the PRD', () => {
    const legal: [RequestStatus, RequestStatus][] = [['pending', 'approved'], ['pending', 'rejected'], ['pending', 'info_requested'], ['pending', 'withdrawn'], ['info_requested', 'pending'], ['info_requested', 'withdrawn'], ['approved', 'suspended'], ['approved', 'ended'], ['suspended', 'approved'], ['suspended', 'ended']];
    for (const from of ALL) for (const to of ALL) expect(canTransition(from, to), `${from}->${to}`).toBe(legal.some(([f, t]) => f === from && t === to));
  });
  it('rejected, withdrawn and ended are terminal', () => {
    for (const s of ['rejected', 'withdrawn', 'ended'] as RequestStatus[]) { expect(isTerminal(s)).toBe(true); expect(allowedDecisions(s)).toEqual([]); }
  });
  it('maps decisions to the right status', () => {
    expect(nextStatus('pending', 'approve')).toBe('approved');
    expect(nextStatus('pending', 'request_info')).toBe('info_requested');
    expect(nextStatus('approved', 'suspend')).toBe('suspended');
    expect(nextStatus('suspended', 'reinstate')).toBe('approved');
    expect(nextStatus('suspended', 'end')).toBe('ended');
  });
  it('raises INVALID_TRANSITION for anything else', () => {
    const bad: [RequestStatus, AffiliationDecision][] = [['rejected', 'approve'], ['ended', 'reinstate'], ['approved', 'approve'], ['info_requested', 'approve'], ['pending', 'suspend'], ['approved', 'reinstate'], ['pending', 'reinstate'], ['approved', 'reject']];
    for (const [s, d] of bad) { try { nextStatus(s, d); throw new Error('should have thrown'); } catch (e) { expect((e as ApiError).code, `${s}/${d}`).toBe('INVALID_TRANSITION'); } }
  });
  it('only offers buttons that would succeed', () => {
    expect(allowedDecisions('pending').sort()).toEqual(['approve', 'reject', 'request_info']);
    expect(allowedDecisions('approved').sort()).toEqual(['end', 'suspend']);
    expect(allowedDecisions('suspended').sort()).toEqual(['end', 'reinstate']);
  });
});

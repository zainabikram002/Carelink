import { describe, it, expect } from 'vitest'
import { badgeTone, contrast, tokens } from '../ui/tokens';
import { maskCarelinkId, maskName } from '../ui/mask';

describe('design tokens', () => {
  it('every badge colour pair meets WCAG AA (4.5:1)', () => {
    for (const [name, t] of Object.entries(badgeTone)) expect(contrast(t.bg, t.fg), name).toBeGreaterThanOrEqual(4.5);
  });
  it('body text and muted text pass AA on paper and white', () => {
    expect(contrast(tokens.color.ink, tokens.color.paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.color.muted, tokens.color.white)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.color.muted, tokens.color.paper)).toBeGreaterThanOrEqual(4.5);
  });
  it('documents why teal and amber base colours are fill-only', () => {
    expect(contrast(tokens.color.teal, tokens.color.white)).toBeLessThan(4.5);
    expect(contrast(tokens.color.tealDark, tokens.color.white)).toBeGreaterThanOrEqual(4.5);
  });
});
describe('masking', () => {
  it('masks CareLink ids to the last four characters', () => {
    expect(maskCarelinkId('CL-ABCD-7K2Q')).toBe('CL-••••-7K2Q');
    expect(maskCarelinkId('CL-DEMO-0042')).toBe('CL-••••-0042');
    expect(maskCarelinkId('nonsense')).toBe('CL-••••-••••');
  });
  it('masks names to initials', () => {
    expect(maskName('Amina Yusuf')).toBe('A•••• Y••••');
    expect(maskName('Amina Yusuf')).not.toContain('mina');
  });
});

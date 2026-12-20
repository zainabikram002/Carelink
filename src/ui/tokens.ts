// PRD 5.2 baseline. Ayesha owns the shared design system.
export const tokens = {
  colors: {
    navy: '#0F2744',
    ink: '#142C40',
    muted: '#64748B',
    ice: '#DBEAFE',
    line: '#D5E1EB',
    paper: '#F8FAFC',
    white: '#FFFFFF',
    teal: '#168D88',
    focus: '#719AC3',
    warning: '#D97706',
    danger: '#B91C1C',
  },
  body: 'DM Sans Variable',
  heading: 'Manrope Variable',
  color: {
    navy: '#0F2744', ink: '#142C40', muted: '#64748B', ice: '#DBEAFE', line: '#D5E1EB',
    paper: '#F8FAFC', white: '#FFFFFF', teal: '#168D88', tealDark: '#0B5A57', focus: '#719AC3',
    warning: '#D97706', warningInk: '#92400E', danger: '#B91C1C',
  },
  radius: { control: '7px', card: '12px' },
  font: { body: 'DM Sans', heading: 'Manrope', bodySize: '15px', bodyLeading: 1.55 },
} as const;

/** Badge colour pairs (PRD 5.4). Every pair is checked for WCAG AA in tokens.test.ts. */
export const badgeTone = {
  pending:   { bg: '#FEF3C7', fg: '#92400E' },
  info:      { bg: '#DBEAFE', fg: '#1E3A8A' },
  success:   { bg: '#D5F0EE', fg: '#0B5A57' },
  danger:    { bg: '#FDE8E8', fg: '#9B1C1C' },
  neutral:   { bg: '#E8EDF2', fg: '#475569' },
  navy:      { bg: '#0F2744', fg: '#FFFFFF' },
} as const;
export type BadgeTone = keyof typeof badgeTone;

/** WCAG relative-luminance contrast ratio. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const [hi = 0, lo = 0] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

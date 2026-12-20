/** Masking helpers for admin screens (PRD 3.3 rule 4: admins see masked IDs, never raw identity). */
export function maskCarelinkId(id: string): string {
  const m = /^CL-([A-Z0-9]{4})-([A-Z0-9]{4})$/i.exec(id.trim());
  if (m) return `CL-••••-${m[2]!.toUpperCase()}`;
  return 'CL-••••-••••';
}
export function maskName(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).map((w) => w[0] + '•'.repeat(Math.max(2, w.length - 1))).join(' ');
}

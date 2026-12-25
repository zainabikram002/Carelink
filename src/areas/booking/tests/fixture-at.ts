export function fixtureAt<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) throw new Error("Missing test fixture at index " + index);
  return value;
}

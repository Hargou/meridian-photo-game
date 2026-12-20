/** Used only when a room has no photos yet. */
export const EMPTY_BIN_MIN_YEAR = 1888;

export function yearBounds(
  years: readonly number[],
  nowYear = new Date().getFullYear(),
): { minYear: number; maxYear: number } {
  const valid = years.filter((year) => Number.isInteger(year));
  if (valid.length === 0) return { minYear: EMPTY_BIN_MIN_YEAR, maxYear: nowYear };
  return {
    minYear: Math.min(...valid),
    maxYear: Math.max(nowYear, ...valid),
  };
}

export function clampYear(year: number, minYear: number, maxYear: number): number {
  const low = Math.min(minYear, maxYear);
  const high = Math.max(minYear, maxYear);
  if (!Number.isFinite(year)) return low;
  return Math.min(high, Math.max(low, year));
}

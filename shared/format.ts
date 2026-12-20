const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthName(month: number, short = false): string {
  const list = short ? MONTHS_SHORT : MONTHS;
  return list[month - 1] ?? '';
}

export function formatPoints(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function formatDistance(km: number): string {
  if (!Number.isFinite(km)) return '—';
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}

export function formatClock(hour: number, minute: number): string {
  const h = hour % 12 || 12;
  const suffix = hour < 12 ? 'am' : 'pm';
  return `${h}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function formatWhen(year: number, month: number, day: number, hour: number, minute: number): string {
  return `${monthName(month)} ${day}, ${year} · ${formatClock(hour, minute)}`;
}

export function formatTimeGap(yearDiff: number, dayDiff: number, minuteDiff: number): string {
  if (yearDiff === 0 && dayDiff < 1 && minuteDiff <= 30) return 'Essentially exact';
  const parts: string[] = [];
  if (yearDiff > 0) parts.push(`${yearDiff} ${yearDiff === 1 ? 'year' : 'years'}`);
  const days = Math.round(dayDiff);
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  const hours = minuteDiff / 60;
  if (hours >= 0.5 && days === 0) {
    const rounded = Math.max(1, Math.round(hours));
    parts.push(`${rounded} ${rounded === 1 ? 'hour' : 'hours'}`);
  }
  if (!parts.length) return 'Essentially exact';
  return `${parts.join(', ')} off`;
}

export const PERIODS = [
  { id: 'night', label: 'Night', hint: '12–5', hour: 2 },
  { id: 'morning', label: 'Morning', hint: '5–11', hour: 8 },
  { id: 'afternoon', label: 'Afternoon', hint: '11–5', hour: 14 },
  { id: 'evening', label: 'Evening', hint: '5–9', hour: 19 },
  { id: 'late', label: 'Late', hint: '9–12', hour: 22 },
] as const;

export function periodForHour(hour: number): (typeof PERIODS)[number]['id'] {
  if (hour < 5) return 'night';
  if (hour < 11) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'late';
}

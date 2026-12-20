export interface ScanRecord {
  id: string;
  hasDate: boolean;
  hasGps: boolean;
}

/** How many photos this draw should take: the round count, or 8 when the room plays every photo. */
export function slotCount(rounds: 5 | 8 | 10 | 'all', alreadyUploaded: number, perPlayerCap = 15): number {
  const target = rounds === 'all' ? 8 : rounds;
  const room = Math.max(0, perPlayerCap - alreadyUploaded);
  return Math.max(0, Math.min(target, room));
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = copy[i];
    copy[i] = copy[j];
    copy[j] = swap;
  }
  return copy;
}

/** Prefer photos that already have a date and a place. Fill the rest from whatever is left. */
export function drawSmart<T extends ScanRecord>(items: T[], count: number, random: () => number = Math.random): T[] {
  if (count <= 0 || items.length === 0) return [];
  const preferred = items.filter((item) => item.hasDate && item.hasGps);
  const rest = items.filter((item) => !(item.hasDate && item.hasGps));
  const picked = shuffle(preferred, random).slice(0, count);
  if (picked.length < count) picked.push(...shuffle(rest, random).slice(0, count - picked.length));
  return picked;
}

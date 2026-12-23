export const INVITE_ORIGIN = 'https://meridian-production-c7d2064e.up.railway.app';

export function inviteUrl(code: string): string {
  return `${INVITE_ORIGIN}/?room=${encodeURIComponent(code)}`;
}

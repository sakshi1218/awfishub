// Reading one-time tokens from the address bar (confirm and link pages).
//
// React Strict Mode runs mount effects twice in development. The first run strips the token from the
// URL, so a second read would find nothing and wrongly report "no link". runOnce() makes the read
// happen exactly once per component instance; the token then lives only in memory.

export type ConfirmLink = { tokenHash: string; type: 'invite' | 'recovery' };

export const MAX_TOKEN_HASH_LENGTH = 512;
export const MAX_LINK_TOKEN_LENGTH = 200;

/** Parses `?token_hash=…&type=invite|recovery` (the Supabase email link). Null when unusable. */
export function parseConfirmSearch(search: string): ConfirmLink | null {
  const params = new URLSearchParams(search);
  const tokenHash = params.get('token_hash');
  const type = params.get('type');
  if (!tokenHash || tokenHash.length > MAX_TOKEN_HASH_LENGTH) return null;
  if (type !== 'invite' && type !== 'recovery') return null;
  return { tokenHash, type };
}

/** Parses `#token=…` (the account-link URL). Null when missing or too long. */
export function parseLinkHash(hash: string): string | null {
  const token = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).get('token');
  return token && token.length <= MAX_LINK_TOKEN_LENGTH ? token : null;
}

/** Runs `fn` only the first time it is called with this flag; later calls are no-ops returning false. */
export function runOnce(flag: { current: boolean }, fn: () => void): boolean {
  if (flag.current) return false;
  flag.current = true;
  fn();
  return true;
}

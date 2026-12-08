import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LINK_TOKEN_LENGTH, MAX_TOKEN_HASH_LENGTH, parseConfirmSearch, parseLinkHash, runOnce } from './auth-url-tokens';

const HASH = 'pkce_abcDEF123-_xyz';

test('confirm: invite and recovery links are both accepted', () => {
  assert.deepEqual(parseConfirmSearch(`?token_hash=${HASH}&type=invite`), { tokenHash: HASH, type: 'invite' });
  assert.deepEqual(parseConfirmSearch(`?token_hash=${HASH}&type=recovery`), { tokenHash: HASH, type: 'recovery' });
  assert.deepEqual(parseConfirmSearch(`type=recovery&token_hash=${HASH}`), { tokenHash: HASH, type: 'recovery' });
});

test('confirm: invalid or missing type is rejected', () => {
  for (const type of ['signup', 'magiclink', 'email_change', 'RECOVERY', '']) {
    assert.equal(parseConfirmSearch(`?token_hash=${HASH}&type=${type}`), null, type);
  }
  assert.equal(parseConfirmSearch(`?token_hash=${HASH}`), null);
});

test('confirm: missing, empty and over-long token hashes are rejected', () => {
  assert.equal(parseConfirmSearch('?type=recovery'), null);
  assert.equal(parseConfirmSearch('?token_hash=&type=recovery'), null);
  assert.equal(parseConfirmSearch(''), null);
  assert.ok(parseConfirmSearch(`?token_hash=${'a'.repeat(MAX_TOKEN_HASH_LENGTH)}&type=invite`));
  assert.equal(parseConfirmSearch(`?token_hash=${'a'.repeat(MAX_TOKEN_HASH_LENGTH + 1)}&type=invite`), null);
});

test('link: token read from the fragment, with or without #', () => {
  assert.equal(parseLinkHash('#token=awl_abc'), 'awl_abc');
  assert.equal(parseLinkHash('token=awl_abc'), 'awl_abc');
  assert.equal(parseLinkHash(''), null);
  assert.equal(parseLinkHash('#other=1'), null);
  assert.equal(parseLinkHash('#token='), null);
  assert.ok(parseLinkHash(`#token=${'a'.repeat(MAX_LINK_TOKEN_LENGTH)}`));
  assert.equal(parseLinkHash(`#token=${'a'.repeat(MAX_LINK_TOKEN_LENGTH + 1)}`), null);
});

test('runOnce: runs the first time only', () => {
  const flag = { current: false };
  let calls = 0;
  assert.equal(runOnce(flag, () => calls++), true);
  assert.equal(runOnce(flag, () => calls++), false);
  assert.equal(calls, 1);
});

type FakeWindow = { location: { pathname: string; search: string; hash: string }; stripped: number };

/** Mirrors the page effects against a fake window; `effect` is invoked twice like React Strict Mode. */
function simulateStrictMode(initialUrl: { search: string; hash: string }, read: (w: FakeWindow) => void): FakeWindow {
  const fakeWindow: FakeWindow = { location: { pathname: '/x', ...initialUrl }, stripped: 0 };
  const flag = { current: false };
  const effect = () =>
    runOnce(flag, () => {
      read(fakeWindow);
      // replaceState equivalent
      fakeWindow.location.search = '';
      fakeWindow.location.hash = '';
      fakeWindow.stripped++;
    });
  effect();
  effect(); // Strict Mode re-run after the URL was stripped
  return fakeWindow;
}

test('regression: confirm page keeps a recovery link across Strict Mode double effects', () => {
  let link: ReturnType<typeof parseConfirmSearch> = null;
  let ready: boolean | null = null;
  const reads: unknown[] = [];
  const w = simulateStrictMode({ search: `?token_hash=${HASH}&type=recovery`, hash: '' }, (win) => {
    link = parseConfirmSearch(win.location.search);
    ready = link !== null;
    reads.push(link);
  });
  assert.deepEqual(link, { tokenHash: HASH, type: 'recovery' });
  assert.equal(ready, true);
  assert.equal(reads.length, 1);
  assert.equal(w.location.search, '', 'token removed from the URL');
});

test('regression: link page keeps the token and checks the session once across Strict Mode', () => {
  let token: string | null = null;
  let sessionChecks = 0;
  const w = simulateStrictMode({ search: '', hash: '#token=awl_example' }, (win) => {
    token = parseLinkHash(win.location.hash);
    if (token) sessionChecks++;
  });
  assert.equal(token, 'awl_example');
  assert.equal(sessionChecks, 1);
  assert.equal(w.location.hash, '', 'token removed from the URL');
});

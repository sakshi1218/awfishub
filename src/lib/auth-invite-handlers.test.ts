// Run: node --import tsx --test src/lib/auth-invite-handlers.test.ts
// Fully offline. Fake clients cover every branch; "real library" tests use @supabase/ssr's
// createServerClient with a stubbed fetch, so no request ever leaves the process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerClient } from '@supabase/ssr';
import { handleConfirmOtp, handleSetPassword, INVITE_ERRORS, type InviteAuthClient } from './auth-invite-handlers';
import { AUTH_ERRORS } from './auth-core';
import { getSupabaseCookieOptions, isSupabaseAuthCookieName } from './supabase/config';

const ORIGIN = 'http://localhost:3000';
const AUTH_ID = '6f1c2b8e-4d3a-4f5e-9a7b-1c2d3e4f5a6b';
const TOKEN_HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c';
const GOOD_PASSWORD = 'correct horse battery staple';

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const read = async (response: Response) => ({ status: response.status, body: await response.json(), cache: response.headers.get('cache-control') });

type Err = { name?: string; status?: number; code?: string } | null;
function fake(opts: { verify?: { session: unknown; error: Err } | Error; user?: { id: string } | null; userError?: Err; update?: Err | Error } = {}) {
  const calls: string[] = [];
  const client: InviteAuthClient = {
    auth: {
      verifyOtp: async (params) => {
        calls.push(`verifyOtp:${params.type}:${params.token_hash}`);
        if (opts.verify instanceof Error) throw opts.verify;
        const v = opts.verify ?? { session: { access_token: 'x' }, error: null };
        return { data: { session: v.session }, error: v.error };
      },
      getUser: async () => {
        calls.push('getUser');
        return { data: { user: opts.user === undefined ? { id: AUTH_ID } : opts.user }, error: opts.userError ?? null };
      },
      updateUser: async (attributes) => {
        calls.push(`updateUser:${attributes.password.length}`);
        if (opts.update instanceof Error) throw opts.update;
        return { data: {}, error: opts.update ?? null };
      },
    },
  };
  return { client, calls, createClient: () => client };
}

// ---------- confirm ----------

test('confirm: invite and recovery links verify and return a fixed next path', async () => {
  for (const type of ['invite', 'recovery']) {
    const f = fake();
    const r = await read(await handleConfirmOtp(post('/api/auth/confirm', { token_hash: TOKEN_HASH, type, next: 'https://evil.example' }), f));
    assert.deepEqual(r, { status: 200, body: { verified: true, next: '/auth/set-password' }, cache: 'no-store' });
    assert.deepEqual(f.calls, [`verifyOtp:${type}:${TOKEN_HASH}`]);
  }
});

test('confirm: other link types, malformed hashes and bad requests never reach Supabase', async () => {
  const f = fake();
  for (const body of [
    { token_hash: TOKEN_HASH, type: 'signup' },
    { token_hash: TOKEN_HASH, type: 'magiclink' },
    { token_hash: TOKEN_HASH, type: 'email_change' },
    { token_hash: TOKEN_HASH },
    { token_hash: 'short', type: 'invite' },
    { token_hash: 'has spaces and <tags>', type: 'invite' },
    { token_hash: 'x'.repeat(513), type: 'invite' },
    { token_hash: 42, type: 'invite' },
  ]) {
    assert.deepEqual((await read(await handleConfirmOtp(post('/api/auth/confirm', body), f))).body, { error: INVITE_ERRORS.invalidLink }, JSON.stringify(body));
  }
  assert.equal((await handleConfirmOtp(post('/api/auth/confirm', { token_hash: TOKEN_HASH, type: 'invite' }, { origin: 'https://evil.example' }), f)).status, 403);
  assert.equal((await handleConfirmOtp(post('/api/auth/confirm', { token_hash: TOKEN_HASH, type: 'invite' }, { 'sec-fetch-site': 'cross-site' }), f)).status, 403);
  assert.equal((await handleConfirmOtp(post('/api/auth/confirm', 'token_hash=x', { 'content-type': 'application/x-www-form-urlencoded' }), f)).status, 415);
  assert.equal((await handleConfirmOtp(post('/api/auth/confirm', '{bad'), f)).status, 400);
  assert.equal((await handleConfirmOtp(post('/api/auth/confirm', { pad: 'x'.repeat(3000) }), f)).status, 413);
  assert.deepEqual(f.calls, []);
});

test('confirm: Supabase failures map to one generic answer, 429 or 503', async () => {
  const cases: Array<[Parameters<typeof fake>[0], number, string]> = [
    [{ verify: { session: null, error: { status: 403, code: 'otp_expired' } } }, 400, INVITE_ERRORS.invalidLink],
    [{ verify: { session: null, error: { status: 404 } } }, 400, INVITE_ERRORS.invalidLink],
    [{ verify: { session: null, error: null } }, 400, INVITE_ERRORS.invalidLink],
    [{ verify: { session: null, error: { status: 429, code: 'over_request_rate_limit' } } }, 429, INVITE_ERRORS.rateLimited],
    [{ verify: { session: null, error: { name: 'AuthRetryableFetchError' } } }, 503, AUTH_ERRORS.unavailable],
    [{ verify: { session: null, error: { status: 500 } } }, 503, AUTH_ERRORS.unavailable],
    [{ verify: new Error('network') }, 503, AUTH_ERRORS.unavailable],
  ];
  for (const [opts, status, error] of cases) {
    const r = await read(await handleConfirmOtp(post('/api/auth/confirm', { token_hash: TOKEN_HASH, type: 'invite' }), fake(opts)));
    assert.deepEqual([r.status, r.body], [status, { error }], JSON.stringify(opts));
  }
  const notConfigured = await handleConfirmOtp(post('/api/auth/confirm', { token_hash: TOKEN_HASH, type: 'invite' }), { createClient: () => null });
  assert.equal(notConfigured.status, 503);
});

// ---------- set password ----------

test('set password: verified session required; password sent to Supabase, never echoed', async () => {
  const f = fake();
  const r = await read(await handleSetPassword(post('/api/auth/password', { password: GOOD_PASSWORD }), f));
  assert.deepEqual(r, { status: 200, body: { passwordSet: true }, cache: 'no-store' });
  assert.deepEqual(f.calls, ['getUser', `updateUser:${GOOD_PASSWORD.length}`]);
  assert.ok(!JSON.stringify(r).includes(GOOD_PASSWORD));

  for (const [opts, status] of [
    [{ user: null }, 401],
    [{ userError: { status: 401, name: 'AuthSessionMissingError' } }, 401],
    [{ userError: { name: 'AuthRetryableFetchError' } }, 503],
  ] as const) {
    const g = fake(opts);
    assert.equal((await handleSetPassword(post('/api/auth/password', { password: GOOD_PASSWORD }), g)).status, status);
    assert.ok(!g.calls.some((c) => c.startsWith('updateUser')), 'no update without a verified session');
  }
});

test('set password: length and type rules are enforced before Supabase is called', async () => {
  const f = fake();
  for (const password of [undefined, 123, '', 'short', ' '.repeat(12), 'é'.repeat(37), 'x'.repeat(73)]) {
    const r = await read(await handleSetPassword(post('/api/auth/password', { password }), f));
    assert.deepEqual([r.status, r.body], [400, { error: INVITE_ERRORS.invalidPassword }], String(password));
  }
  assert.equal((await handleSetPassword(post('/api/auth/password', { password: GOOD_PASSWORD }, { origin: 'https://evil.example' }), f)).status, 403);
  assert.equal((await handleSetPassword(post('/api/auth/password', 'password=x', { 'content-type': 'text/plain' }), f)).status, 415);
  assert.deepEqual(f.calls, []);
  // 72 bytes exactly is accepted.
  assert.equal((await handleSetPassword(post('/api/auth/password', { password: 'y'.repeat(72) }), f)).status, 200);
});

test('set password: Supabase update errors map to fixed messages', async () => {
  const cases: Array<[Err | Error, number, string]> = [
    [{ status: 422, code: 'weak_password' }, 400, INVITE_ERRORS.weakPassword],
    [{ status: 422, code: 'same_password' }, 400, INVITE_ERRORS.samePassword],
    [{ status: 401, code: 'reauthentication_needed' }, 401, INVITE_ERRORS.reauthenticate],
    [{ status: 403, code: 'session_not_found' }, 401, INVITE_ERRORS.reauthenticate],
    [{ status: 429, code: 'over_request_rate_limit' }, 429, INVITE_ERRORS.rateLimited],
    [{ status: 502 }, 503, AUTH_ERRORS.unavailable],
    [{ status: 400, code: 'validation_failed' }, 400, INVITE_ERRORS.failed],
    [new Error('network'), 503, AUTH_ERRORS.unavailable],
  ];
  for (const [update, status, error] of cases) {
    const r = await read(await handleSetPassword(post('/api/auth/password', { password: GOOD_PASSWORD }), fake({ update })));
    assert.deepEqual([r.status, r.body], [status, { error }], JSON.stringify(update));
  }
});

// ---------- real @supabase/ssr client with stubbed fetch ----------

type Written = { name: string; value: string; options: Record<string, unknown> };
const memoryJar = () => {
  const store = new Map<string, string>();
  const writes: Written[] = [];
  return {
    writes,
    getAll: () => Array.from(store.entries()).map(([name, value]) => ({ name, value })),
    setAll: (cookies: Written[]) => {
      for (const c of cookies) {
        writes.push(c);
        if (c.options?.maxAge === 0 || c.value === '') store.delete(c.name);
        else store.set(c.name, c.value);
      }
    },
  };
};
const fakeJwt = () => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: AUTH_ID, exp, role: 'authenticated', aud: 'authenticated' })}.sig`;
};
const authUser = { id: AUTH_ID, aud: 'authenticated', role: 'authenticated', email: 'invited@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('real client: invite link verification then password update, with httpOnly session cookies (offline)', async () => {
  const jar = memoryJar();
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const client = createServerClient('https://testref.supabase.co', 'sb_publishable_test', {
    cookieOptions: getSupabaseCookieOptions(),
    cookies: { getAll: jar.getAll, setAll: jar.setAll },
    global: {
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input instanceof Request ? input.url : input)).pathname;
        const method = init?.method ?? 'GET';
        calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (method === 'POST' && path === '/auth/v1/verify') {
          return jsonResponse(200, { access_token: fakeJwt(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: authUser });
        }
        if (path === '/auth/v1/user') return jsonResponse(200, authUser);
        return jsonResponse(404, { msg: 'unexpected' });
      }) as typeof fetch,
    },
  });

  const confirmed = await read(await handleConfirmOtp(post('/api/auth/confirm', { token_hash: TOKEN_HASH, type: 'invite' }), { createClient: () => client }));
  assert.deepEqual(confirmed.body, { verified: true, next: '/auth/set-password' });
  assert.deepEqual([calls[0].method, calls[0].path, calls[0].body?.type, calls[0].body?.token_hash], ['POST', '/auth/v1/verify', 'invite', TOKEN_HASH]);
  const sessionCookies = jar.writes.filter((w) => isSupabaseAuthCookieName(w.name) && w.value);
  assert.ok(sessionCookies.length >= 1, 'session cookie written');
  for (const c of sessionCookies) assert.equal(c.options.httpOnly, true);

  const updated = await read(await handleSetPassword(post('/api/auth/password', { password: GOOD_PASSWORD }), { createClient: () => client }));
  assert.deepEqual(updated.body, { passwordSet: true });
  assert.ok(calls.some((c) => c.method === 'GET' && c.path === '/auth/v1/user'), 'session verified with the Auth server');
  const put = calls.find((c) => c.method === 'PUT' && c.path === '/auth/v1/user');
  assert.equal(put?.body?.password, GOOD_PASSWORD);
});

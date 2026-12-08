// Run: node --import tsx --test src/lib/auth-handlers.test.ts
// Fully offline. "Real library" tests use @supabase/ssr's createServerClient with a stubbed fetch,
// so no request ever leaves the process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerClient } from '@supabase/ssr';
import {
  handleLogin,
  handleLogout,
  handleMe,
  LOGIN_ERRORS,
  type CookieJar,
  type SupabaseAuthClient,
} from './auth-handlers';
import { resolveAuthenticatedEmployee, type AuthEmployee } from './auth-core';
import { isSameOriginRequest } from './request-security';
import { getSupabaseCookieOptions, isSupabaseAuthCookieName } from './supabase/config';

const ORIGIN = 'http://localhost:3000';
const SUPABASE_URL = 'https://testref.supabase.co';
const AUTH_ID = '6f1c2b8e-4d3a-4f5e-9a7b-1c2d3e4f5a6b';

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const goodLogin = () => post('/api/auth/login', { email: 'someone@example.com', password: 'correct horse battery' });

const readJson = async (response: Response) => ({ status: response.status, body: await response.json() });

const fakeClient = (
  signIn: SupabaseAuthClient['auth']['signInWithPassword'],
  signOut: SupabaseAuthClient['auth']['signOut'] = async () => ({ error: null }),
): SupabaseAuthClient => ({ auth: { signInWithPassword: signIn, signOut } });

const signInResult = (error: { name?: string; status?: number; code?: string } | null, session: unknown = null) =>
  async () => ({ data: { session }, error });

// ---------- same-origin ----------

test('same-origin: requires a matching Origin and rejects cross-site fetch metadata', () => {
  const req = (headers: Record<string, string>) => new Request(`${ORIGIN}/api/auth/login`, { method: 'POST', headers });
  assert.equal(isSameOriginRequest(req({ origin: ORIGIN })), true);
  assert.equal(isSameOriginRequest(req({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' })), true);
  assert.equal(isSameOriginRequest(req({})), false, 'missing Origin');
  assert.equal(isSameOriginRequest(req({ origin: 'null' })), false, 'opaque origin');
  assert.equal(isSameOriginRequest(req({ origin: 'https://evil.example' })), false, 'other host');
  assert.equal(isSameOriginRequest(req({ origin: 'https://localhost:3000' })), false, 'other scheme');
  assert.equal(isSameOriginRequest(req({ origin: 'http://localhost:3001' })), false, 'other port');
  assert.equal(isSameOriginRequest(req({ origin: ORIGIN, 'sec-fetch-site': 'cross-site' })), false, 'cross-site');
  assert.equal(isSameOriginRequest(req({ origin: ORIGIN, 'sec-fetch-site': 'same-site' })), false, 'same-site subdomain');
});

// ---------- login: request validation ----------

test('login: cross-origin or missing Origin is rejected with 403 before touching Supabase', async () => {
  let created = 0;
  const deps = { createClient: () => { created++; return null; } };
  const variants: Record<string, string>[] = [{ origin: 'https://evil.example' }, { origin: '' }, { 'sec-fetch-site': 'cross-site' }];
  for (const headers of variants) {
    const r = await readJson(await handleLogin(post('/api/auth/login', { email: 'a@b.co', password: 'x' }, headers), deps));
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: LOGIN_ERRORS.origin });
  }
  assert.equal(created, 0);
});

test('login: non-JSON content type is rejected with 415', async () => {
  const r = await handleLogin(post('/api/auth/login', 'email=a@b.co', { 'content-type': 'application/x-www-form-urlencoded' }), { createClient: () => null });
  assert.equal(r.status, 415);
});

test('login: oversized bodies are rejected with 413', async () => {
  const big = JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(5000) });
  assert.equal((await handleLogin(post('/api/auth/login', big), { createClient: () => null })).status, 413);
  const declared = post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { 'content-length': '999999' });
  assert.equal((await handleLogin(declared, { createClient: () => null })).status, 413);
});

test('login: malformed or out-of-range input is rejected with one generic 400', async () => {
  const cases: unknown[] = [
    'not json',
    null,
    [],
    {},
    { email: 'someone@example.com' },
    { password: 'secret' },
    { email: 42, password: 'secret' },
    { email: 'not-an-email', password: 'secret' },
    { email: `${'a'.repeat(250)}@example.com`, password: 'secret' },
    { email: 'someone@example.com', password: '' },
    { email: 'someone@example.com', password: 'x'.repeat(201) },
  ];
  for (const body of cases) {
    const r = await readJson(await handleLogin(post('/api/auth/login', body === 'not json' ? '{oops' : body), { createClient: () => null }));
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.deepEqual(r.body, { error: LOGIN_ERRORS.invalidInput });
  }
});

// ---------- login: configuration and Supabase result mapping ----------

test('login: missing Supabase configuration fails closed with 503', async () => {
  const r = await readJson(await handleLogin(goodLogin(), { createClient: () => null }));
  assert.equal(r.status, 503);
  const thrown = await handleLogin(goodLogin(), { createClient: () => { throw new Error('outside request scope'); } });
  assert.equal(thrown.status, 503);
});

test('login: success returns 200 with no tokens or profile data, and no-store', async () => {
  const response = await handleLogin(goodLogin(), { createClient: () => fakeClient(signInResult(null, { access_token: 'secret-token' })) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { authenticated: true });
});

test('login: email is trimmed and passed with the password unchanged', async () => {
  let seen: { email: string; password: string } | null = null;
  const client = fakeClient(async (c) => { seen = c; return { data: { session: {} }, error: null }; });
  await handleLogin(post('/api/auth/login', { email: '  someone@example.com ', password: ' pass ' }), { createClient: () => client });
  assert.deepEqual(seen, { email: 'someone@example.com', password: ' pass ' });
});

test('login: every credential failure gives the same 401 body (no account enumeration)', async () => {
  const failures = [
    { name: 'AuthApiError', status: 400, code: 'invalid_credentials' },
    { name: 'AuthApiError', status: 400, code: 'email_not_confirmed' },
    { name: 'AuthApiError', status: 400, code: 'user_banned' },
    { name: 'AuthApiError', status: 422, code: 'user_not_found' },
    { name: 'AuthApiError', status: 403 },
  ];
  const bodies = new Set<string>();
  for (const error of failures) {
    const r = await readJson(await handleLogin(goodLogin(), { createClient: () => fakeClient(signInResult(error)) }));
    assert.equal(r.status, 401);
    bodies.add(JSON.stringify(r.body));
  }
  const noSession = await readJson(await handleLogin(goodLogin(), { createClient: () => fakeClient(signInResult(null, null)) }));
  assert.equal(noSession.status, 401);
  bodies.add(JSON.stringify(noSession.body));
  assert.deepEqual(Array.from(bodies), [JSON.stringify({ error: LOGIN_ERRORS.invalidCredentials })]);
});

test('login: rate limiting maps to 429; Auth server outages map to 503', async () => {
  const limited = await handleLogin(goodLogin(), { createClient: () => fakeClient(signInResult({ status: 429, code: 'over_request_rate_limit' })) });
  assert.equal(limited.status, 429);
  for (const error of [{ name: 'AuthRetryableFetchError', status: 0 }, { name: 'AuthApiError', status: 500 }]) {
    assert.equal((await handleLogin(goodLogin(), { createClient: () => fakeClient(signInResult(error)) })).status, 503);
  }
  const thrown = fakeClient(async () => { throw new Error('network'); });
  assert.equal((await handleLogin(goodLogin(), { createClient: () => thrown })).status, 503);
});

// ---------- real @supabase/ssr client with stubbed fetch ----------

type Written = { name: string; value: string; options: Record<string, unknown> };

const memoryJar = (initial: { name: string; value: string }[] = []) => {
  const store = new Map(initial.map((c) => [c.name, c.value]));
  const writes: Written[] = [];
  return {
    store,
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

const sessionPayload = () => ({
  access_token: fakeJwt(),
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'refresh-token-value',
  user: { id: AUTH_ID, aud: 'authenticated', role: 'authenticated', email: 'someone@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
});

const realClient = (jar: ReturnType<typeof memoryJar>, fetchImpl: typeof fetch, calls: string[]) =>
  createServerClient(SUPABASE_URL, 'sb_publishable_test', {
    cookieOptions: getSupabaseCookieOptions(),
    cookies: { getAll: jar.getAll, setAll: jar.setAll },
    global: {
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${new URL(String(input instanceof Request ? input.url : input)).pathname}`);
        return fetchImpl(input, init);
      }) as typeof fetch,
    },
  }) as unknown as SupabaseAuthClient;

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('real client: successful sign-in writes httpOnly Supabase session cookies (offline)', async () => {
  const jar = memoryJar();
  const calls: string[] = [];
  const client = realClient(jar, async () => jsonResponse(200, sessionPayload()), calls);
  const r = await readJson(await handleLogin(goodLogin(), { createClient: () => client }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { authenticated: true });
  assert.deepEqual(calls, ['POST /auth/v1/token']);
  const sessionCookies = jar.writes.filter((w) => isSupabaseAuthCookieName(w.name) && w.value);
  assert.ok(sessionCookies.length >= 1, 'a session cookie was written');
  for (const c of sessionCookies) {
    assert.match(c.name, /^sb-testref-auth-token(\.\d+)?$/);
    assert.equal(c.options.httpOnly, true);
    assert.equal(c.options.sameSite, 'lax');
    assert.equal(c.options.path, '/');
  }
  assert.ok(!JSON.stringify(r.body).includes('refresh-token-value'), 'no token in response body');
});

test('real client: wrong password returns generic 401 and writes no session cookie (offline)', async () => {
  const jar = memoryJar();
  const client = realClient(jar, async () => jsonResponse(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }), []);
  const r = await readJson(await handleLogin(goodLogin(), { createClient: () => client }));
  assert.equal(r.status, 401);
  assert.deepEqual(r.body, { error: LOGIN_ERRORS.invalidCredentials });
  assert.equal(jar.writes.filter((w) => w.value).length, 0);
});

test('real client: sign-out clears the session cookies (offline)', async () => {
  // Sign in first to obtain genuine library-formatted cookies.
  const jar = memoryJar();
  await handleLogin(goodLogin(), { createClient: () => realClient(jar, async () => jsonResponse(200, sessionPayload()), []) });
  assert.ok(jar.getAll().some((c) => isSupabaseAuthCookieName(c.name)), 'precondition: session cookie present');

  const calls: string[] = [];
  const client = realClient(jar, async () => new Response(null, { status: 204 }), calls);
  const cookies: CookieJar = { getAll: jar.getAll, set: (name, value, options) => jar.setAll([{ name, value, options }]) };
  const r = await readJson(await handleLogout(post('/api/auth/logout', {}), { createClient: () => client, cookies }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { signedOut: true });
  assert.ok(calls.includes('POST /auth/v1/logout'), 'local sign-out sent to the (stubbed) Auth server');
  assert.equal(jar.getAll().filter((c) => isSupabaseAuthCookieName(c.name)).length, 0, 'all auth cookies cleared');
  const expiring = jar.writes.filter((w) => w.options?.maxAge === 0);
  assert.ok(expiring.length >= 1);
  for (const w of expiring) assert.equal(w.options.httpOnly, true);
});

// ---------- logout: fallback clearing and origin ----------

test('logout: cross-origin is rejected with 403 and nothing is cleared', async () => {
  const jar = memoryJar([{ name: 'sb-testref-auth-token', value: 'v' }]);
  const cookies: CookieJar = { getAll: jar.getAll, set: (name, value, options) => jar.setAll([{ name, value, options }]) };
  const r = await handleLogout(post('/api/auth/logout', {}, { origin: 'https://evil.example' }), { createClient: () => null, cookies });
  assert.equal(r.status, 403);
  assert.equal(jar.store.size, 1);
});

test('logout: Auth server failure or missing config still clears every Supabase auth cookie only', async () => {
  for (const createClient of [
    () => fakeClient(signInResult(null), async () => { throw new Error('network'); }),
    () => fakeClient(signInResult(null), async () => ({ error: { status: 500 } })),
    () => null,
  ]) {
    const jar = memoryJar([
      { name: 'sb-testref-auth-token.0', value: 'a' },
      { name: 'sb-testref-auth-token.1', value: 'b' },
      { name: 'sb-testref-auth-token-code-verifier', value: 'c' },
      { name: 'tds_session', value: 'keep' },
      { name: 'theme', value: 'dark' },
    ]);
    const cookies: CookieJar = { getAll: jar.getAll, set: (name, value, options) => jar.setAll([{ name, value, options }]) };
    const response = await handleLogout(post('/api/auth/logout', {}), { createClient, cookies });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(jar.getAll().map((c) => c.name).sort(), ['tds_session', 'theme']);
    for (const w of jar.writes) {
      assert.equal(w.options.maxAge, 0);
      assert.equal(w.options.path, '/');
    }
  }
});

// ---------- /api/auth/me ----------

const employee: AuthEmployee = {
  id: '11111111-2222-4333-8444-555555555555',
  employeeId: 'ML-E001',
  name: 'Test Employee',
  designation: 'Engineer',
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  departmentId: null,
};

const meFor = (deps: Parameters<typeof resolveAuthenticatedEmployee>[0]) =>
  handleMe(() => resolveAuthenticatedEmployee(deps));

test('/me: no session returns 401, no-store', async () => {
  const response = await meFor({ getVerifiedUser: async () => ({ user: null, error: { name: 'AuthSessionMissingError', status: 400 } }), findEmployeeByAuthUserId: async () => employee });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'This action requires an authenticated session.' });
});

test('/me: authenticated but unlinked returns 403', async () => {
  const response = await meFor({ getVerifiedUser: async () => ({ user: { id: AUTH_ID }, error: null }), findEmployeeByAuthUserId: async () => null });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('/me: missing configuration, Auth outage or resolver crash returns 503', async () => {
  assert.equal((await meFor({ getVerifiedUser: null, findEmployeeByAuthUserId: async () => employee })).status, 503);
  assert.equal((await meFor({ getVerifiedUser: async () => { throw new Error('down'); }, findEmployeeByAuthUserId: async () => employee })).status, 503);
  assert.equal((await handleMe(async () => { throw new Error('crash'); })).status, 503);
});

test('/me: success returns only the verified user id and the minimal employee, no-store', async () => {
  const response = await meFor({ getVerifiedUser: async () => ({ user: { id: AUTH_ID }, error: null }), findEmployeeByAuthUserId: async () => employee });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(body, { user: { id: AUTH_ID }, employee });
  assert.deepEqual(Object.keys(body.employee).sort(), ['departmentId', 'designation', 'employeeId', 'id', 'name', 'role', 'status']);
});

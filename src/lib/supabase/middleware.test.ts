// Run: node --import tsx --test src/lib/supabase/middleware.test.ts
// Offline: the Supabase client is replaced by a fake; the matcher is compiled by Next.js's own code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { updateSession, type UpdateSessionDeps } from './middleware';
import { requiresAuthenticatedPage } from '../auth-paths';
import { config as middlewareConfig, middleware } from '../../middleware';
// The same function Next.js 14 uses at build time to compile `config.matcher`.
import { getMiddlewareMatchers } from 'next/dist/build/analysis/get-page-static-info';

const CONFIG = { url: 'https://testref.supabase.co', anonKey: 'sb_publishable_test' };
const request = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3000${path}`, { headers: cookie ? { cookie } : {} });

const isPassThrough = (response: Response) =>
  response.status === 200 && response.headers.get('x-middleware-next') === '1' && !response.headers.get('location');

test('matcher: runs on pages and app APIs, skips assets, static files and the TDS API', () => {
  const matchers = getMiddlewareMatchers(middlewareConfig.matcher, {} as never);
  const matches = (path: string) => matchers.some((m: { regexp: string }) => new RegExp(m.regexp).test(path));
  for (const path of ['/', '/login', '/dashboard', '/accounts', '/api/auth/me', '/api/auth/login', '/api/tasks', '/api/employees/abc', '/api/accounts', '/api/accounts/tdsx']) {
    assert.equal(matches(path), true, `should match ${path}`);
  }
  for (const path of ['/_next/static/chunks/app.js', '/_next/image', '/favicon.ico', '/logo.png', '/fonts/a.woff2', '/api/accounts/tds', '/api/accounts/tds/records', '/api/accounts/tds/auth/login']) {
    assert.equal(matches(path), false, `should not match ${path}`);
  }
});

test('middleware: missing Supabase config fails closed for pages but leaves APIs pass-through', async () => {
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const page = await middleware(request('/'));
    assert.equal(page.status, 307);
    assert.equal(new URL(page.headers.get('location') ?? '').pathname, '/login');
    for (const path of ['/api/tasks', '/api/auth/me']) {
      const response = await middleware(request(path, 'sb-testref-auth-token=abc'));
      assert.ok(isPassThrough(response), path);
    }
  } finally {
    if (saved.url !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url;
    if (saved.key !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = saved.key;
  }
});

test('middleware: root always redirects to login and preserves refreshed cookies', async () => {
  const missingConfig = await updateSession(
    request('/'),
    { getConfig: () => null, createClient: () => { throw new Error('not called'); } },
    { redirectRootToLogin: true },
  );
  assert.equal(missingConfig.status, 307);
  assert.equal(new URL(missingConfig.headers.get('location') ?? '').pathname, '/login');

  const validSession = await updateSession(
    request('/', 'sb-testref-auth-token=valid'),
    {
      getConfig: () => CONFIG,
      createClient: (_config, cookies) => ({ auth: { getUser: async () => {
        cookies.setAll([{ name: 'sb-testref-auth-token', value: 'refreshed', options: { path: '/' } }]);
        return { data: { user: { id: 'auth-user-id' } }, error: null };
      } } }),
    },
    { redirectRootToLogin: true },
  );
  assert.equal(validSession.status, 307);
  assert.equal(new URL(validSession.headers.get('location') ?? '').pathname, '/login');
  assert.equal(validSession.headers.get('set-cookie')?.includes('refreshed'), true);
});

test('middleware: no Supabase session cookie means no client and no Auth call', async () => {
  let created = 0;
  const deps: UpdateSessionDeps = {
    getConfig: () => CONFIG,
    createClient: () => { created++; return { auth: { getUser: async () => ({}) } }; },
  };
  const response = await updateSession(request('/dashboard', 'tds_session=x; theme=dark'), deps);
  assert.ok(isPassThrough(response));
  assert.equal(created, 0);
});

test('middleware: signed-out application pages redirect to login with a safe return path', async () => {
  let created = 0;
  const deps: UpdateSessionDeps = {
    getConfig: () => CONFIG,
    createClient: () => { created++; return { auth: { getUser: async () => ({}) } }; },
  };
  const response = await updateSession(request('/tasks?tab=mine'), deps, { requireAuthenticated: true });
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get('location') ?? '').pathname, '/login');
  assert.equal(new URL(response.headers.get('location') ?? '').searchParams.get('next'), '/tasks?tab=mine');
  assert.equal(response.headers.get('x-middleware-next'), null);
  assert.equal(created, 0);
});

test('middleware: a verified Supabase user may access an operational page', async () => {
  const deps: UpdateSessionDeps = {
    getConfig: () => CONFIG,
    createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'auth-user-id' } }, error: null }) } }),
  };
  const response = await updateSession(request('/tasks', 'sb-testref-auth-token=valid'), deps, { requireAuthenticated: true });
  assert.ok(isPassThrough(response));
});

test('middleware: a page fails closed when Supabase is unavailable or rejects the session', async () => {
  const unavailable = await updateSession(request('/tasks'), { getConfig: () => null, createClient: () => { throw new Error('not called'); } }, { requireAuthenticated: true });
  assert.equal(unavailable.status, 307);

  const rejected = await updateSession(
    request('/tasks', 'sb-testref-auth-token=invalid'),
    { getConfig: () => CONFIG, createClient: () => ({ auth: { getUser: async () => ({ data: { user: null }, error: { name: 'AuthError' } }) } }) },
    { requireAuthenticated: true },
  );
  assert.equal(rejected.status, 307);
});

test('middleware: authentication routing leaves API and public auth requests ungated', async () => {
  for (const path of ['/api/me', '/api/auth/login', '/api/auth/confirm', '/api/auth/link', '/login', '/link', '/auth/confirm', '/auth/set-password']) {
    assert.equal(requiresAuthenticatedPage(path), false, path);
  }
  const response = await updateSession(request('/api/tasks'), { getConfig: () => CONFIG, createClient: () => { throw new Error('no session cookie'); } }, {
    requireAuthenticated: requiresAuthenticatedPage('/api/tasks'),
  });
  assert.ok(isPassThrough(response));
});

test('middleware: refreshed session cookies and cache headers are forwarded; request continues', async () => {
  const deps: UpdateSessionDeps = {
    getConfig: () => CONFIG,
    createClient: (_config, cookies) => ({
      auth: {
        getUser: async () => {
          assert.deepEqual(cookies.getAll().map((c) => c.name), ['sb-testref-auth-token']);
          cookies.setAll(
            [{ name: 'sb-testref-auth-token', value: 'refreshed', options: { path: '/', httpOnly: true, sameSite: 'lax' } }],
            { 'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0' },
          );
          return {};
        },
      },
    }),
  };
  const response = await updateSession(request('/api/tasks', 'sb-testref-auth-token=old'), deps);
  assert.ok(isPassThrough(response), 'still a pass-through, never a block or redirect');
  assert.match(response.headers.get('set-cookie') ?? '', /sb-testref-auth-token=refreshed/);
  assert.match(response.headers.get('set-cookie') ?? '', /HttpOnly/i);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  // The refreshed value is forwarded to the route handler through the overridden request cookies.
  assert.match(response.headers.get('x-middleware-request-cookie') ?? '', /sb-testref-auth-token=refreshed/);
});

test('middleware: refresh failures never block the request', async () => {
  for (const createClient of [
    (() => { throw new Error('bad config'); }) as UpdateSessionDeps['createClient'],
    (() => ({ auth: { getUser: async () => { throw new Error('network'); } } })) as UpdateSessionDeps['createClient'],
  ]) {
    const response = await updateSession(request('/api/tasks', 'sb-testref-auth-token=old'), { getConfig: () => CONFIG, createClient });
    assert.ok(isPassThrough(response));
  }
});

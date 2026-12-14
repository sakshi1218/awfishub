// Run: node --import tsx --test src/lib/session-identity-client.test.ts
// Phase 8.3: UI identity comes only from GET /api/me. Browser state (localStorage, a demo role switcher, a payload
// field) can neither choose the identity nor grant authority. Offline: stubbed fetch plus source guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fetchSessionIdentity, identityHolds, logoutSession, parseSessionIdentity, type FetchLike } from './session-identity-client';

const ID = '66666666-6666-4666-8666-666666666666';
const body = (over: Record<string, unknown> = {}) => ({
  authenticated: true,
  employee: { id: ID, employeeId: 'ML-E07', name: 'Ravi', designation: 'Engineer', status: 'ACTIVE', departmentId: null },
  eligible: true, isFounder: false, roles: ['EMPLOYEE'], bundles: [], capabilities: { 'employees.view': ['OWN'] }, departmentGrants: {},
  ...over,
});
function stub(status: number, payload: unknown, raw = false) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = async (url, init = {}) => {
    calls.push({ url, init });
    return new Response(raw ? (payload as string) : JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
}

test('client: a valid /api/me body is the signed-in identity; the request carries no identity of its own', async () => {
  const s = stub(200, body());
  const state = await fetchSessionIdentity(s.fetchImpl);
  assert.equal(state.kind, 'signed-in');
  assert.equal(s.calls[0].url, '/api/me');
  assert.equal(s.calls[0].init.method, 'GET');
  assert.equal(s.calls[0].init.body, undefined, 'nothing is sent');
  assert.deepEqual(Object.keys(s.calls[0].init.headers as Record<string, string>), ['Accept'], 'no employee id or role header');
  assert.equal(s.calls[0].init.cache, 'no-store');
});

test('client: 401 signed out, 403 not linked, and transient failures retry before unavailable', async () => {
  assert.deepEqual(await fetchSessionIdentity(stub(401, { error: 'x' }).fetchImpl), { kind: 'signed-out' });
  assert.deepEqual(await fetchSessionIdentity(stub(403, { error: 'x' }).fetchImpl), { kind: 'not-linked' });
  assert.deepEqual(await fetchSessionIdentity(stub(503, { error: 'x' }).fetchImpl), { kind: 'unavailable' });
  assert.deepEqual(await fetchSessionIdentity(stub(200, '<html>', true).fetchImpl), { kind: 'unavailable' });
  assert.deepEqual(await fetchSessionIdentity(async () => { throw new TypeError('offline'); }), { kind: 'unavailable' });
  let attempts = 0;
  const recovered = await fetchSessionIdentity(async () => {
    attempts += 1;
    return attempts === 1
      ? new Response(JSON.stringify({ error: 'temporarily unavailable' }), { status: 503 })
      : new Response(JSON.stringify(body()), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  assert.equal(recovered.kind, 'signed-in');
  assert.equal(attempts, 2, 'one transient failure gets exactly one retry');
  for (const bad of [{}, body({ authenticated: false }), body({ isFounder: 'yes' }), body({ roles: 'FOUNDER' }), body({ capabilities: { x: 'ORG' } }), body({ employee: { id: ID } })]) {
    assert.deepEqual(await fetchSessionIdentity(stub(200, bad).fetchImpl), { kind: 'unavailable' }, JSON.stringify(bad));
  }
});

test('client: a legacy role field or a forged Founder flag on an ineligible account grants nothing', () => {
  const legacy = parseSessionIdentity(body({ employee: { ...body().employee, role: 'FOUNDER' } }))!;
  assert.equal(legacy.isFounder, false);
  assert.ok(!('role' in legacy.employee), 'the legacy role is dropped');
  const forged = parseSessionIdentity(body({ eligible: false, isFounder: true, roles: ['FOUNDER'], capabilities: { 'employees.manage': ['ORG'] } }))!;
  assert.deepEqual([forged.isFounder, forged.capabilities], [false, {}]);
  assert.equal(identityHolds(forged, 'employees.manage'), false);
});

test('client: identityHolds reflects only server-reported capabilities (UI hint, not authorization)', () => {
  const id = parseSessionIdentity(body({ departmentGrants: { 'employees.manage': [ID] } }))!;
  assert.equal(identityHolds(id, 'employees.view'), true);
  assert.equal(identityHolds(id, 'employees.manage'), true);
  assert.equal(identityHolds(id, 'finance.view'), false);
  assert.equal(identityHolds(null, 'employees.view'), false);
});

test('client: logout uses the same-origin server endpoint and reports failed requests', async () => {
  let request: { url: string; init?: RequestInit } | undefined;
  await logoutSession(async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({ signedOut: true }), { status: 200 });
  });
  assert.equal(request?.url, '/api/auth/logout');
  assert.equal(request?.init?.method, 'POST');
  assert.equal(request?.init?.credentials, 'same-origin');

  await assert.rejects(
    logoutSession(async () => new Response(null, { status: 503 })),
    /Sign-out failed with status 503/,
  );
  await assert.rejects(logoutSession(async () => { throw new TypeError('offline'); }), /offline/);
});

// ---------- source guards: browser state can never become identity or authority ----------
const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const code = (rel: string) => read(rel).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? (name === 'api' || name === 'node_modules' ? [] : walk(p)) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });

test('guard: AuthContext has no localStorage, no user switching, no default Founder and no legacy role checks', () => {
  const src = code('src/context/AuthContext.tsx');
  assert.doesNotMatch(src, /localStorage|sessionStorage|switchUser|allUsers|awfis_hub_active_user/);
  assert.doesNotMatch(src, /\.role\s*===|role:\s*'FOUNDER'/);
  assert.doesNotMatch(src, /fetch\('\/api\/employees/);
  assert.match(src, /fetchSessionIdentity\(\)/);
  assert.match(src, /clearIdentity[\s\S]*?setState\(\{ kind: 'signed-out' \}\)/);
  assert.match(src, /refreshVersion\.current \+= 1/);
});

test('guard: the demo AppContext never talks to the API (its simulated identity cannot reach the server)', () => {
  const src = code('src/context/AppContext.tsx');
  assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|\/api\//);
});

test('guard: no browser code sends an actor identity (assignedById, actorId, grantedById, userId, role) in a request', () => {
  const files = [...walk(path.join(ROOT, 'src/app')), ...walk(path.join(ROOT, 'src/components')), ...walk(path.join(ROOT, 'src/modules')), ...walk(path.join(ROOT, 'src/context'))];
  assert.ok(files.length > 50, `scanned ${files.length} client files`);
  const offenders: string[] = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    // Every JSON.stringify(...) passed to fetch: look for identity fields chosen by the browser.
    for (const m of Array.from(src.matchAll(/fetch\([^;]*?body:\s*JSON\.stringify\(\{([\s\S]*?)\}\)/g))) {
      if (/\b(assignedById|actorId|grantedById|userId|createdById|role|currentRole)\s*:/.test(m[1]) || /currentEmployee\.id|currentUser\.id/.test(m[1])) {
        offenders.push(path.relative(ROOT, f));
      }
    }
    if (/headers:\s*\{[^}]*(x-employee|x-role|x-user)/i.test(src)) offenders.push(`${path.relative(ROOT, f)} (identity header)`);
  }
  assert.deepEqual(offenders, []);
});

test('guard: navbar reads the shared AuthContext identity without a duplicate /api/me request', () => {
  const src = read('src/components/layout/Navbar.tsx');
  assert.match(src, /identity: realIdentity, status: identityStatus/);
  assert.doesNotMatch(src, /fetchSessionIdentity|SessionIdentityState/);
});

test('guard: login redirects only after verified identity, and navbar clears UI state before redirecting', () => {
  const login = code('src/app/login/page.tsx');
  assert.match(login, /identity\.kind === 'signed-in'[\s\S]*?router\.replace\(await verifiedPostLoginDestination\(window\.location\.search\)\)/);
  assert.match(login, /fetchSessionIdentity\(\)/);
  assert.match(login, /logoutSession\(\)/);

  const navbar = code('src/components/layout/Navbar.tsx');
  assert.match(navbar, /await logoutSession\(\)/);
  assert.match(navbar, /clearIdentity\(\)/);
  assert.match(navbar, /exitDemoPreview\(\)/);
  assert.match(navbar, /dismissToast\(\)/);
  assert.match(navbar, /window\.location\.replace\(failed \? '\/login\?logout=failed' : '\/login'\)/);
  assert.match(navbar, /Sign out/);
});

test('guard: the account-management page gate uses the RBAC Founder flag from /api/me, never Employee.role', () => {
  const src = code('src/lib/account-management-client.ts');
  assert.match(src, /fetchSessionIdentity\(fetchImpl\)/);
  assert.doesNotMatch(src, /role\s*===\s*'FOUNDER'|\/api\/auth\/me/);
});

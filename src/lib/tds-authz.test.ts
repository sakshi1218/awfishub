// Run: node --import tsx --test src/lib/tds-authz.test.ts
// Phase 8.3: TDS authorization uses RBAC (rbac_is_founder) and explicit TdsAccess grants, never Employee.role.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  authorizeTds,
  RBAC_FOUNDER_SQL,
  TDS_ERRORS,
  TDS_SUBJECT_SQL,
  tdsAccessLevel,
  tdsLevelAllows,
  type TdsPermission,
  type TdsSubject,
} from './tds-authz';

type Actor = { employee: { id: string; role?: string } };
const ID = '11111111-1111-4111-8111-111111111111';
const actor: Actor = { employee: { id: ID } };
const REQUIRED: TdsPermission[] = ['VIEW', 'MANAGE', 'ADMIN'];

function run(subject: TdsSubject | null | Error, who: Actor | null | Error = actor, required: TdsPermission = 'VIEW') {
  const calls: string[] = [];
  return authorizeTds<Actor>(
    {
      getActor: async () => { if (who instanceof Error) throw who; return who; },
      loadSubject: async (id) => { calls.push(id); if (subject instanceof Error) throw subject; return subject; },
    },
    required,
  ).then((r) => ({ r, calls }));
}
const allowedFor = async (subject: TdsSubject | null) =>
  Object.fromEntries(await Promise.all(REQUIRED.map(async (p) => [p, (await run(subject, actor, p)).r.ok] as const)));

test('TDS: an RBAC Founder (active FOUNDER role) is ADMIN and passes every level', async () => {
  assert.deepEqual(await allowedFor({ status: 'ACTIVE', isFounder: true, grant: null }), { VIEW: true, MANAGE: true, ADMIN: true });
  const { r } = await run({ status: 'ACTIVE', isFounder: true, grant: null }, actor, 'ADMIN');
  assert.deepEqual(r.ok && r.level, 'ADMIN');
});

test('TDS: explicit grants: MANAGE covers VIEW and MANAGE; VIEW covers VIEW only; neither reaches ADMIN', async () => {
  assert.deepEqual(await allowedFor({ status: 'ACTIVE', isFounder: false, grant: 'MANAGE' }), { VIEW: true, MANAGE: true, ADMIN: false });
  assert.deepEqual(await allowedFor({ status: 'ACTIVE', isFounder: false, grant: 'VIEW' }), { VIEW: true, MANAGE: false, ADMIN: false });
});

test('TDS: an employee with no grant (an account alone) is refused at every level (403)', async () => {
  for (const p of REQUIRED) {
    const { r } = await run({ status: 'ACTIVE', isFounder: false, grant: null }, actor, p);
    assert.deepEqual(r, { ok: false, status: 403, error: TDS_ERRORS.forbidden }, p);
  }
});

test('TDS: legacy Employee.role = FOUNDER without an RBAC FOUNDER role grants nothing', async () => {
  const spoof: Actor = { employee: { id: ID, role: 'FOUNDER' } };
  for (const p of REQUIRED) {
    const { r } = await run({ status: 'ACTIVE', isFounder: false, grant: null }, spoof, p);
    assert.equal(r.ok, false, p);
  }
  // Even a subject object carrying a legacy role field is judged on isFounder only.
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: false, grant: null, role: 'FOUNDER' } as TdsSubject), null);
});

test('TDS: inactive or on-leave employees are refused even as Founder or with a MANAGE grant', async () => {
  for (const status of ['INACTIVE', 'ON_LEAVE', '']) {
    assert.equal(tdsAccessLevel({ status, isFounder: true, grant: 'MANAGE' }), null, status);
    assert.equal((await run({ status, isFounder: false, grant: 'MANAGE' })).r.ok, false, status);
  }
});

test('TDS: a revoked grant (row deleted) is refused; access is re-read on every request, never cached', async () => {
  let grant: string | null = 'MANAGE';
  const deps = { getActor: async () => actor, loadSubject: async () => ({ status: 'ACTIVE', isFounder: false, grant }) };
  assert.equal((await authorizeTds(deps, 'MANAGE')).ok, true);
  grant = null; // DELETE /api/accounts/tds/access removes the TdsAccess row
  assert.deepEqual(await authorizeTds(deps, 'VIEW'), { ok: false, status: 403, error: TDS_ERRORS.forbidden });
});

test('TDS: a revoked RBAC FOUNDER role (rbac_is_founder false) falls back to the explicit grant only', async () => {
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: false, grant: null }), null);
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: false, grant: 'VIEW' }), 'VIEW');
});

test('TDS: missing or malformed authorization data fails closed', async () => {
  const bad: unknown[] = [
    null,
    undefined,
    'x',
    { status: 'ACTIVE', isFounder: 'true', grant: null },
    { status: 'ACTIVE', isFounder: 1, grant: null },
    { status: 'ACTIVE', grant: 'MANAGE' },
    { status: 'ACTIVE', isFounder: false, grant: 'ADMIN' },
    { status: 'ACTIVE', isFounder: false, grant: 'manage' },
    { status: 'ACTIVE', isFounder: false, grant: 5 },
    { isFounder: true, grant: null },
  ];
  for (const s of bad) assert.equal(tdsAccessLevel(s as TdsSubject), null, JSON.stringify(s));
  const { r } = await run(null); // employee row vanished
  assert.deepEqual(r, { ok: false, status: 403, error: TDS_ERRORS.forbidden });
});

test('TDS: unauthenticated (no valid TDS session) is 401 and loads nothing', async () => {
  const { r, calls } = await run({ status: 'ACTIVE', isFounder: true, grant: null }, null);
  assert.deepEqual(r, { ok: false, status: 401, error: TDS_ERRORS.unauthenticated });
  assert.equal(calls.length, 0);
});

test('TDS: session or authorization-data outages are 503 (never a grant)', async () => {
  assert.deepEqual((await run({ status: 'ACTIVE', isFounder: true, grant: null }, new Error('db down'))).r, { ok: false, status: 503, error: TDS_ERRORS.unavailable });
  assert.deepEqual((await run(new Error('rbac down'))).r, { ok: false, status: 503, error: TDS_ERRORS.unavailable });
});

test('TDS: authorization data is loaded for the SESSION employee only', async () => {
  const { calls } = await run({ status: 'ACTIVE', isFounder: false, grant: 'VIEW' });
  assert.deepEqual(calls, [ID]);
});

test('TDS: level table is exact', () => {
  const levels = ['ADMIN', 'MANAGE', 'VIEW', null] as const;
  const table = levels.map((l) => REQUIRED.map((p) => tdsLevelAllows(l, p)));
  assert.deepEqual(table, [[true, true, true], [true, true, false], [true, false, false], [false, false, false]]);
});

test('TDS SQL: Founder comes from public.rbac_is_founder and the grant from TdsAccess; Employee.role is never read', () => {
  for (const sql of [TDS_SUBJECT_SQL, RBAC_FOUNDER_SQL]) {
    assert.match(sql, /public\.rbac_is_founder\(/);
    assert.doesNotMatch(sql, /"role"|\.role\b|'FOUNDER'/);
  }
  assert.match(TDS_SUBJECT_SQL, /LEFT JOIN public\."TdsAccess"/);
  assert.match(TDS_SUBJECT_SQL, /\$1::uuid/);
});

// ---------- source guard: no TDS authorization path may branch on the legacy role ----------
const ROOT = path.resolve(__dirname, '..', '..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(name) ? [p] : [];
  });

test('TDS source guard: no legacy-role authorization anywhere in the TDS API or its auth modules', () => {
  const files = [...walk(path.join(ROOT, 'src/app/api/accounts/tds')), path.join(ROOT, 'src/lib/tds-auth.ts'), path.join(ROOT, 'src/lib/tds-authz.ts')];
  assert.ok(files.length >= 15, `found ${files.length} files`);
  const forbidden = [/\.role\s*[!=]==/, /role:\s*'FOUNDER'/, /role:\s*\{\s*not:/, /role\s*===\s*'FOUNDER'/];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const re of forbidden) assert.doesNotMatch(src, re, `${path.relative(ROOT, f)} matches ${re}`);
  }
  // Every guarded TDS route goes through requireTdsPermission / resolveTdsSession (the single decision path).
  const tdsAuth = readFileSync(path.join(ROOT, 'src/lib/tds-auth.ts'), 'utf8');
  assert.match(tdsAuth, /authorizeTds\(tdsDeps, permission\)/);
  assert.doesNotMatch(tdsAuth, /select: \{[^}]*role: true/, 'the TDS actor does not even load the legacy role');
});

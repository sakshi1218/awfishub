import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadActorData } from './authz-data';

const ACTOR = '22222222-2222-4222-8222-222222222222';

test('RBAC actor snapshot is loaded with one executor query', async () => {
  const queries: string[] = [];
  const snapshot = {
    id: ACTOR,
    status: 'ACTIVE',
    isDemo: false,
    verified: true,
    demoIdentity: false,
    developmentEnvironment: false,
    roles: [{ code: 'HR', isProtected: false }],
    bundles: [],
    holdings: [{ source: 'role', sourceCode: 'HR', permission: 'employees.manage', scope: 'ORG', isSensitive: false }],
    departmentGrants: [],
    directReportIds: [],
    reportingTreeIds: [],
  };
  const executor = {
    $queryRaw: async (parts: TemplateStringsArray) => {
      queries.push(parts.join(''));
      return [snapshot];
    },
  };

  const result = await loadActorData(executor as never, ACTOR);

  assert.equal(queries.length, 1);
  assert.match(queries[0], /WITH RECURSIVE/);
  assert.deepEqual(result, {
    actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false, developmentEnvironment: false },
    roles: snapshot.roles,
    bundles: [],
    holdings: snapshot.holdings,
    departmentGrants: [],
    relations: { directReportIds: [], reportingTreeIds: [] },
  });
});

test('request authorization uses the one-statement loader without an interactive transaction', () => {
  for (const file of ['src/lib/authz.ts', 'src/app/api/me/route.ts']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /loadActorData\(prisma, employeeId\)/);
    assert.doesNotMatch(source, /\$transaction\(/);
  }
});

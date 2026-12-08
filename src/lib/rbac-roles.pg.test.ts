// Real-PostgreSQL checks for the Milestone 7B-H0 role layout (scripts/db/rbac-test-roles.sql).
// Opt-in: each test needs its connection variables (see src/lib/pg-test-harness.ts) and refuses
// any target other than localhost:5432/awfishub_migration_check. Read-only: no rows are written.
//   node --import tsx --test src/lib/rbac-roles.pg.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import {
  connectPgTest,
  ownedObjects,
  ownershipProblems,
  ownerLoginOf,
  pgTestSkip,
  pgTestTargets,
  quoteIdent,
  roleTopologyProblems,
  sharedDependencies,
  sharedDependencyProblems,
  RBAC_GROUPS,
  RBAC_TEST_ROLE_NAMES,
  PG_TEST_DATABASE,
  type PgTestConnection,
} from './pg-test-harness';

const targets = pgTestTargets();
const clients: PrismaClient[] = [];
after(async () => {
  await Promise.all(clients.map((c) => c.$disconnect()));
});

async function open(connection: PgTestConnection) {
  const client = await connectPgTest(connection, targets[connection]!);
  clients.push(client);
  return client;
}
const ownerLogin = () => ownerLoginOf(targets.owner!);

async function refused(promise: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(promise, (err: unknown) => {
    assert.match(String((err as Error)?.message ?? err), pattern);
    return true;
  });
}

async function rolesBootstrapped(db: PrismaClient) {
  const [row] = await db.$queryRawUnsafe<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM pg_roles WHERE rolname = ANY($1::text[])`,
    [...RBAC_TEST_ROLE_NAMES],
  );
  return row.n > 0;
}

test('owner session is the allow-listed database, not a superuser, and owns it', { skip: pgTestSkip(process.env, ['owner']) }, async () => {
  const db = await open('owner');
  const [row] = await db.$queryRawUnsafe<{ db: string; owner: string }[]>(
    `SELECT current_database() AS db, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()`,
  );
  assert.equal(row.db, PG_TEST_DATABASE);
  assert.equal(row.owner, ownerLogin());
});

test('role topology matches the reviewed bootstrap', { skip: pgTestSkip(process.env, ['owner']) }, async (t) => {
  const db = await open('owner');
  if (!(await rolesBootstrapped(db))) {
    t.skip('RBAC test roles are not bootstrapped yet (scripts/db/rbac-test-roles.sql)');
    return;
  }
  assert.deepEqual(await roleTopologyProblems(db, ownerLogin()), []);
});

test('RBAC roles own nothing in the test database (relations, functions, schemas, types and more)', { skip: pgTestSkip(process.env, ['owner']) }, async (t) => {
  const db = await open('owner');
  if (!(await rolesBootstrapped(db))) {
    t.skip('RBAC test roles are not bootstrapped yet (scripts/db/rbac-test-roles.sql)');
    return;
  }
  assert.deepEqual(ownershipProblems(await ownedObjects(db, RBAC_TEST_ROLE_NAMES)), []);
});

test('pg_shdepend: test logins have no entries; no RBAC role has entries outside the test database', { skip: pgTestSkip(process.env, ['owner']) }, async (t) => {
  const db = await open('owner');
  if (!(await rolesBootstrapped(db))) {
    t.skip('RBAC test roles are not bootstrapped yet (scripts/db/rbac-test-roles.sql)');
    return;
  }
  assert.deepEqual(sharedDependencyProblems(await sharedDependencies(db, RBAC_TEST_ROLE_NAMES)), []);
});

test('runtime login cannot assume the system, operator, runtime group or owner role', { skip: pgTestSkip(process.env, ['owner', 'app']) }, async () => {
  const app = await open('app');
  for (const role of [RBAC_GROUPS.system, RBAC_GROUPS.operator, RBAC_GROUPS.app, ownerLogin()]) {
    await refused(app.$executeRawUnsafe(`SET ROLE ${quoteIdent(role)}`), /permission denied|42501/i);
  }
  const [s] = await app.$queryRawUnsafe<{ cu: string }[]>(`SELECT current_user::text AS cu`);
  assert.equal(s.cu, 'awfishub_t_app');
});

test('operator login cannot assume the system, runtime, operator group or owner role', { skip: pgTestSkip(process.env, ['owner', 'operator']) }, async () => {
  const op = await open('operator');
  for (const role of [RBAC_GROUPS.system, RBAC_GROUPS.app, RBAC_GROUPS.operator, ownerLogin()]) {
    await refused(op.$executeRawUnsafe(`SET ROLE ${quoteIdent(role)}`), /permission denied|42501/i);
  }
});

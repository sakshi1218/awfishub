// Fixture-family classification for the RBAC catalogue invariant (Milestone 8.1l).
//
// The invariant asks whether any EmployeeRole or grant belongs to an employee that is NOT an approved test fixture. An
// employee is approved only if (a) its employeeId starts with the RBAC test prefix `RBT-` (pre-existing rule), or (b) its
// employeeId is exactly one of the legacy ids below. Matching is exact string equality for (b): no LIKE, no wildcard, and
// no prefix rule for FLT-.
//
// The legacy ids were captured by a strictly read-only SELECT on awfishub_migration_check (owner connection, identity
// verified by the harness). They are exactly the 88 rows whose employeeId has the fixture-lifecycle generator's form
// FLT-<runId>-<8 hex> for runs 2e86a677, r8run1, r8final, r8final2. Every one has an @example.test address, designation 'Test', isDemo false
// and no linked account. New lifecycle fixtures use the RBT-FLT- prefix, which the RBT- rule already covers.

export const APPROVED_FIXTURE_ID_PREFIX = 'RBT-';

/** Exact legacy FLT- fixture employee ids (88), captured read-only; never extend this by pattern. */
export const LEGACY_FLT_FIXTURE_IDS: readonly string[] = [
  'FLT-2e86a677-00401391',
  'FLT-2e86a677-04b08499',
  'FLT-2e86a677-0fe8de75',
  'FLT-2e86a677-18ebeb60',
  'FLT-2e86a677-1a83ceb0',
  'FLT-2e86a677-38d860bc',
  'FLT-2e86a677-50ee7fbd',
  'FLT-2e86a677-68a2b194',
  'FLT-2e86a677-69880bb7',
  'FLT-2e86a677-6ac6152c',
  'FLT-2e86a677-6e70cf22',
  'FLT-2e86a677-72dfde7c',
  'FLT-2e86a677-8b4b2128',
  'FLT-2e86a677-977d2e98',
  'FLT-2e86a677-aafabb52',
  'FLT-2e86a677-b0eb20f1',
  'FLT-2e86a677-beadeea6',
  'FLT-2e86a677-c266822b',
  'FLT-2e86a677-cc442e57',
  'FLT-2e86a677-d6c414ab',
  'FLT-2e86a677-ec9e223f',
  'FLT-2e86a677-f3c4ea79',
  'FLT-r8final-038ffce7',
  'FLT-r8final-068a89fb',
  'FLT-r8final-084f24bb',
  'FLT-r8final-1c6fb362',
  'FLT-r8final-2dfe3ba6',
  'FLT-r8final-41aadb2c',
  'FLT-r8final-46c72137',
  'FLT-r8final-4cb7d98c',
  'FLT-r8final-50e6b694',
  'FLT-r8final-54890f0a',
  'FLT-r8final-7079e74d',
  'FLT-r8final-860c0cbd',
  'FLT-r8final-b25d66f6',
  'FLT-r8final-b92c0613',
  'FLT-r8final-bf7ed74b',
  'FLT-r8final-d1bcbb9f',
  'FLT-r8final-d203b882',
  'FLT-r8final-e14352ac',
  'FLT-r8final-e73c063b',
  'FLT-r8final-f7f86f81',
  'FLT-r8final-f874590c',
  'FLT-r8final-fbadcc7a',
  'FLT-r8final2-08c8629d',
  'FLT-r8final2-0a5aa6d9',
  'FLT-r8final2-0b6a7480',
  'FLT-r8final2-0e917bfe',
  'FLT-r8final2-24db9e5c',
  'FLT-r8final2-30303cf7',
  'FLT-r8final2-36c031b5',
  'FLT-r8final2-37367ac6',
  'FLT-r8final2-39076430',
  'FLT-r8final2-3afad12f',
  'FLT-r8final2-450d6899',
  'FLT-r8final2-60b06ea1',
  'FLT-r8final2-631a08c4',
  'FLT-r8final2-68d20d94',
  'FLT-r8final2-7d551b16',
  'FLT-r8final2-8c6633b6',
  'FLT-r8final2-9efe24cc',
  'FLT-r8final2-a14632cd',
  'FLT-r8final2-cb7f275f',
  'FLT-r8final2-d7b3f00a',
  'FLT-r8final2-d98a9abd',
  'FLT-r8final2-fa28e2b6',
  'FLT-r8run1-097563ef',
  'FLT-r8run1-21c486d6',
  'FLT-r8run1-4012061b',
  'FLT-r8run1-472baa67',
  'FLT-r8run1-513216ab',
  'FLT-r8run1-792f8218',
  'FLT-r8run1-801c3947',
  'FLT-r8run1-8b98d301',
  'FLT-r8run1-900a02d2',
  'FLT-r8run1-9a0c4eea',
  'FLT-r8run1-9b4e17c6',
  'FLT-r8run1-9becca40',
  'FLT-r8run1-9d462bc1',
  'FLT-r8run1-bda7c033',
  'FLT-r8run1-c654f3fe',
  'FLT-r8run1-c68d35ff',
  'FLT-r8run1-cce204ef',
  'FLT-r8run1-d8419041',
  'FLT-r8run1-e549d994',
  'FLT-r8run1-e8b5007f',
  'FLT-r8run1-f550561f',
  'FLT-r8run1-fbb5b5ee',
];

/**
 * Exact legacy H1T- fixture employee ids (6), captured read-only (Phase 8.3 post-G7 follow-up). The updated H1-14, H1-15
 * and H1-25 tests (rbac-privileges.pg.test.ts) first ran with the H1T- prefix: each committed one owner-assigned FOUNDER
 * row (system procedure) and revoked it the same way (system procedure); EmployeeRole history is append-only, so those
 * revoked rows remain. Runs fuh1 and fuv2run. Every one: an H1T-<runId>-<8 hex> employee, INACTIVE, unlinked, exactly
 * one FOUNDER row, revoked. The tests now use the RBT-H1- prefix, which the RBT- rule already covers. Never extend by pattern.
 */
export const LEGACY_H1T_FIXTURE_IDS: readonly string[] = [
  'H1T-fuh1-0189aa7f',
  'H1T-fuh1-088da9b1',
  'H1T-fuh1-0fcec42f',
  'H1T-fuv2run-14249328',
  'H1T-fuv2run-9413d9d4',
  'H1T-fuv2run-e88befc7',
];

/** Every exact legacy fixture id (FLT- and H1T-): the $1 parameter of unapprovedAssignmentsSql. */
export const APPROVED_LEGACY_FIXTURE_IDS: readonly string[] = [...LEGACY_FLT_FIXTURE_IDS, ...LEGACY_H1T_FIXTURE_IDS];

const LEGACY_SET: ReadonlySet<string> = new Set(APPROVED_LEGACY_FIXTURE_IDS);

/** Mirrors the SQL classification below; used by the offline classification tests. */
export function isApprovedFixtureEmployeeId(employeeId: string): boolean {
  return employeeId.startsWith(APPROVED_FIXTURE_ID_PREFIX) || LEGACY_SET.has(employeeId);
}

/**
 * Count of assignments or grants of a table that belong to an employee outside the approved set. Parameter $1 is
 * APPROVED_LEGACY_FIXTURE_IDS (text[]). Must be 0 for the RBAC catalogue invariant.
 */
export function unapprovedAssignmentsSql(table: string): string {
  return `SELECT count(*)::int AS n FROM "${table}" x JOIN "Employee" e ON e."id" = x."employeeId"
          WHERE NOT (e."employeeId" LIKE 'RBT-%' OR e."employeeId" = ANY($1::text[]))`;
}

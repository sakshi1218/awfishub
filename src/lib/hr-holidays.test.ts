import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageHolidays, canViewHolidays, handleCreateHoliday, handleListHolidays, validateHolidayInput } from './hr-holidays';

test('holiday input trims text, accepts optional fields and preserves calendar date', () => {
  assert.deepEqual(validateHolidayInput({ name: '  Founders Day ', date: '2026-08-15', type: '', description: '  ' }), {
    ok: true,
    value: { name: 'Founders Day', date: '2026-08-15', type: null, description: null },
  });
});

test('holiday input requires valid date and bounded name', () => {
  assert.equal(validateHolidayInput({ name: '', date: '2026-02-30' }).ok, false);
  assert.equal(validateHolidayInput({ name: 'x'.repeat(201), date: '2026-02-28' }).ok, false);
});

test('holiday type and description are optional but bounded', () => {
  assert.equal(validateHolidayInput({ name: 'Holiday', date: '2026-02-28', type: 'x'.repeat(81) }).ok, false);
  assert.equal(validateHolidayInput({ name: 'Holiday', date: '2026-02-28', description: 'x'.repeat(2001) }).ok, false);
});

test('holiday reads and mutations require effective ORG scope and eligible identity', () => {
  const context = (eligible: boolean, viewScopes: string[], manageScopes: string[]) => ({
    eligible,
    holdings: new Map([
      ['holidays.view', new Set(viewScopes)],
      ['holidays.manage', new Set(manageScopes)],
    ]),
  }) as never;
  assert.equal(canViewHolidays(context(true, ['ORG'], [])), true);
  assert.equal(canManageHolidays(context(true, [], ['ORG'])), true);
  assert.equal(canViewHolidays(context(true, ['OWN'], ['ORG'])), false);
  assert.equal(canManageHolidays(context(true, ['ORG'], ['OWN'])), false);
  assert.equal(canViewHolidays(context(false, ['ORG'], ['ORG'])), false);
  assert.equal(canManageHolidays(context(false, ['ORG'], ['ORG'])), false);
});

test('unauthorized holiday reads do not query the database', async () => {
  let queried = false;
  const request = new Request('https://awfishub.test/api/holidays');
  const response = await handleListHolidays(request, {
    authorize: async () => ({ ok: true, ctx: { actorId: '00000000-0000-4000-8000-000000000001', eligible: true, holdings: new Map(), departmentGrants: new Map() } as never }),
    db: { $queryRaw: async () => { queried = true; return []; } } as never,
  });
  assert.equal(response.status, 403);
  assert.equal(queried, false);
});

test('authorized holiday creation writes its audit row in the same transaction', async () => {
  const txCalls: string[] = [];
  const date = new Date('2026-08-15T00:00:00.000Z');
  const tx = {
    $queryRaw: async () => { txCalls.push('holiday'); return [{ id: '00000000-0000-4000-8000-000000000002', name: 'Independence Day', date: '2026-08-15', type: null, description: null, createdAt: date, updatedAt: date }]; },
    auditLog: { create: async () => { txCalls.push('audit'); return {}; } },
  };
  const db = { $transaction: async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx) };
  const response = await handleCreateHoliday(new Request('https://awfishub.test/api/holidays', {
    method: 'POST', headers: { origin: 'https://awfishub.test', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Independence Day', date: '2026-08-15' }),
  }), {
    authorize: async () => ({ ok: true, ctx: { actorId: '00000000-0000-4000-8000-000000000001', eligible: true, holdings: new Map([['holidays.manage', new Set(['ORG'])]]), departmentGrants: new Map() } as never }),
    db: db as never,
  });
  assert.equal(response.status, 201);
  assert.deepEqual(txCalls, ['holiday', 'audit']);
  assert.equal((await response.json()).date, '2026-08-15');
});

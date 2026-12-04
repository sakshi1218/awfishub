import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unauthenticated } from '@/server/common/errors';
import * as checkInRoute from '@/app/api/attendance/check-in/route';
import * as checkOutRoute from '@/app/api/attendance/check-out/route';
import * as meRoute from '@/app/api/attendance/me/route';
import * as historyRoute from '@/app/api/attendance/route';
import * as rosterRoute from '@/app/api/attendance/roster/route';
import { PEOPLE, actorOf, makeDeps } from './testing';

// Replace identity and database with test doubles; the route code itself is real.
const state = vi.hoisted(() => ({
  getActor: vi.fn(),
  current: null as unknown as ReturnType<typeof import('./testing').makeDeps>,
}));
vi.mock('@/server/common/actor', () => ({ getActor: state.getActor }));
vi.mock('@/server/attendance/deps', () => ({ attendanceDeps: () => state.current.deps }));
const getActor = state.getActor;
let current: ReturnType<typeof makeDeps>;

const BASE = 'http://localhost:3000';
const post = (path: string, body?: string, origin: string | null = BASE) =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
    body,
  });
const get = (path: string) => new Request(`${BASE}${path}`);

beforeEach(() => {
  current = makeDeps('2026-12-04T03:30:00Z');
  state.current = current;
  getActor.mockReset();
  getActor.mockResolvedValue(actorOf(PEOPLE.salesRep));
});

describe('attendance routes', () => {
  it('returns the 401 envelope when the caller is not identified', async () => {
    getActor.mockRejectedValue(unauthenticated());
    const res = await meRoute.GET(get('/api/attendance/me'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });
  });

  it('rejects cross-site or origin-less check-ins (403)', async () => {
    expect((await checkInRoute.POST(post('/api/attendance/check-in', '{}', 'https://evil.example'))).status).toBe(403);
    expect((await checkInRoute.POST(post('/api/attendance/check-in', '{}', null))).status).toBe(403);
    expect(current.repo.rows).toHaveLength(0);
  });

  it('rejects unknown fields such as a client-supplied employeeId (400)', async () => {
    const res = await checkInRoute.POST(post('/api/attendance/check-in', JSON.stringify({ employeeId: 'someone-else' })));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR');
    expect(current.repo.rows).toHaveLength(0);
  });

  it('rejects malformed JSON and invalid query values (400)', async () => {
    expect((await checkInRoute.POST(post('/api/attendance/check-in', '{oops'))).status).toBe(400);
    const res = await meRoute.GET(get('/api/attendance/me?from=2026-13-40'));
    expect(res.status).toBe(400);
    expect((await res.json()).error.fields.from).toBeDefined();
  });

  it('checks in (201), blocks a duplicate (409) and checks out (200)', async () => {
    const first = await checkInRoute.POST(post('/api/attendance/check-in'));
    expect(first.status).toBe(201);
    const body = await first.json();
    expect(body.employee.id).toBe(PEOPLE.salesRep.id);
    expect(JSON.stringify(body)).not.toContain('password');
    expect(first.headers.get('cache-control')).toBe('no-store');

    const duplicate = await checkInRoute.POST(post('/api/attendance/check-in'));
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).error.code).toBe('ALREADY_CHECKED_IN');

    const out = await checkOutRoute.POST(post('/api/attendance/check-out'));
    expect(out.status).toBe(200);
  });

  it('enforces visibility on employee history and roster', async () => {
    const history = await historyRoute.GET(get(`/api/attendance?employeeId=${PEOPLE.engineer.id}`));
    expect(history.status).toBe(403);
    expect((await rosterRoute.GET(get('/api/attendance/roster'))).status).toBe(403);

    getActor.mockResolvedValue(actorOf(PEOPLE.hr));
    expect((await historyRoute.GET(get(`/api/attendance?employeeId=${PEOPLE.engineer.id}`))).status).toBe(200);
    expect((await rosterRoute.GET(get('/api/attendance/roster'))).status).toBe(200);
  });

  it('hides internal error details (500)', async () => {
    current.repo.listForEmployee = async () => {
      throw new Error('database exploded: secret connection string');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await meRoute.GET(get('/api/attendance/me'));
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });
});

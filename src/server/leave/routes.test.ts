import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unauthenticated } from '@/server/common/errors';
import * as leaveRoute from '@/app/api/leave/route';
import * as meRoute from '@/app/api/leave/me/route';
import * as cancelRoute from '@/app/api/leave/[id]/cancel/route';
import * as approveRoute from '@/app/api/leave/[id]/approve/route';
import * as rejectRoute from '@/app/api/leave/[id]/reject/route';
import * as detailRoute from '@/app/api/leave/[id]/route';
import { PEOPLE, actorOf, makeDeps } from './testing';

// Replace identity and database with test doubles; the route code itself is real.
const state = vi.hoisted(() => ({
  getActor: vi.fn(),
  current: null as unknown as ReturnType<typeof import('./testing').makeDeps>,
}));
vi.mock('@/server/common/actor', () => ({ getActor: state.getActor }));
vi.mock('@/server/leave/deps', () => ({ leaveDeps: () => state.current.deps }));

const BASE = 'http://localhost:3000';
const post = (path: string, body?: unknown, origin: string | null = BASE) =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const get = (path: string) => new Request(`${BASE}${path}`);
const ctx = (id: string) => ({ params: { id } });
const as = (p: (typeof PEOPLE)[keyof typeof PEOPLE]) => state.getActor.mockResolvedValue(actorOf(p));
const apply = { leaveType: 'PAID', startDate: '2026-12-21', endDate: '2026-12-22', reason: 'Family event' };

beforeEach(() => {
  state.current = makeDeps();
  state.getActor.mockReset();
  as(PEOPLE.rep);
});

describe('leave routes', () => {
  it('returns 401 when the caller is not identified', async () => {
    state.getActor.mockRejectedValue(unauthenticated());
    const res = await meRoute.GET(get('/api/leave/me'));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects cross-site applications (403) and client-supplied identity or status (400)', async () => {
    expect((await leaveRoute.POST(post('/api/leave', apply, 'https://evil.example'))).status).toBe(403);
    const spoofed = await leaveRoute.POST(post('/api/leave', { ...apply, employeeId: PEOPLE.engineer.id }));
    expect(spoofed.status).toBe(400);
    expect((await leaveRoute.POST(post('/api/leave', { ...apply, status: 'APPROVED' }))).status).toBe(400);
    expect((await leaveRoute.POST(post('/api/leave', { ...apply, leaveType: 'CASUAL' }))).status).toBe(400);
    expect(state.current.repo.rows).toHaveLength(0);
  });

  it('runs apply (201) -> approve (200) and never leaks passwords', async () => {
    const created = await leaveRoute.POST(post('/api/leave', apply));
    expect(created.status).toBe(201);
    const leave = await created.json();
    expect(JSON.stringify(leave)).not.toContain('password');

    // A regular employee cannot approve anything, including their own request.
    const byApplicant = await approveRoute.POST(post(`/api/leave/${leave.id}/approve`, {}), ctx(leave.id));
    expect(byApplicant.status).toBe(403);
    expect((await byApplicant.json()).error.code).toBe('FORBIDDEN');

    // A manager can approve others, but not their own request.
    as(PEOPLE.manager);
    const own = await (await leaveRoute.POST(post('/api/leave', { ...apply, startDate: '2026-12-28', endDate: '2026-12-28' }))).json();
    const self = await approveRoute.POST(post(`/api/leave/${own.id}/approve`, {}), ctx(own.id));
    expect(self.status).toBe(403);
    expect((await self.json()).error.code).toBe('SELF_APPROVAL_FORBIDDEN');

    const approved = await approveRoute.POST(post(`/api/leave/${leave.id}/approve`, { comment: 'OK' }), ctx(leave.id));
    expect(approved.status).toBe(200);
    expect((await approved.json()).status).toBe('APPROVED');

    const detail = await detailRoute.GET(get(`/api/leave/${leave.id}`), ctx(leave.id));
    expect((await detail.json()).history).toHaveLength(2);
  });

  it('requires a reason to reject', async () => {
    const leave = state.current.repo.seed(PEOPLE.rep.id, 'PAID', '2026-12-21', '2026-12-21');
    as(PEOPLE.manager);
    const res = await rejectRoute.POST(post(`/api/leave/${leave.id}/reject`, {}), ctx(leave.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error.fields.reason).toBeDefined();
  });

  it('cancels own pending request (200) and returns 409 the second time', async () => {
    const leave = state.current.repo.seed(PEOPLE.rep.id, 'PAID', '2026-12-21', '2026-12-21');
    expect((await cancelRoute.POST(post(`/api/leave/${leave.id}/cancel`), ctx(leave.id))).status).toBe(200);
    const again = await cancelRoute.POST(post(`/api/leave/${leave.id}/cancel`), ctx(leave.id));
    expect(again.status).toBe(409);
  });

  it('blocks regular employees from the team list (403)', async () => {
    expect((await leaveRoute.GET(get('/api/leave'))).status).toBe(403);
    as(PEOPLE.hr);
    expect((await leaveRoute.GET(get('/api/leave?status=PENDING&limit=10'))).status).toBe(200);
    expect((await leaveRoute.GET(get('/api/leave?limit=500'))).status).toBe(400);
  });
});

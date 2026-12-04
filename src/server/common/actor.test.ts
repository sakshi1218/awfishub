import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors';
import { DEV_ACTOR_HEADER, getActor } from './actor';

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ default: { employee: { findUnique } } }));

const request = (employeeId?: string) =>
  new Request('http://localhost/api/x', { headers: employeeId ? { [DEV_ACTOR_HEADER]: employeeId } : {} });

async function status(promise: Promise<unknown>) {
  return promise.then(
    () => 200,
    (e: unknown) => (e instanceof ApiError ? e.status : 500),
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  findUnique.mockReset();
});

describe('dev actor adapter', () => {
  it('returns 401 without the dev header', async () => {
    expect(await status(getActor(request()))).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('is disabled in production even with a valid header', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    findUnique.mockResolvedValue({ id: 'e1', status: 'ACTIVE' });
    expect(await status(getActor(request('e1')))).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects unknown and inactive employees', async () => {
    findUnique.mockResolvedValueOnce(null);
    expect(await status(getActor(request('nobody')))).toBe(401);
    findUnique.mockResolvedValueOnce({ id: 'e1', status: 'INACTIVE' });
    expect(await status(getActor(request('e1')))).toBe(401);
  });

  it('resolves an active employee without selecting the password column', async () => {
    findUnique.mockResolvedValue({
      id: 'e1',
      employeeId: 'ML-E01',
      name: 'Test',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      departmentId: 'd1',
      reportingManagerId: null,
      reportingDirectorId: null,
      department: { code: 'SALES_BD' },
    });
    const actor = await getActor(request('e1'));
    expect(actor).toMatchObject({ id: 'e1', employeeNumber: 'ML-E01', departmentCode: 'SALES_BD' });
    expect(findUnique.mock.calls[0][0].select.password).toBeUndefined();
  });
});

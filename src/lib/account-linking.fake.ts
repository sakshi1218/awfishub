// In-memory stand-in for the Prisma client used by account-linking tests (test support only,
// never imported by application code). It applies conditional updateMany semantics, enforces the
// unique indexes (Employee.authUserId, AccountLinkToken.tokenHash) with P2002, and rolls back a
// failed transaction via a per-transaction undo log. Real PostgreSQL locking is NOT simulated.
import { randomUUID } from 'node:crypto';
import type { LinkingDb } from './account-linking';

// ---------- in-memory fake ----------

export type Emp = {
  id: string; email: string; role: string; status: string; authUserId: string | null; employeeId?: string; name?: string;
  // RBAC as the database functions see it (8.0). The legacy role text never grants anything.
  rbacFounder?: boolean; // active RBAC FOUNDER role (rbac_is_founder; also holds accounts.link.manage)
  linkManage?: boolean; // holds accounts.link.manage another way (e.g. the ELEVATED_DIRECTOR bundle)
  inviteEmployees?: boolean; // holds ORG employees.invite
  privileged?: boolean; // protected/system-assigned role or sensitive permission
  isDemo?: boolean; // default false
  verified?: boolean; // identityVerifiedAt set; default true
};
export type Tok = {
  id: string; employeeId: string; tokenHash: string; purpose: string; expectedAuthUserId: string | null;
  issuedById: string | null; boundEmail: string | null; expiresAt: Date; usedAt: Date | null; usedByAuthUserId: string | null;
  revokedAt: Date | null; createdAt: Date;
};
export type Audit = { userId: string | null; action: string; entity: string; entityId: string; details: string; ipAddress: string | null };

type Where = Record<string, unknown>;
const matches = (row: Record<string, unknown>, where: Where) =>
  Object.entries(where).every(([key, cond]) => {
    const value = row[key];
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as { not?: unknown; gt?: Date; in?: unknown[] };
      if ('not' in c) return c.not === null ? value !== null : value !== c.not;
      if ('gt' in c) return value instanceof Date && value.getTime() > (c.gt as Date).getTime();
      if ('in' in c) return (c.in as unknown[]).includes(value);
    }
    return value === cond;
  });
const pick = <T extends Record<string, unknown>>(row: T, select?: Record<string, boolean>) =>
  select ? Object.fromEntries(Object.keys(select).map((k) => [k, k === 'identityVerifiedAt' ? (row.verified === false ? null : row.identityVerifiedAt ?? new Date('2020-01-01T00:00:00.000Z')) : row[k]])) : { ...row };
const p2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

export function createFakeDb(employees: Emp[]) {
  const state = { employees: employees.map((e) => ({ ...e })), tokens: [] as Tok[], audits: [] as Audit[] };
  const hooks: { beforeConsume?: () => void; beforeFounderCount?: () => void; beforeAuthority?: () => void; failEmployeeList?: boolean; development?: boolean; failDevelopment?: boolean } = {};
  const txOptions: unknown[] = [];
  const rawCalls: { sql: string; values: unknown[] }[] = [];

  const makeTx = (undo: (() => void)[]) => {
    const set = <T extends object>(row: T, patch: Partial<T>) => {
      const before = { ...row };
      Object.assign(row, patch);
      undo.push(() => Object.assign(row, before));
    };
    return {
      // Records every raw statement. Row locks have no effect in this single-threaded fake. The two RBAC statements of
      // account-linking.ts (assertLinkAuthority, countActiveLinkedFounders) are answered from the employee flags.
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join('?');
        rawCalls.push({ sql, values });
        const isFounder = (e?: Emp) => !!e && e.rbacFounder === true;
        if (sql.includes('INSERT INTO public."AccountLinkToken"')) {
          const [employeeId, tokenHash, purpose, expectedAuthUserId, issuedById, boundEmail, expiresAt, createdAt] = values as [string, string, string, string | null, string | null, string | null, Date, Date];
          if (state.tokens.some((t) => t.tokenHash === tokenHash)) throw p2002();
          const row: Tok = { id: randomUUID(), employeeId, tokenHash, purpose, expectedAuthUserId, issuedById, boundEmail, expiresAt, createdAt, usedAt: null, usedByAuthUserId: null, revokedAt: null };
          state.tokens.push(row);
          undo.push(() => state.tokens.splice(state.tokens.indexOf(row), 1));
          return [{ id: row.id }];
        }
        if (sql.includes('FROM public."AccountLinkToken" WHERE "tokenHash"')) {
          const [tokenHash] = values as [string];
          const token = state.tokens.find((candidate) => candidate.tokenHash === tokenHash);
          return token ? [{ id: token.id, employeeId: token.employeeId, purpose: token.purpose, expectedAuthUserId: token.expectedAuthUserId, boundEmail: token.boundEmail, expiresAt: token.expiresAt, usedAt: token.usedAt, revokedAt: token.revokedAt }] : [];
        }
        if (sql.includes('awfishub_admin_holds_org_code')) {
          if (hooks.beforeAuthority) { const hook = hooks.beforeAuthority; hooks.beforeAuthority = undefined; hook(); }
          const targetId = values[values.length - 2] as string;
          const actorId = values[values.length - 1] as string;
          const actor = state.employees.find((e) => e.id === actorId);
          const target = state.employees.find((e) => e.id === targetId);
          if (!actor) return [];
          const broadLinkAdmin = actor.rbacFounder === true || actor.linkManage === true;
          const eligible = actor.status === 'ACTIVE' && actor.authUserId !== null && actor.isDemo !== true && actor.verified !== false;
          return [{ allowed: eligible && (broadLinkAdmin || actor.inviteEmployees === true), broadLinkAdmin, actorFounder: isFounder(actor), targetFounder: isFounder(target), targetPrivileged: target?.privileged === true || target?.isDemo === true }];
        }
        if (sql.includes('rbac_holds_code')) {
          if (hooks.beforeAuthority) { const hook = hooks.beforeAuthority; hooks.beforeAuthority = undefined; hook(); }
          const [, targetId, actorId] = values as string[]; // interpolation order: permission, target, actor
          const actor = state.employees.find((e) => e.id === actorId);
          if (!actor) return [];
          const holds = actor.rbacFounder === true || actor.linkManage === true;
          const allowed = actor.status === 'ACTIVE' && actor.authUserId !== null && actor.isDemo !== true && actor.verified !== false && holds;
          return [{ allowed, actorFounder: isFounder(actor), targetFounder: isFounder(state.employees.find((e) => e.id === targetId)) }];
        }
        if (sql.includes('awfishub_is_development')) {
          // Phase 8.3 G5: the database environment marker. failDevelopment: the function is missing (statement fails).
          if (hooks.failDevelopment) throw new Error('function public.awfishub_is_development() does not exist');
          return [{ development: hooks.development === true }];
        }
        if (sql.includes('"linkedFounders"')) {
          // bootstrapFounderState: interpolation order: target id. Linked RBAC Founders of any status.
          const [targetId] = values as string[];
          return [{
            targetFounder: isFounder(state.employees.find((e) => e.id === targetId)),
            linkedFounders: state.employees.filter((e) => e.authUserId !== null && isFounder(e)).length,
          }];
        }
        if (sql.includes('count(*)') && sql.includes('rbac_is_founder')) {
          if (hooks.beforeFounderCount) hooks.beforeFounderCount();
          return [{ n: state.employees.filter((e) => e.status === 'ACTIVE' && e.authUserId !== null && isFounder(e)).length }];
        }
        return [];
      },
      employee: {
        findMany: async ({ where = {}, select, orderBy }: { where?: Where; select?: Record<string, boolean>; orderBy?: Record<string, 'asc' | 'desc'> } = {}) => {
          if (hooks.failEmployeeList) throw new Error('database unavailable');
          const rows = state.employees.filter((e) => matches(e, where));
          const [key, dir] = Object.entries(orderBy ?? {})[0] ?? [];
          if (key) rows.sort((a, b) => String((a as Record<string, unknown>)[key]).localeCompare(String((b as Record<string, unknown>)[key])) * (dir === 'desc' ? -1 : 1));
          return rows.map((e) => pick(e, select));
        },
        findUnique: async ({ where, select }: { where: Where; select?: Record<string, boolean> }) => {
          const row = state.employees.find((e) => matches(e, where));
          return row ? pick(row, select) : null;
        },
        count: async ({ where }: { where: Where }) => {
          if (where.role === 'FOUNDER' && hooks.beforeFounderCount) hooks.beforeFounderCount();
          return state.employees.filter((e) => matches(e, where)).length;
        },
        updateMany: async ({ where, data }: { where: Where; data: Partial<Emp> }) => {
          const rows = state.employees.filter((e) => matches(e, where));
          for (const row of rows) {
            if (data.authUserId && state.employees.some((e) => e !== row && e.authUserId === data.authUserId)) throw p2002();
            set(row, data);
          }
          return { count: rows.length };
        },
      },
      accountLinkToken: {
        findMany: async ({ where, select }: { where: Where; select?: Record<string, boolean> }) =>
          state.tokens.filter((t) => matches(t, where)).map((t) => pick(t, select)),
        findUnique: async ({ where, select }: { where: Where; select?: Record<string, boolean> }) => {
          const row = state.tokens.find((t) => matches(t, where));
          return row ? pick(row, select) : null;
        },
        updateMany: async ({ where, data }: { where: Where; data: Partial<Tok> }) => {
          if ('id' in where && typeof where.id === 'string' && hooks.beforeConsume) {
            const hook = hooks.beforeConsume;
            hooks.beforeConsume = undefined;
            hook();
          }
          const rows = state.tokens.filter((t) => matches(t, where));
          rows.forEach((row) => set(row, data));
          return { count: rows.length };
        },
        create: async ({ data, select }: { data: Omit<Tok, 'id' | 'usedAt' | 'usedByAuthUserId' | 'revokedAt'> & Partial<Tok>; select?: Record<string, boolean> }) => {
          if (state.tokens.some((t) => t.tokenHash === data.tokenHash)) throw p2002();
          const row: Tok = { id: randomUUID(), usedAt: null, usedByAuthUserId: null, revokedAt: null, ...data } as Tok;
          state.tokens.push(row);
          undo.push(() => state.tokens.splice(state.tokens.indexOf(row), 1));
          return pick(row, select);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Audit }) => {
          state.audits.push(data);
          undo.push(() => state.audits.splice(state.audits.indexOf(data), 1));
          return data;
        },
      },
    };
  };

  const db = {
    $transaction: async <R>(fn: (tx: unknown) => Promise<R>, options?: unknown) => {
      txOptions.push(options);
      const undo: (() => void)[] = [];
      try {
        return await fn(makeTx(undo));
      } catch (error) {
        for (const revert of undo.reverse()) revert();
        throw error;
      }
    },
  };
  return { db: db as unknown as LinkingDb, state, hooks, txOptions, rawCalls };
}

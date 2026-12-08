// Phase 9.2: in-app notifications.
//   Reading: only the recipient's own rows (notifications.view_own, OWN). There is no way to name another recipient.
//   Marking read: the caller's own rows only (the update is filtered by recipientId = actor), one, several or all.
//   Generation: notify() is called by the operations services inside the SAME transaction as the authorized business
//   change that caused it, so a refused or rolled-back change never notifies. Recipients are derived from the record
//   (assignee, requester, participants), never from the request. The actor is never notified of their own action, each
//   recipient at most once per event, inactive employees never, and an identical unread notification is not repeated.
//   Read flags are not audited (they change nothing but the recipient's own inbox); every business event is audited by
//   the service that raised it.
import { fail, gate, json, failure, pageOf, queryFilters, readBody, isUuid, type OpsAuthDeps, type OpsDb, type OpsTx } from './core';

export const NOTIFICATION_TYPES = ['TASK', 'REPORT', 'MEETING', 'SALES', 'AGREEMENT', 'LEAVE', 'SYSTEM'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
const VIEW = 'notifications.view_own';
export const MARK_READ_MAX = 100;

export type NotificationEvent = { type: NotificationType; title: string; message: string; linkUrl: string | null };

/** Recipients for one event: unique, not the actor, valid ids. */
export function recipientsOf(actorId: string, ids: (string | null | undefined)[]): string[] {
  return Array.from(new Set(ids.filter((x): x is string => isUuid(x) && x !== actorId))).sort();
}

/** Raises one notification per recipient, inside the caller's transaction. Returns how many were created. */
export async function notify(tx: OpsTx, actorId: string, ids: (string | null | undefined)[], event: NotificationEvent): Promise<number> {
  const candidates = recipientsOf(actorId, ids);
  if (!candidates.length) return 0;
  const active = await tx.employee.findMany({ where: { id: { in: candidates }, status: 'ACTIVE' }, select: { id: true } });
  if (!active.length) return 0;
  const already = await tx.notification.findMany({
    where: { recipientId: { in: active.map((a) => a.id) }, isRead: false, type: event.type, title: event.title, linkUrl: event.linkUrl },
    select: { recipientId: true },
  });
  const skip = new Set(already.map((a) => a.recipientId));
  const data = active.filter((a) => !skip.has(a.id)).map((a) => ({
    recipientId: a.id, type: event.type, title: event.title.slice(0, 200), message: event.message.slice(0, 1000), linkUrl: event.linkUrl,
  }));
  if (data.length) await tx.notification.createMany({ data });
  return data.length;
}

export interface NotificationDeps extends OpsAuthDeps {
  db: OpsDb;
}

const SELECT = { id: true, title: true, message: true, type: true, linkUrl: true, isRead: true, createdAt: true } as const;

/** GET /api/notifications — ?unread=true&type&page&pageSize. Own notifications only, newest first, with unread count. */
export async function handleListNotifications(request: Request, deps: NotificationDeps) {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { unread: ['true', 'false'], type: NOTIFICATION_TYPES });
  if (!f.ok) return f.response;
  const { take, skip, page, pageSize } = pageOf(url);
  const where = {
    recipientId: g.ctx.actorId,
    ...(f.values.unread === 'true' ? { isRead: false } : f.values.unread === 'false' ? { isRead: true } : {}),
    ...(f.values.type ? { type: f.values.type } : {}),
  };
  try {
    const [rows, total, unread] = await Promise.all([
      deps.db.notification.findMany({ where, select: SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, skip }),
      deps.db.notification.count({ where }),
      deps.db.notification.count({ where: { recipientId: g.ctx.actorId, isRead: false } }),
    ]);
    return json({ notifications: rows, page, pageSize, total, unread });
  } catch (e) {
    return failure(e);
  }
}

/** PATCH /api/notifications — { ids: uuid[] (1..100) } or { all: true }. Marks the caller's own notifications read. */
export async function handleMarkRead(request: Request, deps: NotificationDeps) {
  const g = await gate(request, deps, VIEW, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['ids', 'all']);
  if (!b.ok) return b.response;
  const { ids, all } = b.body;
  if ((ids === undefined) === (all === undefined)) return fail(400, 'Provide either ids or all.', { fields: { ids: 'Provide ids or all: true.' } });
  if (all !== undefined && all !== true) return fail(400, 'The request is invalid.', { fields: { all: 'all must be true.' } });
  if (ids !== undefined && (!Array.isArray(ids) || ids.length < 1 || ids.length > MARK_READ_MAX || !ids.every(isUuid))) {
    return fail(400, 'The request is invalid.', { fields: { ids: `ids must be 1 to ${MARK_READ_MAX} notification UUIDs.` } });
  }
  try {
    const r = await deps.db.notification.updateMany({
      where: { recipientId: g.ctx.actorId, isRead: false, ...(Array.isArray(ids) ? { id: { in: Array.from(new Set(ids as string[])) } } : {}) },
      data: { isRead: true },
    });
    const unread = await deps.db.notification.count({ where: { recipientId: g.ctx.actorId, isRead: false } });
    return json({ updated: r.count, unread });
  } catch (e) {
    return failure(e);
  }
}

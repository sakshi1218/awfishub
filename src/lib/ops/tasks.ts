// Phase 9.1: task management.
//
//   tasks.view           read tasks whose assignee or creator is in scope (department grants: the task's department).
//   tasks.create         create a task for an ACTIVE employee within the actor's tasks.create scope. The creator
//                        (assignedById) is always the actor; the department is always the assignee's (never from the body).
//   tasks.update_assigned the assignee moves their own task: NOT_STARTED/IN_PROGRESS/ON_HOLD/CHANGES_REQUESTED ->
//                        IN_PROGRESS / ON_HOLD / SUBMITTED_FOR_REVIEW, and sets progress.
//   tasks.manage         within scope: edit, reassign (new assignee ACTIVE and in scope), approve a submitted task
//                        (COMPLETED), request changes, cancel, and reopen a COMPLETED or CANCELLED task. A Manager
//                        (DIRECT_REPORTS) manages only tasks they created (canManage).
//   Comments: anyone who can read the task. Attachments: not exposed (no storage integration exists).
// Every change is made under the task's row lock, validated against the current state, and audited.
import type { NextResponse } from 'next/server';
import { andWhere, scopeWhere, type ActorContext } from '../authz-core';
import { notify } from './notifications';
import {
  audit, canSee, clientIp, employeeFacts, fail, failure, gate, invalid, isUuid, json, lockRow, numberField, oneOf, OpsError,
  pageOf, queryFilters, readBody, referenceNumber, text, timestamp, uuidField,
  type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';

export const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export const TASK_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW', 'CHANGES_REQUESTED', 'COMPLETED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_LIMITS = { title: 200, description: 5000, comment: 2000 } as const;
const VIEW = 'tasks.view';
const SCOPE = { employee: ['assignedToId', 'assignedById'], department: ['departmentId'] };

// ===================================== pure policy =====================================

/** Status moves the assignee may make on their own task (tasks.update_assigned). */
const ASSIGNEE_MOVES: Record<string, readonly TaskStatus[]> = {
  NOT_STARTED: ['IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'],
  IN_PROGRESS: ['ON_HOLD', 'SUBMITTED_FOR_REVIEW'],
  ON_HOLD: ['IN_PROGRESS', 'SUBMITTED_FOR_REVIEW'],
  CHANGES_REQUESTED: ['IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'],
};
export const assigneeMayMove = (from: string, to: string) => (ASSIGNEE_MOVES[from] ?? []).includes(to as TaskStatus);

export type ManageAction = 'APPROVE' | 'REQUEST_CHANGES' | 'CANCEL' | 'REOPEN';
/** The resulting status of a manager action, or null when the action is not valid from `from`. */
export function manageTransition(from: string, action: ManageAction): TaskStatus | null {
  switch (action) {
    case 'APPROVE': return from === 'SUBMITTED_FOR_REVIEW' ? 'COMPLETED' : null;
    case 'REQUEST_CHANGES': return from === 'SUBMITTED_FOR_REVIEW' ? 'CHANGES_REQUESTED' : null;
    case 'CANCEL': return from === 'COMPLETED' || from === 'CANCELLED' ? null : 'CANCELLED';
    case 'REOPEN': return from === 'COMPLETED' || from === 'CANCELLED' ? 'IN_PROGRESS' : null;
  }
}

// ===================================== persistence =====================================

const PERSON = { select: { id: true, employeeId: true, name: true, departmentId: true } } as const;
const SELECT = {
  id: true, taskId: true, title: true, description: true, departmentId: true, assignedById: true, assignedToId: true, priority: true,
  startDate: true, deadline: true, status: true, progressPercentage: true, approvalStatus: true, approvalComments: true, completedAt: true,
  createdAt: true, updatedAt: true, assignedBy: PERSON, assignedTo: PERSON,
} as const;

/** The assignee must exist, be ACTIVE and be within `permission` scope (by person or by their department). */
async function assertAssignable(tx: OpsTx | OpsDb, ctx: ActorContext, permission: string, assigneeId: string) {
  const a = (await employeeFacts(tx, [assigneeId])).get(assigneeId);
  if (!a || !canSee(ctx, permission, [a.id], [a.departmentId])) throw new OpsError(404, 'Assignee not found.', { assignedToId: 'Not found or outside your scope.' });
  if (a.status !== 'ACTIVE') throw new OpsError(422, 'Tasks can be assigned only to active employees.', { assignedToId: 'Employee is not active.' });
  return a;
}

export type TaskInput = { title: string; description: string; assignedToId: string; priority: string; deadline: Date; startDate?: Date };

export async function createTask(db: OpsDb, ctx: ActorContext, input: TaskInput, ip: string | null) {
  return db.$transaction(async (tx) => {
    const assignee = await assertAssignable(tx, ctx, 'tasks.create', input.assignedToId);
    const row = await tx.task.create({
      data: { taskId: referenceNumber('TSK'), title: input.title, description: input.description, departmentId: assignee.departmentId,
        assignedById: ctx.actorId, assignedToId: assignee.id, priority: input.priority, deadline: input.deadline, ...(input.startDate ? { startDate: input.startDate } : {}) },
      select: SELECT,
    });
    await audit(tx, ctx.actorId, 'TASK_CREATE', 'Task', row.id, { taskId: row.taskId, assignedToId: assignee.id, departmentId: assignee.departmentId, priority: input.priority }, ip);
    await notify(tx, ctx.actorId, [assignee.id], { type: 'TASK', title: 'New task assigned', message: `${row.taskId}: ${input.title}`, linkUrl: `/tasks/${row.id}` });
    return row;
  });
}

type TaskRow = { id: string; status: string; assignedToId: string; assignedById: string; departmentId: string | null };
async function lockTask(tx: OpsTx, ctx: ActorContext, id: string): Promise<TaskRow> {
  if (!(await lockRow(tx, 'Task', id))) throw new OpsError(404, 'Not found.');
  const t = await tx.task.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, assignedToId: true, assignedById: true, departmentId: true } });
  if (!canSee(ctx, VIEW, [t.assignedToId, t.assignedById], [t.departmentId])) throw new OpsError(404, 'Not found.');
  return t;
}
/**
 * tasks.manage over this task. A holder whose tasks.manage reaches no further than DIRECT_REPORTS (the Manager role,
 * Phase 9.1 decision 2) manages only tasks they created themselves: never a task assigned by a Director or anyone else,
 * even when the assignee is their direct report. REPORTING_TREE, ORG and department-grant holders (Director, Admin,
 * Founder, ELEVATED_DIRECTOR) keep their full scope. Applies to every manager action (edit, approve, request changes,
 * cancel, reopen, reassign), which all pass through here.
 */
export function canManage(ctx: ActorContext, t: Pick<TaskRow, 'assignedToId' | 'assignedById' | 'departmentId'>): boolean {
  if (!canSee(ctx, 'tasks.manage', [t.assignedToId, t.assignedById], [t.departmentId])) return false;
  const scopes = ctx.holdings.get('tasks.manage');
  const wide = !!scopes && (scopes.has('ORG') || scopes.has('REPORTING_TREE'));
  const viaDepartmentGrant = canSee(ctx, 'tasks.manage', [], [t.departmentId]) && (ctx.departmentGrants.get('tasks.manage')?.size ?? 0) > 0;
  return wide || viaDepartmentGrant || t.assignedById === ctx.actorId;
}

export type TaskPatch = {
  status?: TaskStatus; progressPercentage?: number; action?: ManageAction; comment?: string | null;
  title?: string; description?: string; priority?: string; deadline?: Date; assignedToId?: string;
};

export async function updateTask(db: OpsDb, ctx: ActorContext, id: string, patch: TaskPatch, ip: string | null) {
  return db.$transaction(async (tx) => {
    const t = await lockTask(tx, ctx, id);
    const manage = canManage(ctx, t);
    const isAssignee = t.assignedToId === ctx.actorId && ctx.holdings.has('tasks.update_assigned');
    const data: Record<string, unknown> = {};
    const changes: Record<string, unknown> = {};

    const managerFields = ['title', 'description', 'priority', 'deadline', 'assignedToId', 'action'] as const;
    if (managerFields.some((f) => patch[f] !== undefined) && !manage) throw new OpsError(403, 'You do not have permission to perform this action.');
    if ((patch.status !== undefined || patch.progressPercentage !== undefined) && !isAssignee) {
      throw new OpsError(403, 'Only the assignee can update the progress of this task.');
    }
    if (patch.status !== undefined) {
      if (!assigneeMayMove(t.status, patch.status)) throw new OpsError(409, `A task cannot move from ${t.status} to ${patch.status}.`);
      data.status = patch.status;
      if (patch.status === 'SUBMITTED_FOR_REVIEW') data.approvalStatus = 'PENDING';
    }
    if (patch.progressPercentage !== undefined) {
      if (t.status === 'COMPLETED' || t.status === 'CANCELLED') throw new OpsError(409, 'This task is closed.');
      data.progressPercentage = patch.progressPercentage;
    }
    if (patch.action) {
      const to = manageTransition(t.status, patch.action);
      if (!to) throw new OpsError(409, `${patch.action} is not possible while the task is ${t.status}.`);
      if (patch.action === 'REQUEST_CHANGES' && !patch.comment) throw new OpsError(400, 'A comment is required to request changes.', { comment: 'Required.' });
      data.status = to;
      if (patch.action === 'APPROVE') Object.assign(data, { approvalStatus: 'APPROVED', completedAt: new Date(), progressPercentage: 100, approvalComments: patch.comment ?? null });
      if (patch.action === 'REQUEST_CHANGES') Object.assign(data, { approvalStatus: 'CHANGES_REQUESTED', approvalComments: patch.comment });
      if (patch.action === 'REOPEN') Object.assign(data, { approvalStatus: 'PENDING', completedAt: null });
    }
    if (patch.assignedToId !== undefined && patch.assignedToId !== t.assignedToId) {
      const a = await assertAssignable(tx, ctx, 'tasks.manage', patch.assignedToId);
      Object.assign(data, { assignedToId: a.id, departmentId: a.departmentId });
      changes.reassigned = { from: t.assignedToId, to: a.id };
    }
    for (const f of ['title', 'description', 'priority', 'deadline'] as const) if (patch[f] !== undefined) data[f] = patch[f];
    if (Object.keys(data).length === 0) return { row: await tx.task.findUniqueOrThrow({ where: { id }, select: SELECT }), changed: false };
    const row = await tx.task.update({ where: { id }, data, select: SELECT });
    await audit(tx, ctx.actorId, patch.action ? `TASK_${patch.action}` : changes.reassigned ? 'TASK_REASSIGN' : 'TASK_UPDATE', 'Task', id,
      { before: { status: t.status, assignedToId: t.assignedToId }, fields: Object.keys(data).sort(), ...changes, comment: patch.comment ?? null }, ip);
    const link = `/tasks/${id}`;
    const ref = `${row.taskId}: ${row.title}`;
    if (changes.reassigned) await notify(tx, ctx.actorId, [data.assignedToId as string], { type: 'TASK', title: 'New task assigned', message: ref, linkUrl: link });
    if (patch.status === 'SUBMITTED_FOR_REVIEW') await notify(tx, ctx.actorId, [t.assignedById], { type: 'TASK', title: 'Task submitted for review', message: ref, linkUrl: link });
    if (patch.action === 'APPROVE' || patch.action === 'REQUEST_CHANGES' || patch.action === 'CANCEL' || patch.action === 'REOPEN') {
      const title = { APPROVE: 'Task approved', REQUEST_CHANGES: 'Changes requested on your task', CANCEL: 'Task cancelled', REOPEN: 'Task reopened' }[patch.action];
      await notify(tx, ctx.actorId, [row.assignedToId], { type: 'TASK', title, message: ref, linkUrl: link });
    }
    return { row, changed: true };
  });
}

export async function addComment(db: OpsDb, ctx: ActorContext, id: string, content: string, ip: string | null) {
  return db.$transaction(async (tx) => {
    await lockTask(tx, ctx, id);
    const c = await tx.taskComment.create({ data: { taskId: id, authorId: ctx.actorId, content }, select: { id: true, content: true, createdAt: true, author: PERSON } });
    await audit(tx, ctx.actorId, 'TASK_COMMENT', 'Task', id, { commentId: c.id }, ip);
    return c;
  });
}

// ===================================== HTTP =====================================

export interface TaskDeps extends OpsAuthDeps {
  db: OpsDb;
}

/** GET /api/tasks — ?status&priority&assignedToId&assignedById&mine=assigned|created&page&pageSize. */
export async function handleListTasks(request: Request, deps: TaskDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: TASK_STATUSES, priority: PRIORITIES, assignedToId: 'uuid', assignedById: 'uuid', mine: ['assigned', 'created'] });
  if (!f.ok) return f.response;
  const scope = scopeWhere(g.ctx, VIEW, SCOPE);
  if (!scope.ok) return fail(scope.status, scope.error);
  const v = f.values;
  const filter: Record<string, unknown> = {};
  for (const k of ['status', 'priority', 'assignedToId', 'assignedById'] as const) if (v[k]) filter[k] = v[k];
  if (v.mine === 'assigned') filter.assignedToId = g.ctx.actorId;
  if (v.mine === 'created') filter.assignedById = g.ctx.actorId;
  const p = pageOf(url);
  try {
    const where = andWhere(scope.where, filter);
    const [items, total] = await Promise.all([
      deps.db.task.findMany({ where, select: SELECT, orderBy: [{ deadline: 'asc' }, { id: 'asc' }], take: p.take, skip: p.skip }),
      deps.db.task.count({ where }),
    ]);
    return json({ items, page: p.page, pageSize: p.pageSize, total });
  } catch (error) {
    return failure(error);
  }
}

/** GET /api/tasks/[id] — task with comments (no attachments: storage is not integrated). */
export async function handleGetTask(request: Request, id: string, deps: TaskDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const row = await deps.db.task.findUnique({ where: { id }, select: { ...SELECT, comments: { select: { id: true, content: true, createdAt: true, author: PERSON }, orderBy: { createdAt: 'asc' } } } });
    if (!row || !canSee(g.ctx, VIEW, [row.assignedToId, row.assignedById], [row.departmentId])) return fail(404, 'Not found.');
    return json(row);
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/tasks — { title, description?, assignedToId, priority?, deadline, startDate? }. */
export async function handleCreateTask(request: Request, deps: TaskDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'tasks.create', true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['title', 'description', 'assignedToId', 'priority', 'deadline', 'startDate']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const title = text(e, b.body, 'title', { max: TASK_LIMITS.title, required: true });
  const description = text(e, b.body, 'description', { max: TASK_LIMITS.description }) ?? '';
  const assignedToId = uuidField(e, b.body, 'assignedToId', true);
  const priority = oneOf(e, b.body, 'priority', PRIORITIES) ?? 'MEDIUM';
  const deadline = timestamp(e, b.body, 'deadline', true);
  const startDate = timestamp(e, b.body, 'startDate') ?? undefined;
  if (deadline && startDate && deadline < startDate) e.deadline = 'deadline must not be before startDate.';
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createTask(deps.db, g.ctx, { title: title!, description, assignedToId: assignedToId!, priority, deadline: deadline!, startDate }, clientIp(request)), 201);
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/tasks/[id] — assignee: { status?, progressPercentage? }; manager: { action?, comment?, title?, description?, priority?, deadline?, assignedToId? }. */
export async function handleUpdateTask(request: Request, id: string, deps: TaskDeps): Promise<NextResponse> {
  const g = await gate(request, deps, ['tasks.update_assigned', 'tasks.manage'], true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['status', 'progressPercentage', 'action', 'comment', 'title', 'description', 'priority', 'deadline', 'assignedToId']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch: TaskPatch = {
    status: oneOf(e, b.body, 'status', ['IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'] as const),
    progressPercentage: numberField(e, b.body, 'progressPercentage', 0, 100, { integer: true }),
    action: oneOf(e, b.body, 'action', ['APPROVE', 'REQUEST_CHANGES', 'CANCEL', 'REOPEN'] as const),
    comment: text(e, b.body, 'comment', { max: TASK_LIMITS.comment }) || null,
    title: text(e, b.body, 'title', { max: TASK_LIMITS.title, min: 1 }) ?? undefined,
    description: text(e, b.body, 'description', { max: TASK_LIMITS.description }) ?? undefined,
    priority: oneOf(e, b.body, 'priority', PRIORITIES),
    deadline: timestamp(e, b.body, 'deadline') ?? undefined,
    assignedToId: uuidField(e, b.body, 'assignedToId'),
  };
  if (patch.status && patch.action) e.action = 'Send either status or action, not both.';
  if (Object.keys(b.body).length === 0) e.body = 'Provide at least one change.';
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json((await updateTask(deps.db, g.ctx, id, patch, clientIp(request))).row);
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/tasks/[id]/comments — { content } by anyone who can read the task. */
export async function handleAddComment(request: Request, id: string, deps: TaskDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['content']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const content = text(e, b.body, 'content', { max: TASK_LIMITS.comment, required: true });
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json(await addComment(deps.db, g.ctx, id, content!, clientIp(request)), 201);
  } catch (error) {
    return failure(error);
  }
}

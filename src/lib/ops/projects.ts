// Wave A, A2: projects: proposal, review, delivery status and membership.
// Catalogue: projects.view (EMPLOYEE OWN, ADMIN ORG, FOUNDER ORG), projects.propose (EMPLOYEE OWN, ADMIN OWN, FOUNDER ORG),
// projects.manage (ADMIN ORG, FOUNDER ORG).
//   "My projects" (projects.view at OWN) = projects the caller OWNS or is a CURRENT member of: the scope expands to
//     ownerId OR members.some.employeeId. A removed member loses access immediately (membership is current state only;
//     its history is in ProjectActivity). There is no DIRECT_REPORTS/REPORTING_TREE grant, so managers do not see their
//     reports' projects (intended). Invisible projects are 404, never 403.
//   Propose: the caller becomes the immutable owner; the project starts PROPOSED. The owner edits it while PROPOSED and
//     submits it for review (UNDER_REVIEW).
//   Review: an ORG holder of projects.manage who is NOT the owner records APPROVED, CHANGES_REQUESTED (back to PROPOSED)
//     or REJECTED (final), with a comment unless approving. The database re-checks reviewer != owner.
//   Delivery: APPROVED -> IN_PROGRESS -> ON_HOLD <-> IN_PROGRESS -> COMPLETED, by the owner or an ORG manager.
//   Members: added and removed by an ORG holder of projects.manage (membership grants visibility, so owners cannot widen it).
// Every change writes an append-only ProjectActivity row and an audit entry; actors always come from the verified session.
import { andWhere, hasPermission, holdsAtOrg, scopeWhere, type ActorContext } from '../authz-core';
import {
  audit, canSee, clientIp, dateKeyField, fail, failure, gate, invalid, isUuid, json, lockRow, oneOf, OpsError, pageOf,
  queryFilters, readBody, text, uuidField, PERSON, type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';
import { notify } from './notifications';

export const PROJECTS_VIEW = 'projects.view';
export const PROJECTS_PROPOSE = 'projects.propose';
export const PROJECTS_MANAGE = 'projects.manage';
export const PROJECT_STATUSES = ['PROPOSED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED'] as const;
export const REVIEW_DECISIONS = ['APPROVED', 'CHANGES_REQUESTED', 'REJECTED'] as const;
/** Status changes through POST /transition (reviews move UNDER_REVIEW; see recordReview). */
export const DELIVERY_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  PROPOSED: ['UNDER_REVIEW'],
  APPROVED: ['IN_PROGRESS'],
  IN_PROGRESS: ['ON_HOLD', 'COMPLETED'],
  ON_HOLD: ['IN_PROGRESS'],
};
export const PROJECT_LIMITS = { title: 200, description: 10000, note: 2000 } as const;
/** The OWN scope of projects.view: owner OR current member. */
export const PROJECT_SCOPE = { employee: ['ownerId', 'members.some.employeeId'] } as const;

const PROJECT_SELECT = {
  id: true, title: true, description: true, status: true, startDate: true, endDate: true, createdAt: true, updatedAt: true,
  owner: PERSON, department: { select: { id: true, name: true } },
} as const;

type Locked = { id: string; ownerId: string; status: string; title: string; memberIds: string[] };

/** Locks the project and applies read visibility (404 when the caller cannot see it). */
async function lockProject(tx: OpsTx, ctx: ActorContext, id: string): Promise<Locked> {
  if (!(await lockRow(tx, 'Project', id))) throw new OpsError(404, 'Not found.');
  const p = await tx.project.findUniqueOrThrow({ where: { id }, select: { id: true, ownerId: true, status: true, title: true, members: { select: { employeeId: true } } } });
  const memberIds = p.members.map((m) => m.employeeId);
  if (!canSee(ctx, PROJECTS_VIEW, [p.ownerId, ...memberIds])) throw new OpsError(404, 'Not found.');
  return { id: p.id, ownerId: p.ownerId, status: p.status, title: p.title, memberIds };
}

const isManager = (ctx: ActorContext) => holdsAtOrg(ctx, PROJECTS_MANAGE);
const isOwner = (ctx: ActorContext, p: Locked) => p.ownerId === ctx.actorId;

async function assertDepartment(tx: OpsTx, departmentId: string) {
  const d = await tx.department.findUnique({ where: { id: departmentId }, select: { isActive: true } });
  if (!d || !d.isActive) throw new OpsError(422, 'Choose an active department.', { departmentId: 'Not an active department.' });
}

const asDate = (key: string | null | undefined) => (key ? new Date(`${key}T00:00:00Z`) : key === null ? null : undefined);

// ------------------------------------- services -------------------------------------

export type ProjectInput = { title: string; description: string; departmentId?: string | null; startDate?: string | null; endDate?: string | null };

export async function proposeProject(db: OpsDb, ctx: ActorContext, input: ProjectInput, ip: string | null) {
  if (!hasPermission(ctx, PROJECTS_PROPOSE)) throw new OpsError(403, 'You do not have permission to perform this action.');
  return db.$transaction(async (tx) => {
    if (input.departmentId) await assertDepartment(tx, input.departmentId);
    const row = await tx.project.create({
      data: { title: input.title, description: input.description, ownerId: ctx.actorId, departmentId: input.departmentId ?? null,
        startDate: asDate(input.startDate) ?? null, endDate: asDate(input.endDate) ?? null, status: 'PROPOSED' },
      select: PROJECT_SELECT,
    });
    await tx.projectActivity.create({ data: { projectId: row.id, actorId: ctx.actorId, action: 'CREATE', toStatus: 'PROPOSED' } });
    await audit(tx, ctx.actorId, 'PROJECT_PROPOSE', 'Project', row.id, { title: row.title }, ip);
    return row;
  });
}

export async function updateProject(db: OpsDb, ctx: ActorContext, id: string, patch: Partial<ProjectInput>, ip: string | null) {
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, ctx, id);
    const ownerEdit = isOwner(ctx, p) && p.status === 'PROPOSED' && hasPermission(ctx, PROJECTS_PROPOSE);
    const managerEdit = isManager(ctx) && !['REJECTED', 'COMPLETED'].includes(p.status);
    if (!ownerEdit && !managerEdit) throw new OpsError(403, p.status === 'PROPOSED' || !isOwner(ctx, p) ? 'You cannot edit this project.' : 'A project can be edited by its owner only while proposed.');
    const data: Record<string, unknown> = {};
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.startDate !== undefined) data.startDate = asDate(patch.startDate);
    if (patch.endDate !== undefined) data.endDate = asDate(patch.endDate);
    if (patch.departmentId !== undefined) {
      if (patch.departmentId) await assertDepartment(tx, patch.departmentId);
      data.departmentId = patch.departmentId;
    }
    if (!Object.keys(data).length) return tx.project.findUniqueOrThrow({ where: { id }, select: PROJECT_SELECT });
    const row = await tx.project.update({ where: { id }, data, select: PROJECT_SELECT });
    await tx.projectActivity.create({ data: { projectId: id, actorId: ctx.actorId, action: 'UPDATE', note: Object.keys(data).sort().join(',') } });
    await audit(tx, ctx.actorId, 'PROJECT_UPDATE', 'Project', id, { fields: Object.keys(data).sort() }, ip);
    return row;
  });
}

export async function transitionProject(db: OpsDb, ctx: ActorContext, id: string, to: string, note: string | null, ip: string | null) {
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, ctx, id);
    if (!(DELIVERY_TRANSITIONS[p.status] ?? []).includes(to)) {
      throw new OpsError(409, p.status === 'UNDER_REVIEW' ? 'A project under review changes status only through a review.' : `A project cannot change from ${p.status} to ${to}.`);
    }
    if (p.status === 'PROPOSED') {
      if (!isOwner(ctx, p) || !hasPermission(ctx, PROJECTS_PROPOSE)) throw new OpsError(403, 'Only the owner can submit a proposal for review.');
    } else if (!isOwner(ctx, p) && !isManager(ctx)) {
      throw new OpsError(403, 'Only the owner or a project manager can change the delivery status.');
    }
    const row = await tx.project.update({ where: { id }, data: { status: to }, select: PROJECT_SELECT });
    await tx.projectActivity.create({ data: { projectId: id, actorId: ctx.actorId, action: 'STATUS', fromStatus: p.status, toStatus: to, note } });
    await audit(tx, ctx.actorId, 'PROJECT_STATUS', 'Project', id, { from: p.status, to }, ip);
    await notify(tx, ctx.actorId, [p.ownerId, ...p.memberIds], { type: 'SYSTEM', title: `Project ${to.toLowerCase().replace('_', ' ')}`, message: p.title, linkUrl: `/projects/${id}` });
    return row;
  });
}

export async function recordReview(db: OpsDb, ctx: ActorContext, id: string, decision: (typeof REVIEW_DECISIONS)[number], comment: string | null, ip: string | null) {
  if (!isManager(ctx)) throw new OpsError(403, 'Only a project manager can review projects.');
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, ctx, id);
    if (isOwner(ctx, p)) throw new OpsError(403, 'You cannot review your own project.');
    if (p.status !== 'UNDER_REVIEW') throw new OpsError(409, 'Only a project under review can be reviewed.');
    if (decision !== 'APPROVED' && !comment) throw new OpsError(400, 'A comment is required unless approving.', { comment: 'Required.' });
    const to = decision === 'CHANGES_REQUESTED' ? 'PROPOSED' : decision;
    const review = await tx.projectReview.create({ data: { projectId: id, reviewerId: ctx.actorId, decision, comment }, select: { id: true, decision: true, comment: true, createdAt: true, reviewer: PERSON } });
    await tx.project.update({ where: { id }, data: { status: to } });
    await tx.projectActivity.create({ data: { projectId: id, actorId: ctx.actorId, action: 'REVIEW', fromStatus: p.status, toStatus: to, note: decision } });
    await audit(tx, ctx.actorId, 'PROJECT_REVIEW', 'Project', id, { decision, to }, ip);
    await notify(tx, ctx.actorId, [p.ownerId], { type: 'SYSTEM', title: `Project review: ${decision.toLowerCase().replace('_', ' ')}`, message: p.title, linkUrl: `/projects/${id}` });
    return review;
  });
}

export async function addMember(db: OpsDb, ctx: ActorContext, id: string, employeeId: string, ip: string | null) {
  if (!isManager(ctx)) throw new OpsError(403, 'Only a project manager can change project members.');
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, ctx, id);
    if (['REJECTED', 'COMPLETED'].includes(p.status)) throw new OpsError(409, 'This project is closed.');
    if (employeeId === p.ownerId) throw new OpsError(409, 'The owner is not added as a member.');
    if (p.memberIds.includes(employeeId)) throw new OpsError(409, 'The employee is already a member.');
    const e = await tx.employee.findUnique({ where: { id: employeeId }, select: { status: true, isDemo: true } });
    if (!e || e.status === 'INACTIVE' || e.isDemo) throw new OpsError(422, 'Only active employees can be project members.', { employeeId: 'Employee is not active.' });
    const row = await tx.projectMember.create({ data: { projectId: id, employeeId, addedById: ctx.actorId }, select: { id: true, createdAt: true, employee: PERSON } });
    await tx.projectActivity.create({ data: { projectId: id, actorId: ctx.actorId, action: 'MEMBER_ADD', subjectEmployeeId: employeeId } });
    await audit(tx, ctx.actorId, 'PROJECT_MEMBER_ADD', 'Project', id, { employeeId }, ip);
    await notify(tx, ctx.actorId, [employeeId], { type: 'SYSTEM', title: 'You were added to a project', message: p.title, linkUrl: `/projects/${id}` });
    return row;
  });
}

export async function removeMember(db: OpsDb, ctx: ActorContext, id: string, employeeId: string, ip: string | null) {
  if (!isManager(ctx)) throw new OpsError(403, 'Only a project manager can change project members.');
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, ctx, id);
    const r = await tx.projectMember.deleteMany({ where: { projectId: id, employeeId } });
    if (r.count !== 1) throw new OpsError(404, 'The employee is not a member of this project.');
    await tx.projectActivity.create({ data: { projectId: id, actorId: ctx.actorId, action: 'MEMBER_REMOVE', subjectEmployeeId: employeeId } });
    await audit(tx, ctx.actorId, 'PROJECT_MEMBER_REMOVE', 'Project', id, { employeeId }, ip);
    await notify(tx, ctx.actorId, [employeeId], { type: 'SYSTEM', title: 'You were removed from a project', message: p.title, linkUrl: null });
    return { projectId: id, employeeId, removed: true };
  });
}

// ===================================== HTTP =====================================

export interface ProjectDeps extends OpsAuthDeps {
  db: OpsDb;
}

const PROJECT_KEYS = ['title', 'description', 'departmentId', 'startDate', 'endDate'];

function projectFields(e: Errors, b: Record<string, unknown>, creating: boolean): Partial<ProjectInput> {
  const L = PROJECT_LIMITS;
  if (b.title === null) e.title = 'title cannot be empty.';
  if (b.description === null) e.description = 'description cannot be empty.';
  const out: Partial<ProjectInput> = {
    title: text(e, b, 'title', { max: L.title, required: creating, min: 3 }) ?? undefined,
    description: text(e, b, 'description', { max: L.description, required: creating }) ?? undefined,
    departmentId: b.departmentId === null ? null : uuidField(e, b, 'departmentId'),
    startDate: b.startDate === null ? null : dateKeyField(e, b, 'startDate'),
    endDate: b.endDate === null ? null : dateKeyField(e, b, 'endDate'),
  };
  if (out.startDate && out.endDate && out.endDate < out.startDate) e.endDate = 'endDate must not be before startDate.';
  return out;
}

/** GET /api/projects — ?status&ownerId&departmentId&page&pageSize. OWN: owned or current member; ORG: all. */
export async function handleListProjects(request: Request, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: PROJECT_STATUSES, ownerId: 'uuid', departmentId: 'uuid' });
  if (!f.ok) return f.response;
  const scope = scopeWhere(g.ctx, PROJECTS_VIEW, PROJECT_SCOPE);
  if (!scope.ok) return fail(scope.status, scope.error);
  const filter: Record<string, unknown> = {};
  if (f.values.status) filter.status = f.values.status;
  if (f.values.ownerId) filter.ownerId = f.values.ownerId;
  if (f.values.departmentId) filter.departmentId = f.values.departmentId;
  const where = andWhere(scope.where, filter);
  const { take, skip, page, pageSize } = pageOf(url);
  try {
    const [rows, total] = await Promise.all([
      deps.db.project.findMany({ where, select: PROJECT_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take, skip }),
      deps.db.project.count({ where }),
    ]);
    return json({ projects: rows, page, pageSize, total });
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/projects — propose (the caller is the owner). */
export async function handleProposeProject(request: Request, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_PROPOSE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, PROJECT_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = projectFields(e, b.body, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await proposeProject(deps.db, g.ctx, input as ProjectInput, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** GET /api/projects/[id] — the project with current members, reviews and activity (visibility as in the list). */
export async function handleGetProject(request: Request, id: string, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const row = await deps.db.project.findUnique({
      where: { id },
      select: { ...PROJECT_SELECT, ownerId: true,
        members: { select: { id: true, createdAt: true, employee: PERSON }, orderBy: { createdAt: 'asc' } },
        reviews: { select: { id: true, decision: true, comment: true, createdAt: true, reviewer: PERSON }, orderBy: { createdAt: 'desc' } },
        activities: { select: { id: true, action: true, fromStatus: true, toStatus: true, note: true, createdAt: true, actor: PERSON, subjectEmployee: PERSON }, orderBy: { createdAt: 'desc' }, take: 100 } },
    });
    if (!row || !canSee(g.ctx, PROJECTS_VIEW, [row.ownerId, ...row.members.map((m) => m.employee.id)])) return fail(404, 'Not found.');
    return json(row);
  } catch (e) {
    return failure(e);
  }
}

/** PATCH /api/projects/[id] — content fields (owner while PROPOSED; ORG manager while open). */
export async function handleUpdateProject(request: Request, id: string, deps: ProjectDeps) {
  const g = await gate(request, deps, [PROJECTS_PROPOSE, PROJECTS_MANAGE], true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, PROJECT_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch = projectFields(e, b.body, false);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updateProject(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/projects/[id]/transition — { to, note? }: submit for review, or a delivery status change. */
export async function handleTransitionProject(request: Request, id: string, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_VIEW, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['to', 'note']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const to = oneOf(e, b.body, 'to', ['UNDER_REVIEW', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED'] as const, true);
  const note = text(e, b.body, 'note', { max: PROJECT_LIMITS.note });
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await transitionProject(deps.db, g.ctx, id, to as string, note ?? null, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/projects/[id]/reviews — { decision, comment? } */
export async function handleReviewProject(request: Request, id: string, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['decision', 'comment']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const decision = oneOf(e, b.body, 'decision', REVIEW_DECISIONS, true);
  const comment = text(e, b.body, 'comment', { max: PROJECT_LIMITS.note });
  if (decision && decision !== 'APPROVED' && (!comment || comment.length < 3)) e.comment = 'A comment is required unless approving.';
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await recordReview(deps.db, g.ctx, id, decision!, comment ?? null, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/projects/[id]/members — { employeeId } */
export async function handleAddMember(request: Request, id: string, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['employeeId']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const employeeId = uuidField(e, b.body, 'employeeId', true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await addMember(deps.db, g.ctx, id, employeeId!, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** DELETE /api/projects/[id]/members/[employeeId] */
export async function handleRemoveMember(request: Request, id: string, employeeId: string, deps: ProjectDeps) {
  const g = await gate(request, deps, PROJECTS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id) || !isUuid(employeeId)) return fail(404, 'Not found.');
  try {
    return json(await removeMember(deps.db, g.ctx, id, employeeId, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

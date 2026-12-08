// Phase 9.1: meetings, participants and action items.
//
//   meetings.view    a meeting is visible when its host or any participant is in the actor's scope (OWN: meetings one
//                    hosts or is invited to; a Director: meetings involving the reporting tree; ORG: all). Department
//                    grants reach meetings hosted from that department. There is no "private" flag in the data model,
//                    so participation is the restriction.
//   meetings.manage  create meetings (the host is always the actor) and manage meetings whose host is within the actor's
//                    meetings.manage scope: edit, status changes, participants, action items. Invitees and action-item
//                    assignees must be ACTIVE and within the actor's meetings.manage scope (conservative: no
//                    organization-wide invitations without an organization-wide permission).
//   Action items:    assigned to the host or a participant; the assignee may update its status; managers may edit it.
//   Not implemented: calendar integration, email delivery, action-item-to-task conversion (route stays locked).
import type { NextResponse } from 'next/server';
import { andWhere, scopeWhere, type ActorContext } from '../authz-core';
import { notify } from './notifications';
import {
  audit, canSee, clientIp, employeeFacts, fail, failure, gate, invalid, isUuid, json, lockRow, numberField, oneOf, OpsError,
  pageOf, queryFilters, readBody, text, timestamp, uuidField,
  type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';

export const MEETING_TYPES = ['FOUNDER_REVIEW', 'DIRECTOR_REVIEW', 'MANAGER_REVIEW', 'ONE_TO_ONE', 'DEPARTMENT_MEETING', 'TASK_REVIEW'] as const;
export const MEETING_STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export const PARTICIPANT_STATUSES = ['INVITED', 'ATTENDED', 'ABSENT', 'EXCUSED'] as const;
export const ACTION_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED'] as const;
export const MEETING_LIMITS = { title: 200, agenda: 5000, notes: 10_000, location: 500, participants: 100, itemTitle: 300 } as const;
const VIEW = 'meetings.view';
const MANAGE = 'meetings.manage';

// ===================================== pure policy =====================================

const MOVES: Record<string, readonly string[]> = { SCHEDULED: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };
export const meetingMayMove = (from: string, to: string) => (MOVES[from] ?? []).includes(to);

export type MeetingFacts = { hostId: string; hostDepartmentId: string | null; participantIds: string[] };
export const canViewMeeting = (ctx: ActorContext, m: MeetingFacts) => canSee(ctx, VIEW, [m.hostId, ...m.participantIds], [m.hostDepartmentId]);
export const canManageMeeting = (ctx: ActorContext, m: MeetingFacts) => canSee(ctx, MANAGE, [m.hostId], [m.hostDepartmentId]);

// ===================================== persistence =====================================

const PERSON = { select: { id: true, employeeId: true, name: true, departmentId: true } } as const;
const ITEM_SELECT = { id: true, meetingId: true, title: true, assignedToId: true, deadline: true, status: true, convertedTaskId: true, createdAt: true, updatedAt: true, assignedTo: PERSON } as const;
const SELECT = {
  id: true, title: true, meetingType: true, agenda: true, scheduledAt: true, durationMinutes: true, locationOrLink: true, hostId: true, status: true,
  notes: true, decisions: true, createdAt: true, updatedAt: true, host: PERSON,
  participants: { select: { employeeId: true, attendanceStatus: true, notes: true, employee: PERSON }, orderBy: { employeeId: 'asc' as const } },
  actionItems: { select: ITEM_SELECT, orderBy: { deadline: 'asc' as const } },
} as const;

async function invitees(tx: OpsTx, ctx: ActorContext, ids: string[], field: string) {
  const facts = await employeeFacts(tx, ids);
  for (const id of ids) {
    const f = facts.get(id);
    if (!f || !canSee(ctx, MANAGE, [f.id], [f.departmentId])) throw new OpsError(404, 'Employee not found.', { [field]: `${id} was not found or is outside your scope.` });
    if (f.status !== 'ACTIVE') throw new OpsError(422, 'Only active employees can take part.', { [field]: `${id} is not active.` });
  }
}

async function lockMeeting(tx: OpsTx, ctx: ActorContext, id: string) {
  if (!(await lockRow(tx, 'Meeting', id))) throw new OpsError(404, 'Not found.');
  const m = await tx.meeting.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, hostId: true, host: { select: { departmentId: true } }, participants: { select: { employeeId: true } } } });
  const facts: MeetingFacts = { hostId: m.hostId, hostDepartmentId: m.host.departmentId, participantIds: m.participants.map((p) => p.employeeId) };
  if (!canViewMeeting(ctx, facts)) throw new OpsError(404, 'Not found.');
  return { status: m.status, facts };
}
async function lockManagedMeeting(tx: OpsTx, ctx: ActorContext, id: string) {
  const m = await lockMeeting(tx, ctx, id);
  if (!canManageMeeting(ctx, m.facts)) throw new OpsError(403, 'You do not have permission to manage this meeting.');
  return m;
}

export type MeetingInput = { title: string; meetingType: string; agenda: string; scheduledAt: Date; durationMinutes?: number; locationOrLink?: string; participantIds: string[] };

export async function createMeeting(db: OpsDb, ctx: ActorContext, input: MeetingInput, ip: string | null) {
  return db.$transaction(async (tx) => {
    const ids = Array.from(new Set(input.participantIds.filter((x) => x !== ctx.actorId)));
    await invitees(tx, ctx, ids, 'participantIds');
    const m = await tx.meeting.create({
      data: { title: input.title, meetingType: input.meetingType, agenda: input.agenda, scheduledAt: input.scheduledAt, hostId: ctx.actorId,
        ...(input.durationMinutes ? { durationMinutes: input.durationMinutes } : {}), ...(input.locationOrLink ? { locationOrLink: input.locationOrLink } : {}),
        participants: { create: ids.map((employeeId) => ({ employeeId })) } },
      select: SELECT,
    });
    await audit(tx, ctx.actorId, 'MEETING_CREATE', 'Meeting', m.id, { participantIds: ids, scheduledAt: input.scheduledAt }, ip);
    await notify(tx, ctx.actorId, ids, { type: 'MEETING', title: 'You were invited to a meeting', message: input.title, linkUrl: `/meetings/${m.id}` });
    return m;
  });
}

export type MeetingPatch = Partial<{ title: string; agenda: string; scheduledAt: Date; durationMinutes: number; locationOrLink: string; notes: string | null; decisions: string | null; status: string }>;

export async function updateMeeting(db: OpsDb, ctx: ActorContext, id: string, patch: MeetingPatch, ip: string | null) {
  return db.$transaction(async (tx) => {
    const m = await lockManagedMeeting(tx, ctx, id);
    if (m.status === 'CANCELLED') throw new OpsError(409, 'A cancelled meeting cannot be changed.');
    const scheduleFields = ['title', 'agenda', 'scheduledAt', 'durationMinutes', 'locationOrLink'] as const;
    if (m.status === 'COMPLETED' && scheduleFields.some((f) => patch[f] !== undefined)) throw new OpsError(409, 'Only notes and decisions can change after a meeting is completed.');
    if (patch.status !== undefined && patch.status !== m.status && !meetingMayMove(m.status, patch.status)) throw new OpsError(409, `A meeting cannot move from ${m.status} to ${patch.status}.`);
    const row = await tx.meeting.update({ where: { id }, data: patch, select: SELECT });
    await audit(tx, ctx.actorId, patch.status === 'CANCELLED' ? 'MEETING_CANCEL' : 'MEETING_UPDATE', 'Meeting', id, { fields: Object.keys(patch).sort(), before: { status: m.status } }, ip);
    return row;
  });
}

export type ParticipantChange = { add: string[]; remove: string[]; attendance: { employeeId: string; attendanceStatus: string }[] };

export async function changeParticipants(db: OpsDb, ctx: ActorContext, id: string, change: ParticipantChange, ip: string | null) {
  return db.$transaction(async (tx) => {
    const m = await lockManagedMeeting(tx, ctx, id);
    if (m.status === 'CANCELLED') throw new OpsError(409, 'A cancelled meeting cannot be changed.');
    const current = new Set(m.facts.participantIds);
    const add = change.add.filter((x) => !current.has(x) && x !== m.facts.hostId);
    await invitees(tx, ctx, add, 'add');
    for (const x of change.remove) if (!current.has(x)) throw new OpsError(404, 'Participant not found.', { remove: `${x} is not a participant.` });
    const open = await tx.meetingActionItem.findFirst({ where: { meetingId: id, assignedToId: { in: change.remove }, status: { not: 'COMPLETED' } }, select: { id: true } });
    if (open) throw new OpsError(409, 'Reassign or complete the open action items of a participant before removing them.');
    for (const a of change.attendance) {
      if (!current.has(a.employeeId) || change.remove.includes(a.employeeId)) throw new OpsError(404, 'Participant not found.', { attendance: `${a.employeeId} is not a participant.` });
    }
    if (add.length) await tx.meetingParticipant.createMany({ data: add.map((employeeId) => ({ meetingId: id, employeeId })) });
    if (change.remove.length) await tx.meetingParticipant.deleteMany({ where: { meetingId: id, employeeId: { in: change.remove } } });
    for (const a of change.attendance) await tx.meetingParticipant.update({ where: { meetingId_employeeId: { meetingId: id, employeeId: a.employeeId } }, data: { attendanceStatus: a.attendanceStatus } });
    await audit(tx, ctx.actorId, 'MEETING_PARTICIPANTS', 'Meeting', id, { added: add, removed: change.remove, attendance: change.attendance }, ip);
    await notify(tx, ctx.actorId, add, { type: 'MEETING', title: 'You were invited to a meeting', message: 'A meeting invitation was added for you.', linkUrl: `/meetings/${id}` });
    return tx.meeting.findUniqueOrThrow({ where: { id }, select: SELECT });
  });
}

export async function addActionItem(db: OpsDb, ctx: ActorContext, meetingId: string, input: { title: string; assignedToId: string; deadline: Date }, ip: string | null) {
  return db.$transaction(async (tx) => {
    const m = await lockManagedMeeting(tx, ctx, meetingId);
    if (m.status === 'CANCELLED') throw new OpsError(409, 'A cancelled meeting cannot be changed.');
    if (input.assignedToId !== m.facts.hostId && !m.facts.participantIds.includes(input.assignedToId)) {
      throw new OpsError(422, 'Action items can be assigned only to the host or a participant.', { assignedToId: 'Not part of this meeting.' });
    }
    await invitees(tx, ctx, [input.assignedToId], 'assignedToId');
    const item = await tx.meetingActionItem.create({ data: { meetingId, ...input }, select: ITEM_SELECT });
    await audit(tx, ctx.actorId, 'MEETING_ACTION_ITEM_CREATE', 'MeetingActionItem', item.id, { meetingId, assignedToId: input.assignedToId }, ip);
    await notify(tx, ctx.actorId, [input.assignedToId], { type: 'MEETING', title: 'Meeting action item assigned', message: input.title, linkUrl: `/meetings/${meetingId}` });
    return item;
  });
}

export async function updateActionItem(db: OpsDb, ctx: ActorContext, itemId: string, patch: Partial<{ status: string; title: string; deadline: Date; assignedToId: string }>, ip: string | null) {
  return db.$transaction(async (tx) => {
    if (!(await lockRow(tx, 'MeetingActionItem', itemId))) throw new OpsError(404, 'Not found.');
    const item = await tx.meetingActionItem.findUniqueOrThrow({ where: { id: itemId }, select: { meetingId: true, assignedToId: true, status: true } });
    const m = await lockMeeting(tx, ctx, item.meetingId);
    const manage = canManageMeeting(ctx, m.facts);
    const managerOnly = patch.title !== undefined || patch.deadline !== undefined || patch.assignedToId !== undefined;
    if (managerOnly && !manage) throw new OpsError(403, 'You do not have permission to manage this meeting.');
    if (!manage && item.assignedToId !== ctx.actorId) throw new OpsError(403, 'Only the assignee or a meeting manager can update this action item.');
    if (patch.assignedToId !== undefined && patch.assignedToId !== item.assignedToId) {
      if (patch.assignedToId !== m.facts.hostId && !m.facts.participantIds.includes(patch.assignedToId)) throw new OpsError(422, 'Action items can be assigned only to the host or a participant.', { assignedToId: 'Not part of this meeting.' });
      await invitees(tx, ctx, [patch.assignedToId], 'assignedToId');
    }
    const row = await tx.meetingActionItem.update({ where: { id: itemId }, data: patch, select: ITEM_SELECT });
    await audit(tx, ctx.actorId, 'MEETING_ACTION_ITEM_UPDATE', 'MeetingActionItem', itemId, { meetingId: item.meetingId, fields: Object.keys(patch).sort(), before: { status: item.status, assignedToId: item.assignedToId } }, ip);
    return row;
  });
}

// ===================================== HTTP =====================================

export interface MeetingDeps extends OpsAuthDeps {
  db: OpsDb;
}
const LIST_SCOPE = { employee: ['hostId', 'participants.some.employeeId'], department: ['host.departmentId'] };

function idList(e: Errors, body: Record<string, unknown>, key: string): string[] {
  const v = body[key];
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MEETING_LIMITS.participants || !v.every(isUuid)) {
    e[key] = `${key} must be a list of at most ${MEETING_LIMITS.participants} employee UUIDs.`;
    return [];
  }
  return Array.from(new Set(v as string[]));
}

/** GET /api/meetings — ?status&meetingType&from&to&page&pageSize. */
export async function handleListMeetings(request: Request, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: MEETING_STATUSES, meetingType: MEETING_TYPES, from: 'date', to: 'date' });
  if (!f.ok) return f.response;
  const scope = scopeWhere(g.ctx, VIEW, LIST_SCOPE);
  if (!scope.ok) return fail(scope.status, scope.error);
  const v = f.values;
  const filter: Record<string, unknown> = {};
  if (v.status) filter.status = v.status;
  if (v.meetingType) filter.meetingType = v.meetingType;
  if (v.from || v.to) filter.scheduledAt = { ...(v.from ? { gte: new Date(`${v.from}T00:00:00+05:30`) } : {}), ...(v.to ? { lt: new Date(new Date(`${v.to}T00:00:00+05:30`).getTime() + 86_400_000) } : {}) };
  const p = pageOf(url);
  try {
    const where = andWhere(scope.where, filter);
    const [items, total] = await Promise.all([
      deps.db.meeting.findMany({ where, select: SELECT, orderBy: [{ scheduledAt: 'desc' }, { id: 'asc' }], take: p.take, skip: p.skip }),
      deps.db.meeting.count({ where }),
    ]);
    return json({ items, page: p.page, pageSize: p.pageSize, total });
  } catch (error) {
    return failure(error);
  }
}

/** GET /api/meetings/[id]. */
export async function handleGetMeeting(request: Request, id: string, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const m = await deps.db.meeting.findUnique({ where: { id }, select: SELECT });
    if (!m || !canViewMeeting(g.ctx, { hostId: m.hostId, hostDepartmentId: m.host.departmentId, participantIds: m.participants.map((p) => p.employeeId) })) return fail(404, 'Not found.');
    return json(m);
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/meetings — { title, meetingType, agenda, scheduledAt, durationMinutes?, locationOrLink?, participantIds? }. */
export async function handleCreateMeeting(request: Request, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['title', 'meetingType', 'agenda', 'scheduledAt', 'durationMinutes', 'locationOrLink', 'participantIds'], 32_768);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = {
    title: text(e, b.body, 'title', { max: MEETING_LIMITS.title, required: true })!,
    meetingType: oneOf(e, b.body, 'meetingType', MEETING_TYPES, true)!,
    agenda: text(e, b.body, 'agenda', { max: MEETING_LIMITS.agenda, required: true })!,
    scheduledAt: timestamp(e, b.body, 'scheduledAt', true)!,
    durationMinutes: numberField(e, b.body, 'durationMinutes', 5, 600, { integer: true }),
    locationOrLink: text(e, b.body, 'locationOrLink', { max: MEETING_LIMITS.location }) || undefined,
    participantIds: idList(e, b.body, 'participantIds'),
  };
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createMeeting(deps.db, g.ctx, input, clientIp(request)), 201);
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/meetings/[id] — { title?, agenda?, scheduledAt?, durationMinutes?, locationOrLink?, notes?, decisions?, status? }. */
export async function handleUpdateMeeting(request: Request, id: string, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['title', 'agenda', 'scheduledAt', 'durationMinutes', 'locationOrLink', 'notes', 'decisions', 'status'], 32_768);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch: MeetingPatch = {};
  const title = text(e, b.body, 'title', { max: MEETING_LIMITS.title, min: 1 });
  if (typeof title === 'string') patch.title = title;
  const agenda = text(e, b.body, 'agenda', { max: MEETING_LIMITS.agenda, min: 1 });
  if (typeof agenda === 'string') patch.agenda = agenda;
  const at = timestamp(e, b.body, 'scheduledAt');
  if (at) patch.scheduledAt = at;
  const dur = numberField(e, b.body, 'durationMinutes', 5, 600, { integer: true });
  if (dur !== undefined) patch.durationMinutes = dur;
  const loc = text(e, b.body, 'locationOrLink', { max: MEETING_LIMITS.location, min: 1 });
  if (typeof loc === 'string') patch.locationOrLink = loc;
  for (const k of ['notes', 'decisions'] as const) {
    const t = text(e, b.body, k, { max: MEETING_LIMITS.notes });
    if (t !== undefined) patch[k] = t || null;
  }
  const status = oneOf(e, b.body, 'status', MEETING_STATUSES);
  if (status) patch.status = status;
  for (const k of ['title', 'agenda', 'scheduledAt', 'locationOrLink', 'status'] as const) if (b.body[k] === null) e[k] = `${k} cannot be empty.`;
  if (!Object.keys(b.body).length) e.body = 'Provide at least one change.';
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json(await updateMeeting(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/meetings/[id]/participants — { add?: uuid[], remove?: uuid[], attendance?: [{ employeeId, attendanceStatus }] }. */
export async function handleChangeParticipants(request: Request, id: string, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['add', 'remove', 'attendance'], 32_768);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const add = idList(e, b.body, 'add');
  const remove = idList(e, b.body, 'remove');
  const att = b.body.attendance;
  let attendance: ParticipantChange['attendance'] = [];
  if (att !== undefined) {
    const good = Array.isArray(att) && att.length <= MEETING_LIMITS.participants && att.every((a) => a && typeof a === 'object' && !Array.isArray(a)
      && Object.keys(a).every((k) => k === 'employeeId' || k === 'attendanceStatus') && isUuid((a as Record<string, unknown>).employeeId)
      && (PARTICIPANT_STATUSES as readonly unknown[]).includes((a as Record<string, unknown>).attendanceStatus));
    if (!good) e.attendance = `attendance must be a list of { employeeId, attendanceStatus: ${PARTICIPANT_STATUSES.join(' | ')} }.`;
    else attendance = att as ParticipantChange['attendance'];
  }
  if (add.some((x) => remove.includes(x))) e.remove = 'An employee cannot be added and removed at once.';
  if (!add.length && !remove.length && !attendance.length && !e.add && !e.remove && !e.attendance) e.body = 'Provide add, remove or attendance.';
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json(await changeParticipants(deps.db, g.ctx, id, { add, remove, attendance }, clientIp(request)));
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/meetings/[id]/action-items — { title, assignedToId, deadline }. */
export async function handleAddActionItem(request: Request, id: string, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['title', 'assignedToId', 'deadline']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const title = text(e, b.body, 'title', { max: MEETING_LIMITS.itemTitle, required: true });
  const assignedToId = uuidField(e, b.body, 'assignedToId', true);
  const deadline = timestamp(e, b.body, 'deadline', true);
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json(await addActionItem(deps.db, g.ctx, id, { title: title!, assignedToId: assignedToId!, deadline: deadline! }, clientIp(request)), 201);
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/meetings/action-items/[id] — assignee: { status }; meeting manager: { status?, title?, deadline?, assignedToId? }. */
export async function handleUpdateActionItem(request: Request, id: string, deps: MeetingDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['status', 'title', 'deadline', 'assignedToId']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch: Partial<{ status: string; title: string; deadline: Date; assignedToId: string }> = {};
  const status = oneOf(e, b.body, 'status', ACTION_STATUSES);
  if (status) patch.status = status;
  const title = text(e, b.body, 'title', { max: MEETING_LIMITS.itemTitle, min: 1 });
  if (typeof title === 'string') patch.title = title;
  const deadline = timestamp(e, b.body, 'deadline');
  if (deadline) patch.deadline = deadline;
  const assignee = uuidField(e, b.body, 'assignedToId');
  if (assignee) patch.assignedToId = assignee;
  for (const k of ['title', 'deadline'] as const) if (b.body[k] === null) e[k] = `${k} cannot be empty.`;
  if (!Object.keys(b.body).length) e.body = 'Provide at least one change.';
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json(await updateActionItem(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (error) {
    return failure(error);
  }
}

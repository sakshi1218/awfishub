// Wave A, A3: internal media items and podcasts, with a separated publication step.
// Catalogue: media.view (EMPLOYEE ORG, ADMIN ORG, MEDIA ORG, FOUNDER ORG), media.manage (MEDIA OWN, FOUNDER ORG),
// media.publish (ADMIN ORG, FOUNDER ORG). MEDIA is a system-assigned role (owner-run procedure only).
//   Visibility: every media.view holder sees PUBLISHED content only. A media.manage holder also sees their own items in any
//     status (ORG: everything). A media.publish holder also sees SUBMITTED (the review queue) and ARCHIVED content. Drafts
//     of others are never visible to publishers. Invisible content is 404.
//   Authoring: the author/host is ALWAYS the verified caller and never changes; content is edited only before submission
//     (the author) or before publication (an ORG manager). Request bodies cannot carry authorId, hostId, publishedById,
//     publishedAt or status (allow-lists); status changes only through /transition.
//   Publication: SUBMITTED -> PUBLISHED by an ORG holder of media.publish who is NOT the author/host. publishedById is set
//     to the verified caller and publishedAt to now, once; the database refuses every other way (awfishub_media_guard).
import type { Prisma } from '@prisma/client';
import { andWhere, hasPermission, holdsAtOrg, type ActorContext } from '../authz-core';
import {
  audit, canSee, clientIp, fail, failure, gate, invalid, isUuid, json, lockRow, oneOf, OpsError, pageOf, queryFilters, readBody,
  text, timestamp, PERSON, type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';
import { notify } from './notifications';

export const MEDIA_VIEW = 'media.view';
export const MEDIA_MANAGE = 'media.manage';
export const MEDIA_PUBLISH = 'media.publish';
export const MEDIA_TYPES = ['ARTICLE', 'VIDEO', 'IMAGE', 'ANNOUNCEMENT', 'OTHER'] as const;
export const MEDIA_STATUSES = ['DRAFT', 'SUBMITTED', 'PUBLISHED', 'ARCHIVED'] as const;
export const PODCAST_STATUSES = ['SCHEDULED', 'RECORDED', 'SUBMITTED', 'PUBLISHED', 'CANCELLED'] as const;
export const MEDIA_LIMITS = { title: 200, summary: 1000, body: 50000, url: 500, description: 5000 } as const;
/** Fields a request may never set on media or podcasts (asserted by tests; the allow-lists below exclude them). */
export const MEDIA_FORBIDDEN_FIELDS = ['authorId', 'hostId', 'publishedById', 'publishedAt', 'status', 'submittedAt', 'archivedAt', 'id'] as const;

type Kind = 'media' | 'podcast';
const CREATOR: Record<Kind, 'authorId' | 'hostId'> = { media: 'authorId', podcast: 'hostId' };

/** Statuses visible to the caller beyond their own work (null: everything). */
function visibleStatuses(ctx: ActorContext, kind: Kind): string[] | null {
  if (holdsAtOrg(ctx, MEDIA_MANAGE)) return null;
  const s = new Set<string>();
  if (hasPermission(ctx, MEDIA_VIEW)) s.add('PUBLISHED');
  if (holdsAtOrg(ctx, MEDIA_PUBLISH)) {
    s.add('SUBMITTED');
    s.add('PUBLISHED');
    if (kind === 'media') s.add('ARCHIVED');
  }
  return Array.from(s).sort();
}

/** The list filter for the caller: visible statuses OR (own work, for media.manage holders). */
export function visibilityWhere(ctx: ActorContext, kind: Kind): Record<string, unknown> {
  const statuses = visibleStatuses(ctx, kind);
  if (statuses === null) return {};
  const clauses: Record<string, unknown>[] = [];
  if (statuses.length) clauses.push({ status: { in: statuses } });
  if (hasPermission(ctx, MEDIA_MANAGE)) clauses.push({ [CREATOR[kind]]: ctx.actorId });
  if (!clauses.length) return { id: { in: [] } };
  return clauses.length === 1 ? clauses[0] : { OR: clauses };
}

export function canView(ctx: ActorContext, kind: Kind, row: { status: string; creatorId: string }): boolean {
  const statuses = visibleStatuses(ctx, kind);
  if (statuses === null || statuses.includes(row.status)) return true;
  return row.creatorId === ctx.actorId && canSee(ctx, MEDIA_MANAGE, [row.creatorId]);
}

/** May the caller work on (edit / submit / cancel) this item as its creator or an ORG manager? */
const canManage = (ctx: ActorContext, creatorId: string) => canSee(ctx, MEDIA_MANAGE, [creatorId]);

const ITEM_SELECT = {
  id: true, title: true, type: true, summary: true, body: true, url: true, status: true, submittedAt: true, publishedAt: true,
  archivedAt: true, createdAt: true, updatedAt: true, author: PERSON, publishedBy: PERSON,
} as const;
const PODCAST_SELECT = {
  id: true, title: true, description: true, status: true, scheduledAt: true, recordingUrl: true, recordedAt: true, submittedAt: true,
  publishedAt: true, cancelledAt: true, createdAt: true, updatedAt: true, host: PERSON, publishedBy: PERSON,
} as const;

async function lockItem(tx: OpsTx, ctx: ActorContext, id: string) {
  if (!(await lockRow(tx, 'MediaItem', id))) throw new OpsError(404, 'Not found.');
  const r = await tx.mediaItem.findUniqueOrThrow({ where: { id }, select: { id: true, authorId: true, status: true, title: true, type: true, url: true } });
  if (!canView(ctx, 'media', { status: r.status, creatorId: r.authorId })) throw new OpsError(404, 'Not found.');
  return r;
}

async function lockPodcast(tx: OpsTx, ctx: ActorContext, id: string) {
  if (!(await lockRow(tx, 'Podcast', id))) throw new OpsError(404, 'Not found.');
  const r = await tx.podcast.findUniqueOrThrow({ where: { id }, select: { id: true, hostId: true, status: true, title: true } });
  if (!canView(ctx, 'podcast', { status: r.status, creatorId: r.hostId })) throw new OpsError(404, 'Not found.');
  return r;
}

// ------------------------------------- media items -------------------------------------

export type ItemInput = { title: string; type: string; summary?: string | null; body: string; url?: string | null };

export async function createItem(db: OpsDb, ctx: ActorContext, input: ItemInput, ip: string | null) {
  if (!hasPermission(ctx, MEDIA_MANAGE)) throw new OpsError(403, 'You do not have permission to perform this action.');
  return db.$transaction(async (tx) => {
    const row = await tx.mediaItem.create({
      data: { title: input.title, type: input.type, summary: input.summary ?? null, body: input.body, url: input.url ?? null, authorId: ctx.actorId, status: 'DRAFT' },
      select: ITEM_SELECT,
    });
    await audit(tx, ctx.actorId, 'MEDIA_CREATE', 'MediaItem', row.id, { type: row.type }, ip);
    return row;
  });
}

export async function updateItem(db: OpsDb, ctx: ActorContext, id: string, patch: Partial<ItemInput>, ip: string | null) {
  return db.$transaction(async (tx) => {
    const r = await lockItem(tx, ctx, id);
    const authorEdit = r.authorId === ctx.actorId && r.status === 'DRAFT' && canManage(ctx, r.authorId);
    const managerEdit = holdsAtOrg(ctx, MEDIA_MANAGE) && (r.status === 'DRAFT' || r.status === 'SUBMITTED');
    if (!authorEdit && !managerEdit) throw new OpsError(r.status === 'PUBLISHED' || r.status === 'ARCHIVED' ? 409 : 403, r.status === 'PUBLISHED' || r.status === 'ARCHIVED' ? 'Published content cannot be edited.' : 'You cannot edit this item.');
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const finalType = (patch.type as string | undefined) ?? r.type;
    const finalUrl = (patch.url as string | null | undefined) ?? r.url;
    if (finalType === 'VIDEO' && (!finalUrl || !isHttpsUrl(finalUrl))) throw new OpsError(400, 'Video media requires a valid HTTPS URL.', { url: 'A valid HTTPS URL is required for video media.' });
    if (!Object.keys(data).length) return tx.mediaItem.findUniqueOrThrow({ where: { id }, select: ITEM_SELECT });
    const row = await tx.mediaItem.update({ where: { id }, data, select: ITEM_SELECT });
    await audit(tx, ctx.actorId, 'MEDIA_UPDATE', 'MediaItem', id, { fields: Object.keys(data).sort() }, ip);
    return row;
  });
}

export const ITEM_TRANSITIONS = ['SUBMITTED', 'DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

export async function transitionItem(db: OpsDb, ctx: ActorContext, id: string, to: (typeof ITEM_TRANSITIONS)[number], ip: string | null) {
  return db.$transaction(async (tx) => {
    const r = await lockItem(tx, ctx, id);
    const now = new Date();
    let data: Prisma.MediaItemUpdateInput;
    const publisher = holdsAtOrg(ctx, MEDIA_PUBLISH);
    if (r.status === 'DRAFT' && to === 'SUBMITTED') {
      if (!canManage(ctx, r.authorId)) throw new OpsError(403, 'Only the author or a media manager can submit this item.');
      data = { status: 'SUBMITTED', submittedAt: now };
    } else if (r.status === 'SUBMITTED' && to === 'DRAFT') {
      if (!canManage(ctx, r.authorId) && !publisher) throw new OpsError(403, 'You cannot return this item to draft.');
      data = { status: 'DRAFT', submittedAt: null };
    } else if (r.status === 'SUBMITTED' && to === 'PUBLISHED') {
      if (!publisher) throw new OpsError(403, 'Only a publisher can publish media.');
      if (r.authorId === ctx.actorId) throw new OpsError(403, 'You cannot publish your own work.');
      // The publisher is the verified caller; never taken from the request.
      data = { status: 'PUBLISHED', publishedAt: now, publishedBy: { connect: { id: ctx.actorId } } };
    } else if (r.status === 'PUBLISHED' && to === 'ARCHIVED') {
      if (!publisher && !holdsAtOrg(ctx, MEDIA_MANAGE)) throw new OpsError(403, 'Only a publisher or media manager can archive media.');
      data = { status: 'ARCHIVED', archivedAt: now };
    } else {
      throw new OpsError(409, `An item cannot change from ${r.status} to ${to}.`);
    }
    const row = await tx.mediaItem.update({ where: { id }, data, select: ITEM_SELECT });
    await audit(tx, ctx.actorId, `MEDIA_${to}`, 'MediaItem', id, { from: r.status, to }, ip);
    if (to === 'PUBLISHED' || (to === 'DRAFT' && r.authorId !== ctx.actorId)) {
      await notify(tx, ctx.actorId, [r.authorId], { type: 'SYSTEM', title: to === 'PUBLISHED' ? 'Your media item was published' : 'Your media item was returned to draft', message: r.title, linkUrl: `/media/${id}` });
    }
    return row;
  });
}

// ------------------------------------- podcasts -------------------------------------

export type PodcastInput = { title: string; description?: string | null; scheduledAt?: Date | null; recordingUrl?: string | null };

export async function createPodcast(db: OpsDb, ctx: ActorContext, input: PodcastInput, ip: string | null) {
  if (!hasPermission(ctx, MEDIA_MANAGE)) throw new OpsError(403, 'You do not have permission to perform this action.');
  return db.$transaction(async (tx) => {
    const row = await tx.podcast.create({
      data: { title: input.title, description: input.description ?? null, scheduledAt: input.scheduledAt ?? null, recordingUrl: input.recordingUrl ?? null, hostId: ctx.actorId, status: 'SCHEDULED' },
      select: PODCAST_SELECT,
    });
    await audit(tx, ctx.actorId, 'PODCAST_CREATE', 'Podcast', row.id, {}, ip);
    return row;
  });
}

export async function updatePodcast(db: OpsDb, ctx: ActorContext, id: string, patch: Partial<PodcastInput>, ip: string | null) {
  return db.$transaction(async (tx) => {
    const r = await lockPodcast(tx, ctx, id);
    const open = ['SCHEDULED', 'RECORDED'].includes(r.status);
    const hostEdit = r.hostId === ctx.actorId && open && canManage(ctx, r.hostId);
    const managerEdit = holdsAtOrg(ctx, MEDIA_MANAGE) && (open || r.status === 'SUBMITTED');
    if (!hostEdit && !managerEdit) throw new OpsError(r.status === 'PUBLISHED' || r.status === 'CANCELLED' ? 409 : 403, r.status === 'PUBLISHED' || r.status === 'CANCELLED' ? 'This podcast can no longer be edited.' : 'You cannot edit this podcast.');
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (!Object.keys(data).length) return tx.podcast.findUniqueOrThrow({ where: { id }, select: PODCAST_SELECT });
    const row = await tx.podcast.update({ where: { id }, data, select: PODCAST_SELECT });
    await audit(tx, ctx.actorId, 'PODCAST_UPDATE', 'Podcast', id, { fields: Object.keys(data).sort() }, ip);
    return row;
  });
}

export const PODCAST_TRANSITIONS = ['RECORDED', 'SUBMITTED', 'PUBLISHED', 'CANCELLED'] as const;

export async function transitionPodcast(db: OpsDb, ctx: ActorContext, id: string, to: (typeof PODCAST_TRANSITIONS)[number], ip: string | null) {
  return db.$transaction(async (tx) => {
    const r = await lockPodcast(tx, ctx, id);
    const now = new Date();
    const publisher = holdsAtOrg(ctx, MEDIA_PUBLISH);
    let data: Prisma.PodcastUpdateInput;
    if (r.status === 'SCHEDULED' && to === 'RECORDED') {
      if (!canManage(ctx, r.hostId)) throw new OpsError(403, 'Only the host or a media manager can mark this podcast recorded.');
      data = { status: 'RECORDED', recordedAt: now };
    } else if ((r.status === 'SCHEDULED' || r.status === 'RECORDED') && to === 'CANCELLED') {
      if (!canManage(ctx, r.hostId)) throw new OpsError(403, 'Only the host or a media manager can cancel this podcast.');
      data = { status: 'CANCELLED', cancelledAt: now };
    } else if (r.status === 'RECORDED' && to === 'SUBMITTED') {
      if (!canManage(ctx, r.hostId)) throw new OpsError(403, 'Only the host or a media manager can submit this podcast.');
      data = { status: 'SUBMITTED', submittedAt: now };
    } else if (r.status === 'SUBMITTED' && to === 'RECORDED') {
      if (!canManage(ctx, r.hostId) && !publisher) throw new OpsError(403, 'You cannot return this podcast.');
      data = { status: 'RECORDED', submittedAt: null };
    } else if (r.status === 'SUBMITTED' && to === 'PUBLISHED') {
      if (!publisher) throw new OpsError(403, 'Only a publisher can publish podcasts.');
      if (r.hostId === ctx.actorId) throw new OpsError(403, 'You cannot publish your own podcast.');
      data = { status: 'PUBLISHED', publishedAt: now, publishedBy: { connect: { id: ctx.actorId } } };
    } else {
      throw new OpsError(409, `A podcast cannot change from ${r.status} to ${to}.`);
    }
    const row = await tx.podcast.update({ where: { id }, data, select: PODCAST_SELECT });
    await audit(tx, ctx.actorId, `PODCAST_${to}`, 'Podcast', id, { from: r.status, to }, ip);
    if (to === 'PUBLISHED') await notify(tx, ctx.actorId, [r.hostId], { type: 'SYSTEM', title: 'Your podcast was published', message: r.title, linkUrl: `/podcasts/${id}` });
    return row;
  });
}

// ===================================== HTTP =====================================

export interface MediaDeps extends OpsAuthDeps {
  db: OpsDb;
}

const ITEM_KEYS = ['title', 'type', 'summary', 'body', 'url'];
const PODCAST_KEYS = ['title', 'description', 'scheduledAt', 'recordingUrl'];
export function isHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !!parsed.hostname;
  } catch {
    return false;
  }
}

function itemFields(e: Errors, b: Record<string, unknown>, creating: boolean): Partial<ItemInput> {
  const L = MEDIA_LIMITS;
  for (const k of ['title', 'type', 'body']) if (b[k] === null) e[k] = `${k} cannot be empty.`;
  const out: Partial<ItemInput> = {
    title: text(e, b, 'title', { max: L.title, required: creating, min: 3 }) ?? undefined,
    type: oneOf(e, b, 'type', MEDIA_TYPES, creating),
    summary: text(e, b, 'summary', { max: L.summary }),
    body: text(e, b, 'body', { max: L.body, required: creating }) ?? undefined,
    url: text(e, b, 'url', { max: L.url }),
  };
  if (out.url && !isHttpsUrl(out.url)) e.url = 'url must be a valid https:// link.';
  if (out.type === 'VIDEO' && (!out.url || !isHttpsUrl(out.url))) e.url = 'A valid HTTPS URL is required for video media.';
  return out;
}

function podcastFields(e: Errors, b: Record<string, unknown>, creating: boolean): Partial<PodcastInput> {
  const L = MEDIA_LIMITS;
  if (b.title === null) e.title = 'title cannot be empty.';
  const out: Partial<PodcastInput> = {
    title: text(e, b, 'title', { max: L.title, required: creating, min: 3 }) ?? undefined,
    description: text(e, b, 'description', { max: L.description }),
    scheduledAt: timestamp(e, b, 'scheduledAt'),
    recordingUrl: text(e, b, 'recordingUrl', { max: L.url }),
  };
  if (out.recordingUrl && !isHttpsUrl(out.recordingUrl)) e.recordingUrl = 'recordingUrl must be a valid https:// link.';
  return out;
}

/** GET /api/media — ?status&type&page&pageSize */
export async function handleListMedia(request: Request, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: MEDIA_STATUSES, type: MEDIA_TYPES });
  if (!f.ok) return f.response;
  const where = andWhere(visibilityWhere(g.ctx, 'media'), { ...(f.values.status ? { status: f.values.status } : {}), ...(f.values.type ? { type: f.values.type } : {}) });
  const { take, skip, page, pageSize } = pageOf(url);
  try {
    const [rows, total] = await Promise.all([
      deps.db.mediaItem.findMany({ where, select: ITEM_SELECT, orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }, { id: 'desc' }], take, skip }),
      deps.db.mediaItem.count({ where }),
    ]);
    return json({ items: rows, page, pageSize, total });
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/media — the caller is the author; created as DRAFT. */
export async function handleCreateMedia(request: Request, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ITEM_KEYS, 65_536);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = itemFields(e, b.body, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createItem(deps.db, g.ctx, input as ItemInput, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** GET /api/media/[id] */
export async function handleGetMedia(request: Request, id: string, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const row = await deps.db.mediaItem.findUnique({ where: { id }, select: ITEM_SELECT });
    return row && canView(g.ctx, 'media', { status: row.status, creatorId: row.author.id }) ? json(row) : fail(404, 'Not found.');
  } catch (e) {
    return failure(e);
  }
}

/** PATCH /api/media/[id] — content only (title, type, summary, body, url). */
export async function handleUpdateMedia(request: Request, id: string, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ITEM_KEYS, 65_536);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch = itemFields(e, b.body, false);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updateItem(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/media/[id]/transition — { to: SUBMITTED | DRAFT | PUBLISHED | ARCHIVED } */
export async function handleTransitionMedia(request: Request, id: string, deps: MediaDeps) {
  const g = await gate(request, deps, [MEDIA_MANAGE, MEDIA_PUBLISH], true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['to']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const to = oneOf(e, b.body, 'to', ITEM_TRANSITIONS, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await transitionItem(deps.db, g.ctx, id, to!, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** GET /api/podcasts — ?status&page&pageSize */
export async function handleListPodcasts(request: Request, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: PODCAST_STATUSES });
  if (!f.ok) return f.response;
  const where = andWhere(visibilityWhere(g.ctx, 'podcast'), f.values.status ? { status: f.values.status } : {});
  const { take, skip, page, pageSize } = pageOf(url);
  try {
    const [rows, total] = await Promise.all([
      deps.db.podcast.findMany({ where, select: PODCAST_SELECT, orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }, { id: 'desc' }], take, skip }),
      deps.db.podcast.count({ where }),
    ]);
    return json({ podcasts: rows, page, pageSize, total });
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/podcasts — the caller is the host; created as SCHEDULED. */
export async function handleCreatePodcast(request: Request, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, PODCAST_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = podcastFields(e, b.body, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createPodcast(deps.db, g.ctx, input as PodcastInput, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** GET /api/podcasts/[id] */
export async function handleGetPodcast(request: Request, id: string, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const row = await deps.db.podcast.findUnique({ where: { id }, select: PODCAST_SELECT });
    return row && canView(g.ctx, 'podcast', { status: row.status, creatorId: row.host.id }) ? json(row) : fail(404, 'Not found.');
  } catch (e) {
    return failure(e);
  }
}

/** PATCH /api/podcasts/[id] — title, description, scheduledAt, recordingUrl. */
export async function handleUpdatePodcast(request: Request, id: string, deps: MediaDeps) {
  const g = await gate(request, deps, MEDIA_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, PODCAST_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch = podcastFields(e, b.body, false);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updatePodcast(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/podcasts/[id]/transition — { to: RECORDED | SUBMITTED | PUBLISHED | CANCELLED } */
export async function handleTransitionPodcast(request: Request, id: string, deps: MediaDeps) {
  const g = await gate(request, deps, [MEDIA_MANAGE, MEDIA_PUBLISH], true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['to']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const to = oneOf(e, b.body, 'to', PODCAST_TRANSITIONS, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await transitionPodcast(deps.db, g.ctx, id, to!, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

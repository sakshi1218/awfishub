// Wave A, A1: asset register, categories, custody (assign / return / transfer) and status (repair, retirement, loss).
// Catalogue: assets.manage (ADMIN ORG, FOUNDER ORG) and assets.view_own (EMPLOYEE OWN, ADMIN OWN, FOUNDER ORG).
//   Every change requires assets.manage held at ORG (the register is organization-wide; no narrower manager exists).
//   assets.view_own shows only assets CURRENTLY assigned to the caller (employee custody only); department custody is
//   intentionally not visible to department members. Never expose history to employees.
//   other holders or unassigned stock. Custody and status history is append-only (database triggers) and every change is
//   audited. The actor is always the verified session employee; request bodies cannot name actors, holders' history or
//   status directly (allow-lists below), and status/holder change only through the custody and status operations.
import { andWhere, holdsAtOrg, scopeWhere, type ActorContext } from '../authz-core';
import type { Prisma } from '@prisma/client';
import {
  audit, clientIp, dateKeyField, fail, failure, gate, invalid, isUuid, json, lockRow, oneOf, OpsError, pageOf, queryFilters,
  readBody, text, uuidField, PERSON, type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';
import { notify } from './notifications';

export const ASSETS_MANAGE = 'assets.manage';
export const ASSETS_VIEW_OWN = 'assets.view_own';
export const ASSET_STATUSES = ['AVAILABLE', 'ASSIGNED', 'IN_REPAIR', 'RETIRED', 'LOST'] as const;
export const CUSTODY_ACTIONS = ['ASSIGN', 'RETURN', 'TRANSFER'] as const;
/** Status changes through POST /status. ASSIGNED is reached and left only through custody. RETIRED is final. */
export const STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  AVAILABLE: ['IN_REPAIR', 'RETIRED', 'LOST'],
  IN_REPAIR: ['AVAILABLE', 'RETIRED', 'LOST'],
  LOST: ['AVAILABLE', 'RETIRED'],
  ASSIGNED: [],
  RETIRED: [],
};
export const ASSET_LIMITS = { tag: 64, name: 200, serial: 120, notes: 5000, note: 2000, category: 120, description: 1000 } as const;

const ASSET_SELECT = {
  id: true, assetTag: true, name: true, serialNumber: true, status: true, purchaseDate: true, notes: true, createdAt: true, updatedAt: true,
  category: { select: { id: true, name: true } }, assignedTo: PERSON, assignedDepartment: { select: { id: true, name: true } },
} as const;
/** What a holder sees of their own asset (no internal notes). */
const OWN_ASSET_SELECT = { id: true, assetTag: true, name: true, serialNumber: true, status: true, category: { select: { id: true, name: true } } } as const;

function requireManager(ctx: ActorContext) {
  if (!holdsAtOrg(ctx, ASSETS_MANAGE)) throw new OpsError(403, 'You do not have permission to perform this action.');
}

async function lockAsset(tx: OpsTx, id: string) {
  if (!(await lockRow(tx, 'Asset', id))) throw new OpsError(404, 'Not found.');
  // The generated Prisma client is refreshed by the migration workflow; keep this source compatible with the
  // pre-A-FIX generated client that may still exist in a developer's node_modules.
  const row = await tx.asset.findUniqueOrThrow({ where: { id }, select: { id: true, assetTag: true, name: true, status: true, assignedToId: true, assignedDepartmentId: true } as unknown as Prisma.AssetSelect });
  return row as unknown as { id: string; assetTag: string; name: string; status: string; assignedToId: string | null; assignedDepartmentId: string | null };
}

async function assertHolder(tx: OpsTx, employeeId: string) {
  const e = await tx.employee.findUnique({ where: { id: employeeId }, select: { id: true, status: true, isDemo: true } });
  if (!e || e.status === 'INACTIVE' || e.isDemo) throw new OpsError(422, 'Assets can be assigned only to active employees.', { employeeId: 'Employee is not active.' });
}

async function assertDepartment(tx: OpsTx, departmentId: string) {
  const d = await tx.department.findUnique({ where: { id: departmentId }, select: { id: true, isActive: true } });
  if (!d || !d.isActive) throw new OpsError(422, 'Assets can be assigned only to active departments.', { departmentId: 'Department is not active.' });
}

const asDate = (key: string | undefined | null) => (key ? new Date(`${key}T00:00:00Z`) : key === null ? null : undefined);

// ------------------------------------- services -------------------------------------

export type AssetInput = { assetTag: string; name: string; categoryId: string; serialNumber?: string | null; purchaseDate?: string | null; notes?: string | null };

export async function createAsset(db: OpsDb, ctx: ActorContext, input: AssetInput, ip: string | null) {
  requireManager(ctx);
  return db.$transaction(async (tx) => {
    const cat = await tx.assetCategory.findUnique({ where: { id: input.categoryId }, select: { id: true, isActive: true } });
    if (!cat || !cat.isActive) throw new OpsError(422, 'Choose an active category.', { categoryId: 'Not an active category.' });
    const row = await tx.asset.create({
      data: { assetTag: input.assetTag, name: input.name, categoryId: input.categoryId, serialNumber: input.serialNumber ?? null,
        purchaseDate: asDate(input.purchaseDate) ?? null, notes: input.notes ?? null, status: 'AVAILABLE' },
      select: ASSET_SELECT,
    });
    await audit(tx, ctx.actorId, 'ASSET_CREATE', 'Asset', row.id, { assetTag: row.assetTag, categoryId: input.categoryId }, ip);
    return row;
  });
}

export type AssetPatch = Partial<Omit<AssetInput, 'assetTag'>> & { assetTag?: string };

export async function updateAsset(db: OpsDb, ctx: ActorContext, id: string, patch: AssetPatch, ip: string | null) {
  requireManager(ctx);
  return db.$transaction(async (tx) => {
    await lockAsset(tx, id);
    const data: Record<string, unknown> = {};
    for (const k of ['assetTag', 'name', 'serialNumber', 'notes'] as const) if (patch[k] !== undefined) data[k] = patch[k];
    if (patch.purchaseDate !== undefined) data.purchaseDate = asDate(patch.purchaseDate);
    if (patch.categoryId !== undefined) {
      const cat = await tx.assetCategory.findUnique({ where: { id: patch.categoryId }, select: { isActive: true } });
      if (!cat || !cat.isActive) throw new OpsError(422, 'Choose an active category.', { categoryId: 'Not an active category.' });
      data.categoryId = patch.categoryId;
    }
    if (!Object.keys(data).length) return tx.asset.findUniqueOrThrow({ where: { id }, select: ASSET_SELECT });
    const row = await tx.asset.update({ where: { id }, data, select: ASSET_SELECT });
    await audit(tx, ctx.actorId, 'ASSET_UPDATE', 'Asset', id, { fields: Object.keys(data).sort() }, ip);
    return row;
  });
}

export type CustodyInput = { action: (typeof CUSTODY_ACTIONS)[number]; employeeId?: string; departmentId?: string; note?: string | null };

export function custodyTargetError(action: (typeof CUSTODY_ACTIONS)[number], employeeId?: string, departmentId?: string): string | null {
  if (employeeId && departmentId) return 'Choose an employee or department, not both.';
  if (action === 'RETURN') return employeeId || departmentId ? 'A return must not name a new custodian.' : null;
  return employeeId || departmentId ? null : 'An employee or department is required.';
}

export async function changeCustody(db: OpsDb, ctx: ActorContext, id: string, input: CustodyInput, ip: string | null) {
  requireManager(ctx);
  return db.$transaction(async (tx) => {
    const a = await lockAsset(tx, id);
    let fromEmployeeId: string | null = null;
    let fromDepartmentId: string | null = null;
    let toEmployeeId: string | null = null;
    let toDepartmentId: string | null = null;
    const hasEmployee = !!input.employeeId;
    const hasDepartment = !!input.departmentId;
    if (hasEmployee && hasDepartment) throw new OpsError(400, 'Choose an employee or department, not both.');
    if (input.action === 'ASSIGN') {
      if (a.status !== 'AVAILABLE') throw new OpsError(409, 'Only an available asset can be assigned.');
      if (!hasEmployee && !hasDepartment) throw new OpsError(400, 'An employee or department is required.');
      toEmployeeId = input.employeeId ?? null;
      toDepartmentId = input.departmentId ?? null;
    } else if (input.action === 'RETURN') {
      if (hasEmployee || hasDepartment) throw new OpsError(400, 'A return must not name a new custodian.');
      if (a.status !== 'ASSIGNED' || (!a.assignedToId && !a.assignedDepartmentId)) throw new OpsError(409, 'Only an assigned asset can be returned.');
      fromEmployeeId = a.assignedToId;
      fromDepartmentId = a.assignedDepartmentId;
    } else {
      if (a.status !== 'ASSIGNED' || (!a.assignedToId && !a.assignedDepartmentId)) throw new OpsError(409, 'Only an assigned asset can be transferred.');
      if (!hasEmployee && !hasDepartment) throw new OpsError(400, 'An employee or department is required.');
      fromEmployeeId = a.assignedToId;
      fromDepartmentId = a.assignedDepartmentId;
      toEmployeeId = input.employeeId ?? null;
      toDepartmentId = input.departmentId ?? null;
      if ((toEmployeeId !== null && toEmployeeId === fromEmployeeId) || (toDepartmentId !== null && toDepartmentId === fromDepartmentId)) throw new OpsError(409, 'The asset is already with this custodian.');
    }
    if (toEmployeeId) await assertHolder(tx, toEmployeeId);
    if (toDepartmentId) await assertDepartment(tx, toDepartmentId);
    await tx.assetAssignment.create({ data: { assetId: id, action: input.action, fromEmployeeId, fromDepartmentId, toEmployeeId, toDepartmentId, actorId: ctx.actorId, note: input.note ?? null } as unknown as Prisma.AssetAssignmentCreateInput });
    const row = await tx.asset.update({ where: { id }, data: { status: toEmployeeId || toDepartmentId ? 'ASSIGNED' : 'AVAILABLE', assignedToId: toEmployeeId, assignedDepartmentId: toDepartmentId } as unknown as Prisma.AssetUpdateInput, select: ASSET_SELECT });
    await audit(tx, ctx.actorId, `ASSET_${input.action}`, 'Asset', id, { fromEmployeeId, fromDepartmentId, toEmployeeId, toDepartmentId }, ip);
    if (toEmployeeId) await notify(tx, ctx.actorId, [toEmployeeId], { type: 'SYSTEM', title: 'An asset was assigned to you', message: `${a.assetTag} ${a.name}`, linkUrl: '/assets' });
    if (fromEmployeeId) await notify(tx, ctx.actorId, [fromEmployeeId], { type: 'SYSTEM', title: 'An asset was returned from you', message: `${a.assetTag} ${a.name}`, linkUrl: '/assets' });
    return row;
  });
}

export async function changeStatus(db: OpsDb, ctx: ActorContext, id: string, toStatus: string, note: string, ip: string | null) {
  requireManager(ctx);
  return db.$transaction(async (tx) => {
    const a = await lockAsset(tx, id);
    if (a.status === toStatus) throw new OpsError(409, 'The asset already has this status.');
    if (!(STATUS_TRANSITIONS[a.status] ?? []).includes(toStatus)) {
      throw new OpsError(409, a.status === 'ASSIGNED' ? 'Return the asset before changing its status.' : `An asset cannot change from ${a.status} to ${toStatus}.`);
    }
    await tx.assetMaintenance.create({ data: { assetId: id, fromStatus: a.status, toStatus, actorId: ctx.actorId, note } });
    const row = await tx.asset.update({ where: { id }, data: { status: toStatus }, select: ASSET_SELECT });
    await audit(tx, ctx.actorId, 'ASSET_STATUS', 'Asset', id, { from: a.status, to: toStatus }, ip);
    return row;
  });
}

export async function createCategory(db: OpsDb, ctx: ActorContext, input: { name: string; description?: string | null }, ip: string | null) {
  requireManager(ctx);
  return db.$transaction(async (tx) => {
    const row = await tx.assetCategory.create({ data: { name: input.name, description: input.description ?? null }, select: { id: true, name: true, description: true, isActive: true } });
    await audit(tx, ctx.actorId, 'ASSET_CATEGORY_CREATE', 'AssetCategory', row.id, { name: row.name }, ip);
    return row;
  });
}

export async function updateCategory(db: OpsDb, ctx: ActorContext, id: string, patch: { name?: string; description?: string | null; isActive?: boolean }, ip: string | null) {
  requireManager(ctx);
  return db.$transaction(async (tx) => {
    if (!(await lockRow(tx, 'AssetCategory', id))) throw new OpsError(404, 'Not found.');
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const select = { id: true, name: true, description: true, isActive: true } as const;
    if (!Object.keys(data).length) return tx.assetCategory.findUniqueOrThrow({ where: { id }, select });
    const row = await tx.assetCategory.update({ where: { id }, data, select });
    await audit(tx, ctx.actorId, 'ASSET_CATEGORY_UPDATE', 'AssetCategory', id, { fields: Object.keys(data).sort() }, ip);
    return row;
  });
}

// ===================================== HTTP =====================================

export interface AssetDeps extends OpsAuthDeps {
  db: OpsDb;
}

const ASSET_KEYS = ['assetTag', 'name', 'categoryId', 'serialNumber', 'purchaseDate', 'notes'];

function assetFields(e: Errors, b: Record<string, unknown>, creating: boolean): AssetPatch {
  const L = ASSET_LIMITS;
  if (b.assetTag === null) e.assetTag = 'assetTag cannot be empty.';
  if (b.name === null) e.name = 'name cannot be empty.';
  return {
    assetTag: text(e, b, 'assetTag', { max: L.tag, required: creating }) ?? undefined,
    name: text(e, b, 'name', { max: L.name, required: creating }) ?? undefined,
    categoryId: uuidField(e, b, 'categoryId', creating),
    serialNumber: text(e, b, 'serialNumber', { max: L.serial }),
    purchaseDate: b.purchaseDate === null ? null : dateKeyField(e, b, 'purchaseDate'),
    notes: text(e, b, 'notes', { max: L.notes }),
  };
}

/** GET /api/assets — ?status&categoryId&assignedToId&q&page&pageSize. Managers: the register; others: their own assets. */
export async function handleListAssets(request: Request, deps: AssetDeps) {
  const g = await gate(request, deps, [ASSETS_MANAGE, ASSETS_VIEW_OWN], false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: ASSET_STATUSES, categoryId: 'uuid', assignedToId: 'uuid' });
  if (!f.ok) return f.response;
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length > 100) return invalid({ q: 'q must be at most 100 characters.' });
  const { take, skip, page, pageSize } = pageOf(url);
  const manager = holdsAtOrg(g.ctx, ASSETS_MANAGE);
  let scope: Record<string, unknown> = {};
  if (!manager) {
    const s = scopeWhere(g.ctx, ASSETS_VIEW_OWN, { employee: ['assignedToId'] });
    if (!s.ok) return fail(s.status, s.error);
    scope = s.where;
  }
  const filter: Record<string, unknown> = {};
  if (f.values.status) filter.status = f.values.status;
  if (f.values.categoryId) filter.categoryId = f.values.categoryId;
  if (f.values.assignedToId) filter.assignedToId = f.values.assignedToId;
  if (q) filter.OR = [{ assetTag: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }];
  const where = andWhere(scope, filter);
  try {
    const [rows, total] = await Promise.all([
      deps.db.asset.findMany({ where, select: manager ? ASSET_SELECT : OWN_ASSET_SELECT, orderBy: [{ assetTag: 'asc' }, { id: 'asc' }], take, skip }),
      deps.db.asset.count({ where }),
    ]);
    return json({ assets: rows, page, pageSize, total });
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/assets */
export async function handleCreateAsset(request: Request, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ASSET_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = assetFields(e, b.body, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createAsset(deps.db, g.ctx, input as AssetInput, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** GET /api/assets/[id] — managers: the asset with its custody and status history; holders: their own asset only. */
export async function handleGetAsset(request: Request, id: string, deps: AssetDeps) {
  const g = await gate(request, deps, [ASSETS_MANAGE, ASSETS_VIEW_OWN], false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    if (holdsAtOrg(g.ctx, ASSETS_MANAGE)) {
      const row = await deps.db.asset.findUnique({
        where: { id },
        select: { ...ASSET_SELECT,
          assignments: { select: { id: true, action: true, note: true, createdAt: true, fromEmployee: PERSON, toEmployee: PERSON, fromDepartment: { select: { id: true, name: true } }, toDepartment: { select: { id: true, name: true } }, actor: PERSON } as unknown as Prisma.AssetAssignmentSelect, orderBy: { createdAt: 'desc' }, take: 100 },
          maintenance: { select: { id: true, fromStatus: true, toStatus: true, note: true, createdAt: true, actor: PERSON }, orderBy: { createdAt: 'desc' }, take: 100 } },
      });
      return row ? json(row) : fail(404, 'Not found.');
    }
    const s = scopeWhere(g.ctx, ASSETS_VIEW_OWN, { employee: ['assignedToId'] });
    if (!s.ok) return fail(s.status, s.error);
    const row = await deps.db.asset.findFirst({ where: andWhere(s.where, { id }), select: OWN_ASSET_SELECT });
    return row ? json(row) : fail(404, 'Not found.');
  } catch (e) {
    return failure(e);
  }
}

/** PATCH /api/assets/[id] — descriptive fields only (status and holder change through /custody and /status). */
export async function handleUpdateAsset(request: Request, id: string, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ASSET_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch = assetFields(e, b.body, false);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updateAsset(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/assets/[id]/custody — { action: ASSIGN | RETURN | TRANSFER, employeeId?, note? } */
export async function handleCustody(request: Request, id: string, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['action', 'employeeId', 'departmentId', 'note']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = {
    action: oneOf(e, b.body, 'action', CUSTODY_ACTIONS, true),
    employeeId: uuidField(e, b.body, 'employeeId'),
    departmentId: uuidField(e, b.body, 'departmentId'),
    note: text(e, b.body, 'note', { max: ASSET_LIMITS.note }),
  };
  const custodyError = custodyTargetError(input.action!, input.employeeId, input.departmentId);
  if (custodyError) e.custodian = custodyError;
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await changeCustody(deps.db, g.ctx, id, input as CustodyInput, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** POST /api/assets/[id]/status — { status: AVAILABLE | IN_REPAIR | RETIRED | LOST, note } */
export async function handleStatus(request: Request, id: string, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['status', 'note']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const status = oneOf(e, b.body, 'status', ['AVAILABLE', 'IN_REPAIR', 'RETIRED', 'LOST'] as const, true);
  const note = text(e, b.body, 'note', { max: ASSET_LIMITS.note, required: true, min: 3 });
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await changeStatus(deps.db, g.ctx, id, status as string, note as string, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

/** GET /api/assets/categories — managers only. */
export async function handleListCategories(request: Request, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, false);
  if (!g.ok) return g.response;
  if (!holdsAtOrg(g.ctx, ASSETS_MANAGE)) return fail(403, 'You do not have permission to perform this action.');
  try {
    return json({ categories: await deps.db.assetCategory.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, description: true, isActive: true } }) });
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/assets/categories — { name, description? } */
export async function handleCreateCategory(request: Request, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['name', 'description']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const name = text(e, b.body, 'name', { max: ASSET_LIMITS.category, required: true });
  const description = text(e, b.body, 'description', { max: ASSET_LIMITS.description });
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createCategory(deps.db, g.ctx, { name: name as string, description }, clientIp(request)), 201);
  } catch (err) {
    return failure(err);
  }
}

/** PATCH /api/assets/categories/[id] — { name?, description?, isActive? } */
export async function handleUpdateCategory(request: Request, id: string, deps: AssetDeps) {
  const g = await gate(request, deps, ASSETS_MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['name', 'description', 'isActive']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const name = text(e, b.body, 'name', { max: ASSET_LIMITS.category });
  const description = text(e, b.body, 'description', { max: ASSET_LIMITS.description });
  const isActive = b.body.isActive;
  if (isActive !== undefined && typeof isActive !== 'boolean') e.isActive = 'isActive must be true or false.';
  if (name === null) e.name = 'name cannot be empty.';
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updateCategory(deps.db, g.ctx, id, { name: name ?? undefined, description, isActive: isActive as boolean | undefined }, clientIp(request)));
  } catch (err) {
    return failure(err);
  }
}

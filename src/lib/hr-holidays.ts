import type { NextResponse } from 'next/server';
import type { ActorContext } from './authz-core';
import {
  audit, clientIp, fail, failure, gate, invalid, isUuid, json, OpsError, readBody, text, dateKeyField,
  type Errors, type OpsAuthDeps, type OpsDb,
} from './ops/core';

export const HOLIDAY_LIMITS = { name: 200, type: 80, description: 2000 } as const;
export type HolidayInput = { name: string; date: string; type: string | null; description: string | null };

export function validateHolidayInput(body: Record<string, unknown>): { ok: true; value: HolidayInput } | { ok: false; fields: Errors } {
  const errors: Errors = {};
  const name = text(errors, body, 'name', { max: HOLIDAY_LIMITS.name, required: true });
  const date = dateKeyField(errors, body, 'date', true);
  const type = text(errors, body, 'type', { max: HOLIDAY_LIMITS.type }) || null;
  const description = text(errors, body, 'description', { max: HOLIDAY_LIMITS.description }) || null;
  if (Object.keys(errors).length) return { ok: false, fields: errors };
  return { ok: true, value: { name: name!, date: date!, type, description } };
}

export function canViewHolidays(ctx: ActorContext): boolean {
  return ctx.eligible && ctx.holdings.get('holidays.view')?.has('ORG') === true;
}
export function canManageHolidays(ctx: ActorContext): boolean {
  return ctx.eligible && ctx.holdings.get('holidays.manage')?.has('ORG') === true;
}

type HolidayDeps = OpsAuthDeps & { db: OpsDb };
type HolidayRow = { id: string; name: string; date: string; type: string | null; description: string | null; createdAt: Date; updatedAt: Date };

export async function handleListHolidays(request: Request, deps: HolidayDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'holidays.view', false);
  if (!g.ok) return g.response;
  if (!canViewHolidays(g.ctx)) return fail(403, 'Organization holiday access requires holidays.view:ORG.');
  try {
    const items = await deps.db.$queryRaw<HolidayRow[]>`SELECT "id"::text AS "id", "name", "date"::text AS "date", "type", "description", "createdAt", "updatedAt" FROM public."Holiday" ORDER BY "date", "name"`;
    return json({ items });
  } catch (error) { return failure(error); }
}

export async function handleCreateHoliday(request: Request, deps: HolidayDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'holidays.manage', true);
  if (!g.ok) return g.response;
  if (!canManageHolidays(g.ctx)) return fail(403, 'Holiday changes require holidays.manage:ORG.');
  const body = await readBody(request, ['name', 'date', 'type', 'description']);
  if (!body.ok) return body.response;
  const parsed = validateHolidayInput(body.body);
  if (!parsed.ok) return invalid(parsed.fields);
  try {
    const row = await deps.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<HolidayRow[]>`INSERT INTO public."Holiday" ("name", "date", "type", "description") VALUES (${parsed.value.name}, ${parsed.value.date}::date, ${parsed.value.type}, ${parsed.value.description}) RETURNING "id"::text AS "id", "name", "date"::text AS "date", "type", "description", "createdAt", "updatedAt"`;
      const created = rows[0];
      if (!created) throw new Error('Holiday insert returned no record.');
      await audit(tx, g.ctx.actorId, 'HOLIDAY_CREATE', 'Holiday', created.id, { name: created.name, date: parsed.value.date }, clientIp(request));
      return created;
    });
    return json(row, 201);
  } catch (error) { return failure(error); }
}

export async function handleUpdateHoliday(request: Request, id: string, deps: HolidayDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'holidays.manage', true);
  if (!g.ok) return g.response;
  if (!canManageHolidays(g.ctx)) return fail(403, 'Holiday changes require holidays.manage:ORG.');
  if (!isUuid(id)) return fail(404, 'Not found.');
  const body = await readBody(request, ['name', 'date', 'type', 'description']);
  if (!body.ok) return body.response;
  const parsed = validateHolidayInput(body.body);
  if (!parsed.ok) return invalid(parsed.fields);
  try {
    const row = await deps.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<HolidayRow[]>`UPDATE public."Holiday" SET "name"=${parsed.value.name}, "date"=${parsed.value.date}::date, "type"=${parsed.value.type}, "description"=${parsed.value.description}, "updatedAt"=clock_timestamp() WHERE "id"=${id}::uuid RETURNING "id"::text AS "id", "name", "date"::text AS "date", "type", "description", "createdAt", "updatedAt"`;
      const updated = rows[0];
      if (!updated) throw new OpsError(404, 'Holiday not found.');
      await audit(tx, g.ctx.actorId, 'HOLIDAY_UPDATE', 'Holiday', id, { name: updated.name, date: parsed.value.date }, clientIp(request));
      return updated;
    });
    return json(row);
  } catch (error) { return failure(error); }
}

export async function handleDeleteHoliday(request: Request, id: string, deps: HolidayDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'holidays.manage', true);
  if (!g.ok) return g.response;
  if (!canManageHolidays(g.ctx)) return fail(403, 'Holiday changes require holidays.manage:ORG.');
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    await deps.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; name: string; date: string }[]>`DELETE FROM public."Holiday" WHERE "id"=${id}::uuid RETURNING "id"::text AS "id", "name", "date"::text AS "date"`;
      const existing = rows[0];
      if (!existing) throw new OpsError(404, 'Holiday not found.');
      await audit(tx, g.ctx.actorId, 'HOLIDAY_DELETE', 'Holiday', id, { name: existing.name, date: existing.date }, clientIp(request));
    });
    return json({ ok: true });
  } catch (error) { return failure(error); }
}

import type { NextResponse } from 'next/server';
import { holdsAtOrg, type ActorContext } from '../authz-core';
import {
  audit, canSee, clientIp, fail, failure, gate, invalid, isUuid, json, OpsError, pageOf, readBody, text,
  type Errors, type OpsDb, type OpsTx,
} from './core';
import { SALES_PILLARS, type SalesDeps } from './sales';

const VIEW = 'sales.view';
const MANAGE = 'sales.manage';
const ACCOUNT_TYPES = ['COMPANY', 'EDUCATIONAL_INSTITUTION', 'NON_PROFIT', 'GOVERNMENT', 'OTHER'] as const;
const NAME_MAX = 200;

const accountScope = (ctx: ActorContext) => holdsAtOrg(ctx, VIEW)
  ? {}
  : { OR: [{ createdById: ctx.actorId }, { leads: { some: { assignedToId: ctx.actorId } } }, { college: { isNot: null } }] };

async function assertAccountVisible(db: OpsTx | OpsDb, ctx: ActorContext, accountId: string, write = false) {
  const row = await db.salesAccount.findUnique({
    where: { id: accountId },
    select: { id: true, createdById: true, college: { select: { id: true } }, leads: { select: { assignedToId: true } } },
  });
  const visible = row && (holdsAtOrg(ctx, VIEW)
    || row.createdById === ctx.actorId
    || Boolean(row.college)
    || row.leads.some((lead) => lead.assignedToId && canSee(ctx, VIEW, [lead.assignedToId])));
  const writable = row && (holdsAtOrg(ctx, MANAGE)
    || (row.createdById !== null && canSee(ctx, MANAGE, [row.createdById]))
    || row.leads.some((lead) => lead.assignedToId && canSee(ctx, MANAGE, [lead.assignedToId])));
  if (!visible || (write && !writable)) throw new OpsError(404, 'Not found.');
  return row;
}

function normalizedName(name: string) { return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en'); }

function accountFields(body: Record<string, unknown>, creating: boolean) {
  const e: Errors = {};
  const name = text(e, body, 'name', { max: NAME_MAX, required: creating, min: 1 });
  const legalName = text(e, body, 'legalName', { max: NAME_MAX });
  const website = text(e, body, 'website', { max: 500 });
  const domain = text(e, body, 'domain', { max: 253 });
  const notes = text(e, body, 'notes', { max: 5000 });
  let accountType: string | undefined;
  if (body.accountType !== undefined) {
    if (typeof body.accountType !== 'string' || !ACCOUNT_TYPES.includes(body.accountType as (typeof ACCOUNT_TYPES)[number])) e.accountType = 'Choose a supported account type.';
    else accountType = body.accountType;
  }
  let pillars: string[] | undefined;
  if (body.pillars !== undefined) {
    if (!Array.isArray(body.pillars) || body.pillars.length === 0 || body.pillars.some((x) => typeof x !== 'string' || !SALES_PILLARS.includes(x as (typeof SALES_PILLARS)[number])) || new Set(body.pillars).size !== body.pillars.length) e.pillars = 'Choose one or more valid pillars without duplicates.';
    else pillars = body.pillars as string[];
  } else if (creating) e.pillars = 'Choose at least one organizational pillar.';
  if (website && !/^https:\/\/[^\s]+$/i.test(website)) e.website = 'website must be an https:// URL.';
  if (domain && !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)) e.domain = 'Enter a valid company domain.';
  return { errors: e, value: { name: name ?? undefined, legalName, website, domain: domain?.toLowerCase() ?? domain, notes, accountType, pillars } };
}

const ACCOUNT_SELECT = {
  id: true, name: true, legalName: true, accountType: true, website: true, domain: true, status: true, notes: true,
  pillars: { select: { pillar: true }, orderBy: { pillar: 'asc' as const } },
  college: { select: { id: true, name: true, city: true, state: true } },
  _count: { select: { contacts: true, leads: true } },
  createdAt: true, updatedAt: true,
} as const;

export async function handleListSalesAccounts(request: Request, deps: SalesDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, VIEW, false);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').trim();
  const pillar = url.searchParams.get('pillar');
  if (q.length > 100) return invalid({ q: 'Search is limited to 100 characters.' });
  if (pillar && !SALES_PILLARS.includes(pillar as (typeof SALES_PILLARS)[number])) return invalid({ pillar: 'Choose a supported pillar.' });
  const where: Record<string, unknown> = { AND: [accountScope(auth.ctx)] };
  if (q) (where.AND as unknown[]).push({ OR: [
    { name: { contains: q, mode: 'insensitive' } }, { legalName: { contains: q, mode: 'insensitive' } },
    { domain: { contains: q, mode: 'insensitive' } },
  ] });
  if (pillar) (where.AND as unknown[]).push({ pillars: { some: { pillar } } });
  const { take, skip, page, pageSize } = pageOf(url);
  try {
    const [accounts, total] = await Promise.all([
      deps.db.salesAccount.findMany({ where, select: ACCOUNT_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }], take, skip }),
      deps.db.salesAccount.count({ where }),
    ]);
    return json({ accounts, page, pageSize, total });
  } catch (err) { return failure(err); }
}

export async function handleCreateSalesAccount(request: Request, deps: SalesDeps) {
  const auth = await gate(request, deps, MANAGE, true);
  if (!auth.ok) return auth.response;
  const body = await readBody(request, ['name', 'legalName', 'accountType', 'website', 'domain', 'notes', 'pillars']);
  if (!body.ok) return body.response;
  const parsed = accountFields(body.body, true);
  if (Object.keys(parsed.errors).length) return invalid(parsed.errors);
  try {
    const account = await deps.db.$transaction(async (tx) => {
      const possibleDuplicates = await tx.salesAccount.findMany({
        where: { AND: [accountScope(auth.ctx), { OR: [
          { normalizedName: normalizedName(parsed.value.name!) },
          ...(parsed.value.domain ? [{ domain: { equals: parsed.value.domain, mode: 'insensitive' as const } }] : []),
        ] }] }, select: { id: true }, take: 1,
      });
      const row = await tx.salesAccount.create({
        data: {
          name: parsed.value.name!, normalizedName: normalizedName(parsed.value.name!),
          ...(parsed.value.legalName !== undefined ? { legalName: parsed.value.legalName } : {}),
          ...(parsed.value.accountType ? { accountType: parsed.value.accountType } : {}),
          ...(parsed.value.website !== undefined ? { website: parsed.value.website } : {}),
          ...(parsed.value.domain !== undefined ? { domain: parsed.value.domain } : {}),
          ...(parsed.value.notes !== undefined ? { notes: parsed.value.notes } : {}),
          ...(possibleDuplicates.length || !holdsAtOrg(auth.ctx, MANAGE) ? { status: 'DUPLICATE_REVIEW' } : {}),
          createdById: auth.ctx.actorId,
          pillars: { create: parsed.value.pillars!.map((pillar) => ({ pillar })) },
        }, select: ACCOUNT_SELECT,
      });
      await audit(tx, auth.ctx.actorId, 'SALES_ACCOUNT_CREATE', 'SalesAccount', row.id, { pillars: parsed.value.pillars }, clientIp(request));
      return row;
    });
    return json(account, 201);
  } catch (err) { return failure(err); }
}

export async function handleSalesAccountDuplicates(request: Request, deps: SalesDeps) {
  const auth = await gate(request, deps, VIEW, false);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const name = (url.searchParams.get('name') ?? '').trim();
  const domain = (url.searchParams.get('domain') ?? '').trim().toLowerCase();
  if (name.length < 2 || name.length > NAME_MAX || domain.length > 253) return invalid({ name: 'Provide a name of 2–200 characters.' });
  try {
    const scope = accountScope(auth.ctx);
    const accounts = await deps.db.salesAccount.findMany({
      where: { AND: [scope, { OR: [{ normalizedName: normalizedName(name) }, ...(domain ? [{ domain: { equals: domain, mode: 'insensitive' as const } }] : [])] }] },
      select: { id: true, name: true, domain: true, status: true, pillars: { select: { pillar: true } }, college: { select: { id: true, name: true } } },
      take: 20, orderBy: { name: 'asc' },
    });
    return json({ candidates: accounts });
  } catch (err) { return failure(err); }
}

export async function handleGetSalesAccount(request: Request, id: string, deps: SalesDeps) {
  const auth = await gate(request, deps, VIEW, false);
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    await assertAccountVisible(deps.db, auth.ctx, id);
    const account = await deps.db.salesAccount.findUnique({
      where: { id }, select: { ...ACCOUNT_SELECT, contacts: { where: { status: 'ACTIVE' }, select: { id: true, name: true, designation: true, department: true, email: true, phone: true, isPrimary: true, collegeContactId: true }, orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }] } },
    });
    return account ? json(account) : fail(404, 'Not found.');
  } catch (err) { return failure(err); }
}

export async function handleUpdateSalesAccount(request: Request, id: string, deps: SalesDeps) {
  const auth = await gate(request, deps, MANAGE, true);
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const body = await readBody(request, ['name', 'legalName', 'accountType', 'website', 'domain', 'notes', 'pillars', 'status', 'resolutionReason']);
  if (!body.ok) return body.response;
  const parsed = accountFields(body.body, false);
  const status = body.body.status;
  if (status !== undefined && (status !== 'ACTIVE' && status !== 'INACTIVE')) parsed.errors.status = 'Choose ACTIVE or INACTIVE after duplicate review.';
  const resolutionReason = text(parsed.errors, body.body, 'resolutionReason', { max: 1000 });
  if (status === 'ACTIVE' && (!resolutionReason || resolutionReason.trim().length < 5)) parsed.errors.resolutionReason = 'Explain the duplicate review decision in at least 5 characters.';
  if (!Object.keys(body.body).length) parsed.errors.request = 'Provide at least one field to update.';
  if (Object.keys(parsed.errors).length) return invalid(parsed.errors);
  try {
    const row = await deps.db.$transaction(async (tx) => {
      await assertAccountVisible(tx, auth.ctx, id, true);
      const data: Record<string, unknown> = {};
      if (parsed.value.name !== undefined) { data.name = parsed.value.name; data.normalizedName = normalizedName(parsed.value.name); }
      for (const key of ['legalName', 'accountType', 'website', 'domain', 'notes'] as const) if (parsed.value[key] !== undefined) data[key] = parsed.value[key];
      if (status !== undefined) {
        if (!holdsAtOrg(auth.ctx, MANAGE)) throw new OpsError(403, 'Only the organization Sales manager may resolve duplicate review.');
        data.status = status;
      }
      if (parsed.value.pillars) {
        await tx.salesAccountPillar.deleteMany({ where: { accountId: id } });
        await tx.salesAccountPillar.createMany({ data: parsed.value.pillars.map((pillar) => ({ accountId: id, pillar })) });
      }
      const updated = await tx.salesAccount.update({ where: { id }, data, select: ACCOUNT_SELECT });
      await audit(tx, auth.ctx.actorId, status === 'ACTIVE' ? 'SALES_ACCOUNT_DUPLICATE_REVIEW_RESOLVED' : 'SALES_ACCOUNT_UPDATE', 'SalesAccount', id, { fields: Object.keys(body.body).filter((field) => field !== 'resolutionReason').sort(), ...(resolutionReason ? { resolutionReason } : {}) }, clientIp(request));
      return updated;
    });
    return json(row);
  } catch (err) { return failure(err); }
}

export async function handleCreateSalesContact(request: Request, accountId: string, deps: SalesDeps) {
  const auth = await gate(request, deps, MANAGE, true);
  if (!auth.ok) return auth.response;
  if (!isUuid(accountId)) return fail(404, 'Not found.');
  const body = await readBody(request, ['name', 'designation', 'department', 'phone', 'email', 'isPrimary']);
  if (!body.ok) return body.response;
  const errors: Errors = {};
  const name = text(errors, body.body, 'name', { max: 120, required: true, min: 1 });
  const designation = text(errors, body.body, 'designation', { max: 120 });
  const department = text(errors, body.body, 'department', { max: 120 });
  const phone = text(errors, body.body, 'phone', { max: 30 });
  const email = text(errors, body.body, 'email', { max: 254 });
  let isPrimary = false;
  if (body.body.isPrimary !== undefined) {
    if (typeof body.body.isPrimary !== 'boolean') errors.isPrimary = 'isPrimary must be true or false.';
    else isPrimary = body.body.isPrimary;
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email.';
  if (phone && !/^[0-9+()\-\s]{6,30}$/.test(phone)) errors.phone = 'Enter a valid phone number.';
  if (Object.keys(errors).length) return invalid(errors);
  try {
    const contact = await deps.db.$transaction(async (tx) => {
      await assertAccountVisible(tx, auth.ctx, accountId, true);
      if (isPrimary) await tx.salesContact.updateMany({ where: { accountId, isPrimary: true }, data: { isPrimary: false } });
      const row = await tx.salesContact.create({
        data: { accountId, name: name!, designation: designation ?? null, department: department ?? null, phone: phone ?? null, email: email ?? null, isPrimary, createdById: auth.ctx.actorId },
        select: { id: true, accountId: true, name: true, designation: true, department: true, phone: true, email: true, isPrimary: true, createdAt: true },
      });
      await audit(tx, auth.ctx.actorId, 'SALES_CONTACT_CREATE', 'SalesAccount', accountId, { contactId: row.id, isPrimary }, clientIp(request));
      return row;
    });
    return json(contact, 201);
  } catch (err) { return failure(err); }
}

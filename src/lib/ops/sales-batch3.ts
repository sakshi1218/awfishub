import type { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { holdsAtOrg } from '../authz-core';
import { audit, clientIp, fail, failure, gate, invalid, json, numberField, oneOf, orgMidnight, orgToday, readBody, type Errors, type OpsDb, type OpsAuthDeps } from './core';

type SalesBatch3Deps = OpsAuthDeps & { db: OpsDb };
const VIEW = 'sales.view';
const PILLARS = ['ALL', 'EDUCATION', 'INNOVATION', 'AI_IT_SOLUTIONS'] as const;
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'] as const;
const STAGES = ['NEW_LEAD', 'CONTACTED', 'INTERESTED', 'MEETING_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION', 'CONVERTED', 'LOST'];

function orgWide(ctx: Parameters<typeof holdsAtOrg>[0]) { return holdsAtOrg(ctx, VIEW); }
function periodParams(url: URL) {
  const today = orgToday();
  const year = Number(url.searchParams.get('year') ?? today.slice(0, 4));
  const month = Number(url.searchParams.get('month') ?? today.slice(5, 7));
  if (!Number.isInteger(year) || year < 2000 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}
function periodBounds(year: number, month: number) {
  const startKey = `${year}-${String(month).padStart(2, '0')}-01`;
  const endYear = month === 12 ? year + 1 : year; const endMonth = month === 12 ? 1 : month + 1;
  const endKey = `${endYear}-${String(endMonth).padStart(2, '0')}-01`;
  return { start: orgMidnight(startKey), end: orgMidnight(endKey) };
}

export async function handleSalesTargets(request: Request, deps: SalesBatch3Deps): Promise<NextResponse> {
  const auth = await gate(request, deps, request.method === 'GET' ? VIEW : 'sales.manage', request.method !== 'GET');
  if (!auth.ok) return auth.response;
  if (request.method === 'GET') {
    const url = new URL(request.url); const period = periodParams(url);
    if (!period) return invalid({ period: 'Use a valid year and month.' });
    const where: Prisma.SalesCommercialTargetWhereInput = {
      periodYear: period.year, periodMonth: period.month,
      ...(orgWide(auth.ctx) ? {} : { employeeId: auth.ctx.actorId }),
    };
    try {
      const targets = await deps.db.salesCommercialTarget.findMany({ where, include: { employee: { select: { id: true, name: true, employeeId: true } } }, orderBy: [{ pillar: 'asc' }, { currency: 'asc' }, { employee: { name: 'asc' } }] });
      const { start, end } = periodBounds(period.year, period.month);
      const wins = await deps.db.salesLead.findMany({ where: { currentStage: 'CONVERTED', assignedToId: { in: Array.from(new Set(targets.map((t) => t.employeeId))) }, closures: { some: { closedAt: { gte: start, lt: end } } } }, select: { assignedToId: true, pillar: true, closures: { orderBy: { closedAt: 'desc' }, take: 1, select: { closedAt: true, closedDealValue: true, currency: true } } } });
      const withAttainment = targets.map((t) => {
        const matched = wins.filter((l) => l.assignedToId === t.employeeId && l.closures[0]?.closedAt && l.closures[0].closedAt >= start && l.closures[0].closedAt < end && l.closures[0].currency === t.currency && (t.pillar === 'ALL' || l.pillar === t.pillar));
        const actual = matched.reduce((sum, l) => sum.add(l.closures[0]!.closedDealValue), new Prisma.Decimal(0));
        return { ...t, targetValue: t.targetValue.toFixed(4), attainment: { closedValue: actual.toFixed(4), closedDeals: matched.length, attainmentPercent: t.targetValue.isZero() ? null : actual.div(t.targetValue).mul(100).toDecimalPlaces(2).toString() } };
      });
      const employees = orgWide(auth.ctx) ? await deps.db.$queryRawUnsafe<{ id: string; name: string; employeeId: string }[]>(
        `SELECT DISTINCT e."id"::text AS id,e."name",e."employeeId" FROM public."Employee" e
         JOIN public."EmployeeRole" er ON er."employeeId"=e."id" JOIN public."Role" r ON r."id"=er."roleId"
         WHERE e."status"='ACTIVE' AND er."revokedAt" IS NULL AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())
           AND r."isActive" AND r."code" IN ('SALES_EMPLOYEE','SALES_DIRECTOR') ORDER BY e."name" LIMIT 500`) : [];
      return json({ period, targets: withAttainment, employees, canManage: orgWide(auth.ctx) });
    } catch (e) { return failure(e); }
  }
  if (!holdsAtOrg(auth.ctx, 'sales.manage')) return fail(403, 'Organization-wide Sales authority is required to manage targets.');
  const parsed = await readBody(request, ['employeeId', 'year', 'month', 'pillar', 'currency', 'targetValue']);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body; const errors: Errors = {};
  const employeeId = typeof b.employeeId === 'string' ? b.employeeId : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(employeeId)) errors.employeeId = 'Choose a Sales employee.';
  const year = numberField(errors, b, 'year', 2000, 9999, { integer: true, required: true });
  const month = numberField(errors, b, 'month', 1, 12, { integer: true, required: true });
  const pillar = oneOf(errors, b, 'pillar', PILLARS, true);
  const currency = oneOf(errors, b, 'currency', CURRENCIES, true);
  const targetValue = typeof b.targetValue === 'string' && /^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(b.targetValue) ? new Prisma.Decimal(b.targetValue) : null;
  if (!targetValue || targetValue.greaterThan('999999999999999.9999')) errors.targetValue = 'Use a non-negative amount with up to four decimal places.';
  if (Object.keys(errors).length) return invalid(errors);
  try {
    const eligible = await deps.db.$queryRawUnsafe<{ ok: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId"=e."id" JOIN public."Role" r ON r."id"=er."roleId" WHERE e."id"=$1::uuid AND e."status"='ACTIVE' AND er."revokedAt" IS NULL AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now()) AND r."isActive" AND r."code" IN ('SALES_EMPLOYEE','SALES_DIRECTOR')) AS ok`, employeeId);
    if (!eligible[0]?.ok) return invalid({ employeeId: 'Target owner must be an active Sales employee.' });
    const row = await deps.db.$transaction(async (tx) => {
      const saved = await tx.salesCommercialTarget.upsert({
        where: { employeeId_periodYear_periodMonth_pillar_currency: { employeeId, periodYear: year!, periodMonth: month!, pillar: pillar!, currency: currency! } },
        create: { employeeId, periodYear: year!, periodMonth: month!, pillar: pillar!, currency: currency!, targetValue: targetValue!, createdById: auth.ctx.actorId },
        update: { targetValue: targetValue! },
      });
      await audit(tx, auth.ctx.actorId, 'SALES_TARGET_SET', 'SalesCommercialTarget', saved.id, { employeeId, periodYear: year, periodMonth: month, pillar, currency, targetValue: targetValue!.toFixed(4) }, clientIp(request));
      return saved;
    });
    return json({ ...row, targetValue: row.targetValue.toFixed(4) }, 201);
  } catch (e) { return failure(e); }
}

export async function handleSalesAnalytics(request: Request, deps: SalesBatch3Deps): Promise<NextResponse> {
  const auth = await gate(request, deps, VIEW, false); if (!auth.ok) return auth.response;
  const url = new URL(request.url); const period = periodParams(url); if (!period) return invalid({ period: 'Use a valid year and month.' });
  const elevated = orgWide(auth.ctx);
  const ownerId = url.searchParams.get('ownerId');
  if (ownerId && !elevated && ownerId !== auth.ctx.actorId) return fail(403, 'You may only view your own Sales performance.');
  const pillar = url.searchParams.get('pillar');
  if (pillar && !['EDUCATION', 'INNOVATION', 'AI_IT_SOLUTIONS'].includes(pillar)) return invalid({ pillar: 'Choose a supported Sales pillar.' });
  const source = url.searchParams.get('source'); const stage = url.searchParams.get('stage');
  if (stage && !STAGES.includes(stage)) return invalid({ stage: 'Choose a supported pipeline stage.' });
  const assignee = elevated ? (ownerId || undefined) : auth.ctx.actorId;
  const baseWhere: Prisma.SalesLeadWhereInput = { ...(assignee ? { assignedToId: assignee } : {}), ...(pillar ? { pillar } : {}), ...(source ? { leadSource: source } : {}), ...(stage ? { currentStage: stage } : {}) };
  const { start, end } = periodBounds(period.year, period.month);
  try {
    const [leads, targets, employees] = await Promise.all([
      deps.db.salesLead.findMany({
        where: baseWhere,
        select: {
          id: true, clientName: true, pillar: true, leadSource: true, currentStage: true,
          estimatedDealAmount: true, currency: true, createdAt: true, assignedToId: true,
          assignedTo: { select: { name: true } },
          closures: { orderBy: { closedAt: 'desc' }, take: 1, select: { closedDealValue: true, currency: true, closedAt: true } },
          proposal: { select: { versions: { where: { sentAt: { not: null } }, orderBy: { version: 'desc' }, take: 1, select: { total: true, currency: true, sentAt: true, status: true } } } },
        },
      }),
      deps.db.salesCommercialTarget.findMany({ where: { periodYear: period.year, periodMonth: period.month, ...(assignee ? { employeeId: assignee } : {}), ...(pillar ? { pillar: { in: [pillar, 'ALL'] } } : {}) }, include: { employee: { select: { id: true, name: true } } } }),
      elevated ? deps.db.$queryRawUnsafe<{ id: string; name: string; employeeId: string }[]>(
        `SELECT DISTINCT e."id"::text AS id,e."name",e."employeeId" FROM public."Employee" e
         JOIN public."EmployeeRole" er ON er."employeeId"=e."id" JOIN public."Role" r ON r."id"=er."roleId"
         WHERE e."status"='ACTIVE' AND er."revokedAt" IS NULL AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())
           AND r."isActive" AND r."code" IN ('SALES_EMPLOYEE','SALES_DIRECTOR') ORDER BY e."name" LIMIT 500`) : Promise.resolve([]),
    ]);
    const currentClosed = leads.filter((l) => l.currentStage === 'CONVERTED' && l.closures[0]);
    const periodClosed = currentClosed.filter((l) => l.closures[0]!.closedAt >= start && l.closures[0]!.closedAt < end);
    const latestQuotes = leads.map((l) => ({ lead: l, quote: l.proposal?.versions[0] })).filter((x) => x.quote && x.quote.sentAt! >= start && x.quote.sentAt! < end);
    const estimates = leads.filter((l) => l.estimatedDealAmount && l.currency);
    const sumByCurrency = (rows: { amount: Prisma.Decimal; currency: string }[]) => Object.fromEntries(Array.from(new Set(rows.map((x) => x.currency))).sort().map((c) => [c, rows.filter((x) => x.currency === c).reduce((sum, x) => sum.add(x.amount), new Prisma.Decimal(0)).toFixed(4)]));
    const attainment = targets.map((t) => {
      const matched = periodClosed.filter((l) => l.assignedToId === t.employeeId && l.closures[0]!.currency === t.currency && (t.pillar === 'ALL' || l.pillar === t.pillar));
      const actual = matched.reduce((sum, l) => sum.add(l.closures[0]!.closedDealValue), new Prisma.Decimal(0));
      return { targetId: t.id, employeeId: t.employeeId, employee: t.employee.name, pillar: t.pillar, currency: t.currency, target: t.targetValue.toFixed(4), closedValue: actual.toFixed(4), closedDeals: matched.length, attainmentPercent: t.targetValue.isZero() ? null : actual.div(t.targetValue).mul(100).toDecimalPlaces(2).toString() };
    });
    const stageCounts = Object.fromEntries(STAGES.map((s) => [s, leads.filter((l) => l.currentStage === s).length]));
    return json({ period, scope: elevated ? 'ORG' : 'OWN', employees, filters: { ownerId: assignee ?? null, pillar: pillar ?? null, source: source ?? null, stage: stage ?? null }, pipeline: { total: leads.length, stages: stageCounts }, measures: { estimatedDealValue: sumByCurrency(estimates.map((l) => ({ amount: l.estimatedDealAmount!, currency: l.currency! }))), latestSentQuotationValue: sumByCurrency(latestQuotes.map((x) => ({ amount: x.quote!.total, currency: x.quote!.currency }))), closedDealValue: sumByCurrency(periodClosed.map((l) => ({ amount: l.closures[0]!.closedDealValue, currency: l.closures[0]!.currency }))), closedDeals: periodClosed.length, invoicedRevenue: null, collectedPayments: null, financeIntegration: 'NOT_CONNECTED' }, targets: attainment, review: { missingPillar: leads.filter((l) => !l.pillar).length, missingCurrency: leads.filter((l) => !l.currency).length }, leads: leads.slice(0, 100).map((l) => ({ id: l.id, clientName: l.clientName, pillar: l.pillar, leadSource: l.leadSource, currentStage: l.currentStage, owner: l.assignedTo?.name ?? null })) });
  } catch (e) { return failure(e); }
}

export async function handleSalesAcceptance(request: Request, deps: SalesBatch3Deps): Promise<NextResponse> {
  const auth = await gate(request, deps, VIEW, false); if (!auth.ok) return auth.response;
  if (!orgWide(auth.ctx)) return fail(403, 'Organization-wide Sales authority is required for acceptance review.');
  try {
    const [leadCount, missingPillar, missingCurrency, invalidStages, missingCurrentClosure, accountsForReview, unlinkedColleges, unbridgedCollegeContacts] = await Promise.all([
      deps.db.salesLead.count(), deps.db.salesLead.count({ where: { pillar: null } }), deps.db.salesLead.count({ where: { currency: null } }),
      deps.db.salesLead.count({ where: { currentStage: { notIn: STAGES } } }),
      deps.db.salesLead.count({ where: { currentStage: 'CONVERTED', closures: { none: {} } } }),
      deps.db.salesAccount.count({ where: { status: 'DUPLICATE_REVIEW' } }),
      deps.db.college.count({ where: { salesAccountId: null } }),
      deps.db.$queryRawUnsafe<{ count: number }[]>(`SELECT count(*)::int AS count FROM public."CollegeContact" cc LEFT JOIN public."SalesContact" sc ON sc."collegeContactId"=cc."id" WHERE sc."id" IS NULL`),
    ]);
    return json({ generatedAt: new Date().toISOString(), status: [missingCurrentClosure, invalidStages].some(Boolean) ? 'ACTION_REQUIRED' : missingPillar || missingCurrency || accountsForReview || unlinkedColleges || Number(unbridgedCollegeContacts[0]?.count) ? 'REVIEW_DATA' : 'READY', inventory: { leadCount, missingPillar, missingCurrency, invalidStages, convertedWithoutClosure: missingCurrentClosure, accountsForDuplicateReview: accountsForReview, collegesWithoutAccount: unlinkedColleges, collegeContactsWithoutSalesBridge: Number(unbridgedCollegeContacts[0]?.count ?? 0) }, criteria: ['authenticated read-after-write', 'employee assignment isolation', 'Director and Founder organization-wide oversight', 'target period, owner, pillar and currency uniqueness', 'quoted, closed, invoiced and collected measures remain separate', 'no cross-currency aggregation', 'synthetic PostgreSQL fixture cleanup'], externalSystems: { telecaller: 'DEFERRED', operations: 'handover contract only', finance: 'invoice and payment values not connected' } });
  } catch (e) { return failure(e); }
}

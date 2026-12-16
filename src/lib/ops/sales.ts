// Phase 9.3: Sales CRM (leads, follow-ups, conversion) and Colleges CRM (institutions, contacts, visits).
// Catalogue: sales.view / sales.manage — SALES_DIRECTOR ORG, SALES_EMPLOYEE OWN; Founder all. No catalogue change.
//   Leads: a lead belongs to its assignee (scope field assignedToId). OWN holders see and work only their own leads and
//     can assign only to themselves; ORG holders see every lead (unassigned ones included) and assign to any active
//     employee who holds sales.view. Stages are the existing pipeline; LOST requires a reason; CONVERTED is recorded and
//     audited as a conversion. No revenue, commission, target or conversion-value policy is computed or invented.
//   Follow-ups: append-only history (no edit or delete); the conductor is always the caller.
//   Colleges and contacts: shared institution records, readable by every sales.view holder (leads and visits reference
//     them). Creating or changing a college or contact needs sales.manage at ORG (the Sales Director). [Decision recorded
//     in the Phase 9.2-9.7 report; narrower than the original unrestricted handlers.]
//   Visits: belong to the visitor (scope field visitedById); recorded by the caller for themselves. File/photo fields
//     are not accepted (no approved storage).
//   Still locked (business policy not approved): agreements, FDP sessions, sales performance/targets.
import type { NextResponse } from 'next/server';
import { andWhere, holdsAtOrg, scopeWhere, type ActorContext } from '../authz-core';
import {
  audit, canSee, clientIp, fail, failure, gate, holdsCode, invalid, isUuid, json, lockRow, numberField, oneOf, OpsError,
  pageOf, queryFilters, readBody, text, timestamp, uuidField, PERSON, type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';
import { notify } from './notifications';

const VIEW = 'sales.view';
const MANAGE = 'sales.manage';
export const LEAD_STAGES = ['NEW_LEAD', 'CONTACTED', 'INTERESTED', 'MEETING_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION', 'CONVERTED', 'LOST'] as const;
export const SALES_PILLARS = ['EDUCATION', 'INNOVATION', 'AI_IT_SOLUTIONS'] as const;
export const SALES_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'] as const;
export const LEAD_SOURCES = ['DIRECT', 'COLLEGE_VISIT', 'REFERRAL', 'COLD_CALL', 'WEBSITE', 'EVENT'] as const;
export const SERVICES = ['CAMPUS_TRAINING', 'FDP', 'INTERNSHIPS', 'WORKSHOPS', 'CERTIFICATION', 'SOFTWARE_LICENSING', 'AI_SOLUTIONS', 'SOFTWARE_DEVELOPMENT', 'CLOUD_SERVICES', 'DATA_ANALYTICS', 'CYBERSECURITY', 'PRODUCT_INNOVATION', 'CONSULTING', 'OTHER'] as const;
export const LEVELS = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const INTERACTIONS = ['CALL', 'EMAIL', 'IN_PERSON', 'ONLINE_MEETING'] as const;
export const FOLLOWUP_OUTCOMES = ['POSITIVE', 'NEUTRAL', 'RESCHEDULED', 'CONVERTED', 'DROPPED'] as const;
export const COLLEGE_TIERS = ['TIER_1', 'TIER_2', 'TIER_3'] as const;
export const COLLEGE_TYPES = ['ENGINEERING', 'MANAGEMENT', 'ARTS_SCIENCE', 'UNIVERSITY', 'POLYTECHNIC'] as const;
export const COLLEGE_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export const VISIT_PURPOSES = ['Initial Introduction', 'FDP Pitch', 'Agreement Discussion', 'Placement Tie-up', 'Follow-up'] as const;
export const VISIT_OUTCOMES = ['POSITIVE', 'NEUTRAL', 'FOLLOWUP_REQUIRED', 'CLOSED_DEAL', 'NOT_INTERESTED'] as const;
export const VISIT_STATUSES = ['COMPLETED', 'SCHEDULED'] as const;
export const SALES_LIMITS = { name: 200, short: 120, notes: 5000, summary: 5000, phone: 30, email: 254, address: 500, url: 500, maxDealValue: 1e12 } as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+()\-\s]{6,30}$/;

// ------------------------------------- rules -------------------------------------

/** May `ctx` assign a lead to `assigneeId`? OWN holders: only themselves. Wider scopes: within their sales.manage scope. */
async function assertAssignee(tx: OpsTx, ctx: ActorContext, assigneeId: string) {
  if (!canSee(ctx, MANAGE, [assigneeId])) throw new OpsError(403, 'You cannot assign a lead to this employee.', { assignedToId: 'Outside your scope.' });
  const e = await tx.employee.findUnique({ where: { id: assigneeId }, select: { id: true, status: true } });
  if (!e || e.status !== 'ACTIVE') throw new OpsError(422, 'Leads can be assigned only to active employees.', { assignedToId: 'Employee is not active.' });
  if (!(await holdsCode(tx, assigneeId, VIEW))) throw new OpsError(422, 'The assignee must be able to view sales leads.', { assignedToId: 'Assignee lacks sales access.' });
}

async function assertCollege(tx: OpsTx, collegeId: string) {
  const c = await tx.college.findUnique({ where: { id: collegeId }, select: { id: true, salesAccountId: true } });
  if (!c) throw new OpsError(404, 'College not found.', { collegeId: 'Not found.' });
  return c;
}

async function assertSalesAccountAccess(tx: OpsTx, ctx: ActorContext, accountId: string) {
  const account = await tx.salesAccount.findUnique({ where: { id: accountId }, select: { id: true, createdById: true, college: { select: { id: true } }, leads: { select: { assignedToId: true } } } });
  if (!account) throw new OpsError(404, 'Client account not found.');
  const visible = holdsAtOrg(ctx, VIEW) || Boolean(account.college) || account.createdById === ctx.actorId || account.leads.some((lead) => lead.assignedToId && canSee(ctx, VIEW, [lead.assignedToId]));
  if (!visible) throw new OpsError(404, 'Client account not found.');
}

type LeadRow = { id: string; assignedToId: string | null; currentStage: string; clientName: string };
async function lockLead(tx: OpsTx, ctx: ActorContext, id: string, permission: string): Promise<LeadRow> {
  if (!(await lockRow(tx, 'SalesLead', id))) throw new OpsError(404, 'Not found.');
  const l = await tx.salesLead.findUniqueOrThrow({ where: { id }, select: { id: true, assignedToId: true, currentStage: true, clientName: true } });
  // Unassigned leads are visible only to ORG holders (no employee owns them).
  const visible = l.assignedToId ? canSee(ctx, permission, [l.assignedToId]) : holdsAtOrg(ctx, permission);
  if (!visible) throw new OpsError(404, 'Not found.');
  return l;
}

const LEAD_SELECT = {
  id: true, clientName: true, contactPerson: true, phone: true, email: true, interestedService: true, leadSource: true, interestLevel: true,
  estimatedDealValue: true, estimatedDealAmount: true, currency: true, pillar: true, qualificationNotes: true, decisionProcess: true, expectedCloseAt: true,
  salesAccountId: true, salesContactId: true, currentStage: true, lostReason: true, lastInteractionDate: true, nextFollowupDate: true, notes: true,
  createdAt: true, updatedAt: true, assignedTo: PERSON, college: { select: { id: true, name: true, city: true } },
  salesAccount: { select: { id: true, name: true, pillars: { select: { pillar: true } } } },
  salesContact: { select: { id: true, name: true, email: true, phone: true } },
} as const;

export type LeadInput = {
  clientName: string; contactPerson: string; phone: string; email: string; interestedService: string; leadSource?: string;
  interestLevel?: string; estimatedDealValue?: number; collegeId?: string; assignedToId?: string; nextFollowupDate?: Date | null; notes?: string | null;
  pillar?: string; salesAccountId?: string | null; salesContactId?: string | null; qualificationNotes?: string | null;
  decisionProcess?: string | null; expectedCloseAt?: Date | null; estimatedDealAmount?: string | null; currency?: string | null;
};

export async function createLead(db: OpsDb, ctx: ActorContext, input: LeadInput, ip: string | null) {
  return db.$transaction(async (tx) => {
    // An OWN holder's lead is always their own; wider holders may assign (or leave it to themselves by default).
    const assignee = input.assignedToId ?? ctx.actorId;
    await assertAssignee(tx, ctx, assignee);
    const college = input.collegeId ? await assertCollege(tx, input.collegeId) : null;
    const salesAccountId = input.salesAccountId ?? college?.salesAccountId ?? null;
    if (salesAccountId) {
      await assertSalesAccountAccess(tx, ctx, salesAccountId);
    }
    if (input.salesContactId) {
      const contact = await tx.salesContact.findUnique({ where: { id: input.salesContactId }, select: { id: true, accountId: true } });
      if (!contact || contact.accountId !== salesAccountId) throw new OpsError(422, 'The contact must belong to the selected account.', { salesContactId: 'Contact/account mismatch.' });
    }
    const row = await tx.salesLead.create({
      data: {
        clientName: input.clientName, contactPerson: input.contactPerson, phone: input.phone, email: input.email, interestedService: input.interestedService,
        leadSource: input.leadSource ?? 'DIRECT', ...(input.interestLevel ? { interestLevel: input.interestLevel } : {}),
        ...(input.estimatedDealValue !== undefined ? { estimatedDealValue: input.estimatedDealValue } : {}),
        collegeId: input.collegeId ?? null, assignedToId: assignee, currentStage: 'NEW_LEAD', nextFollowupDate: input.nextFollowupDate ?? null, notes: input.notes ?? null,
        pillar: input.pillar ?? null, salesAccountId, salesContactId: input.salesContactId ?? null,
        qualificationNotes: input.qualificationNotes ?? null, decisionProcess: input.decisionProcess ?? null,
        expectedCloseAt: input.expectedCloseAt ?? null, estimatedDealAmount: input.estimatedDealAmount ?? null, currency: input.currency ?? null,
      },
      select: LEAD_SELECT,
    });
    await tx.salesLeadStageHistory.create({ data: { leadId: row.id, fromStage: null, toStage: 'NEW_LEAD', actorId: ctx.actorId, reason: 'Lead created.' } });
    await audit(tx, ctx.actorId, 'SALES_LEAD_CREATE', 'SalesLead', row.id, { assignedToId: assignee, collegeId: input.collegeId ?? null, leadSource: row.leadSource }, ip);
    await notify(tx, ctx.actorId, [assignee], { type: 'SALES', title: 'Lead assigned to you', message: input.clientName, linkUrl: `/sales/leads/${row.id}` });
    return row;
  });
}

export type LeadPatch = Partial<Omit<LeadInput, 'assignedToId'>> & { assignedToId?: string; currentStage?: string; lostReason?: string | null };

const STAGE_TRANSITIONS: Record<string, readonly string[]> = {
  NEW_LEAD: ['CONTACTED', 'INTERESTED', 'LOST'],
  CONTACTED: ['INTERESTED', 'MEETING_SCHEDULED', 'LOST'],
  INTERESTED: ['CONTACTED', 'MEETING_SCHEDULED', 'LOST'],
  MEETING_SCHEDULED: ['CONTACTED', 'INTERESTED', 'LOST'],
  PROPOSAL_SENT: ['NEGOTIATION', 'LOST'],
  NEGOTIATION: ['PROPOSAL_SENT', 'LOST'],
  CONVERTED: [],
  LOST: [],
};

export async function updateLead(db: OpsDb, ctx: ActorContext, id: string, patch: LeadPatch, ip: string | null) {
  return db.$transaction(async (tx) => {
    const l = await lockLead(tx, ctx, id, MANAGE);
    const data: Record<string, unknown> = {};
    for (const k of ['clientName', 'contactPerson', 'phone', 'email', 'interestedService', 'leadSource', 'interestLevel', 'estimatedDealValue', 'nextFollowupDate', 'notes', 'pillar', 'qualificationNotes', 'decisionProcess', 'expectedCloseAt', 'estimatedDealAmount', 'currency'] as const) {
      if (patch[k] !== undefined) data[k] = patch[k];
    }
    if (patch.salesAccountId !== undefined) {
      if (patch.salesAccountId) await assertSalesAccountAccess(tx, ctx, patch.salesAccountId);
      data.salesAccountId = patch.salesAccountId;
    }
    if (patch.salesContactId !== undefined) {
      const contact = patch.salesContactId ? await tx.salesContact.findUnique({ where: { id: patch.salesContactId }, select: { id: true, accountId: true } }) : null;
      const current = await tx.salesLead.findUniqueOrThrow({ where: { id }, select: { salesAccountId: true } });
      const accountId = patch.salesAccountId === undefined ? current.salesAccountId : patch.salesAccountId;
      if (patch.salesContactId && (!contact || contact.accountId !== accountId)) throw new OpsError(422, 'The contact must belong to the selected account.', { salesContactId: 'Contact/account mismatch.' });
      data.salesContactId = patch.salesContactId;
    }
    if (patch.collegeId !== undefined) {
      await assertCollege(tx, patch.collegeId);
      data.collegeId = patch.collegeId;
    }
    let reassigned: { from: string | null; to: string } | null = null;
    if (patch.assignedToId !== undefined && patch.assignedToId !== l.assignedToId) {
      await assertAssignee(tx, ctx, patch.assignedToId);
      data.assignedToId = patch.assignedToId;
      reassigned = { from: l.assignedToId, to: patch.assignedToId };
    }
    if (patch.currentStage !== undefined && patch.currentStage !== l.currentStage) {
      if (!(STAGE_TRANSITIONS[l.currentStage] ?? []).includes(patch.currentStage)) throw new OpsError(409, `The transition from ${l.currentStage} to ${patch.currentStage} is unavailable in Batch 1.`);
      if (patch.currentStage === 'LOST' && !patch.lostReason) throw new OpsError(400, 'A reason is required to mark a lead lost.', { lostReason: 'Required.' });
      data.currentStage = patch.currentStage;
      data.lostReason = patch.currentStage === 'LOST' ? patch.lostReason : null;
      await tx.salesLeadStageHistory.create({ data: { leadId: id, fromStage: l.currentStage, toStage: patch.currentStage, actorId: ctx.actorId, reason: patch.currentStage === 'LOST' ? patch.lostReason : null } });
    } else if (patch.lostReason !== undefined) {
      if (l.currentStage !== 'LOST') throw new OpsError(400, 'lostReason applies only to a lost lead.', { lostReason: 'The lead is not lost.' });
      data.lostReason = patch.lostReason;
    }
    if (!Object.keys(data).length) return tx.salesLead.findUniqueOrThrow({ where: { id }, select: LEAD_SELECT });
    const row = await tx.salesLead.update({ where: { id }, data, select: LEAD_SELECT });
    const action = data.currentStage === 'CONVERTED' ? 'SALES_LEAD_CONVERTED' : data.currentStage === 'LOST' ? 'SALES_LEAD_LOST' : data.currentStage ? 'SALES_LEAD_STAGE' : reassigned ? 'SALES_LEAD_REASSIGN' : 'SALES_LEAD_UPDATE';
    await audit(tx, ctx.actorId, action, 'SalesLead', id, { fields: Object.keys(data).sort(), before: { stage: l.currentStage, assignedToId: l.assignedToId }, ...(reassigned ? { reassigned } : {}) }, ip);
    if (reassigned) await notify(tx, ctx.actorId, [reassigned.to], { type: 'SALES', title: 'Lead assigned to you', message: row.clientName, linkUrl: `/sales/leads/${id}` });
    return row;
  });
}

export type FollowupInput = { interactionType: string; summary: string; outcome: string; followupDate?: Date; nextFollowupDate?: Date | null };

export async function addFollowup(db: OpsDb, ctx: ActorContext, leadId: string, input: FollowupInput, ip: string | null) {
  return db.$transaction(async (tx) => {
    const l = await lockLead(tx, ctx, leadId, MANAGE);
    if (l.currentStage === 'CONVERTED' || l.currentStage === 'LOST') throw new OpsError(409, 'This lead is closed.');
    const when = input.followupDate ?? new Date();
    if (when.getTime() > Date.now() + 5 * 60_000) throw new OpsError(400, 'A follow-up is recorded after it happens.', { followupDate: 'Cannot be in the future.' });
    const f = await tx.salesFollowup.create({
      data: { leadId, conductedById: ctx.actorId, followupDate: when, interactionType: input.interactionType, summary: input.summary, outcome: input.outcome, nextFollowupDate: input.nextFollowupDate ?? null },
      select: { id: true, followupDate: true, interactionType: true, summary: true, outcome: true, nextFollowupDate: true, createdAt: true, conductedBy: PERSON },
    });
    await tx.salesLead.update({ where: { id: leadId }, data: { lastInteractionDate: when, ...(input.nextFollowupDate !== undefined ? { nextFollowupDate: input.nextFollowupDate } : {}) } });
    await audit(tx, ctx.actorId, 'SALES_FOLLOWUP_CREATE', 'SalesLead', leadId, { followupId: f.id, outcome: input.outcome, interactionType: input.interactionType }, ip);
    return f;
  });
}

// ------------------------------------- colleges -------------------------------------

const COLLEGE_SELECT = { id: true, name: true, code: true, state: true, city: true, address: true, website: true, tier: true, type: true, status: true, notes: true, createdAt: true, updatedAt: true } as const;
export type CollegeInput = { name: string; code?: string | null; state: string; city: string; address?: string | null; website?: string | null; tier?: string; type?: string; status?: string; notes?: string | null };

function requireCollegeManager(ctx: ActorContext) {
  if (!holdsAtOrg(ctx, MANAGE)) throw new OpsError(403, 'Only an organization-wide sales manager can change college records.');
}

export async function createCollege(db: OpsDb, ctx: ActorContext, input: CollegeInput, ip: string | null) {
  requireCollegeManager(ctx);
  return db.$transaction(async (tx) => {
    const row = await tx.college.create({
      data: {
        ...input,
        salesAccount: { create: {
          name: input.name,
          normalizedName: input.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en'),
          accountType: 'EDUCATIONAL_INSTITUTION', website: input.website ?? null, createdById: ctx.actorId,
          pillars: { create: [{ pillar: 'EDUCATION' }] },
        } },
      }, select: COLLEGE_SELECT,
    });
    await audit(tx, ctx.actorId, 'COLLEGE_CREATE', 'College', row.id, { name: row.name, city: row.city }, ip);
    return row;
  });
}

export async function updateCollege(db: OpsDb, ctx: ActorContext, id: string, patch: Partial<CollegeInput>, ip: string | null) {
  requireCollegeManager(ctx);
  return db.$transaction(async (tx) => {
    if (!(await lockRow(tx, 'College', id))) throw new OpsError(404, 'Not found.');
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (!Object.keys(data).length) return tx.college.findUniqueOrThrow({ where: { id }, select: COLLEGE_SELECT });
    const row = await tx.college.update({ where: { id }, data, select: COLLEGE_SELECT });
    const college = await tx.college.findUnique({ where: { id }, select: { salesAccountId: true } });
    if (college?.salesAccountId && (patch.name !== undefined || patch.website !== undefined || patch.status !== undefined)) {
      await tx.salesAccount.update({ where: { id: college.salesAccountId }, data: {
        ...(patch.name !== undefined ? { name: patch.name, normalizedName: patch.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en') } : {}),
        ...(patch.website !== undefined ? { website: patch.website } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
      } });
    }
    await audit(tx, ctx.actorId, 'COLLEGE_UPDATE', 'College', id, { fields: Object.keys(data).sort() }, ip);
    return row;
  });
}

export type ContactInput = { name: string; designation: string; department?: string | null; phone: string; email: string; isPrimary?: boolean };

export async function addContact(db: OpsDb, ctx: ActorContext, collegeId: string, input: ContactInput, ip: string | null) {
  requireCollegeManager(ctx);
  return db.$transaction(async (tx) => {
    if (!(await lockRow(tx, 'College', collegeId))) throw new OpsError(404, 'Not found.');
    if (input.isPrimary) {
      await tx.collegeContact.updateMany({ where: { collegeId, isPrimary: true }, data: { isPrimary: false } });
      const college = await tx.college.findUnique({ where: { id: collegeId }, select: { salesAccountId: true } });
      if (college?.salesAccountId) await tx.salesContact.updateMany({ where: { accountId: college.salesAccountId, isPrimary: true }, data: { isPrimary: false } });
    }
    const row = await tx.collegeContact.create({ data: { collegeId, ...input }, select: { id: true, name: true, designation: true, department: true, phone: true, email: true, isPrimary: true, createdAt: true } });
    const college = await tx.college.findUnique({ where: { id: collegeId }, select: { salesAccountId: true } });
    if (college?.salesAccountId) await tx.salesContact.create({ data: {
      accountId: college.salesAccountId, collegeContactId: row.id, name: row.name, designation: row.designation,
      department: row.department, phone: row.phone, email: row.email, isPrimary: row.isPrimary, createdById: ctx.actorId,
    } });
    await audit(tx, ctx.actorId, 'COLLEGE_CONTACT_CREATE', 'College', collegeId, { contactId: row.id, isPrimary: row.isPrimary }, ip);
    return row;
  });
}

export type VisitInput = {
  collegeId: string; visitDate: Date; contactPersonName: string; contactDesignation: string; contactPhone?: string | null; contactEmail?: string | null;
  purpose: string; discussionDetails: string; outcome?: string; interestLevel?: string; nextFollowupDate?: Date | null; status?: string;
};

export async function recordVisit(db: OpsDb, ctx: ActorContext, input: VisitInput, ip: string | null) {
  return db.$transaction(async (tx) => {
    await assertCollege(tx, input.collegeId);
    if ((input.status ?? 'COMPLETED') === 'COMPLETED' && input.visitDate.getTime() > Date.now() + 5 * 60_000) {
      throw new OpsError(400, 'A completed visit cannot be in the future.', { visitDate: 'In the future.' });
    }
    const row = await tx.collegeVisit.create({ data: { ...input, visitedById: ctx.actorId }, select: VISIT_SELECT });
    await audit(tx, ctx.actorId, 'COLLEGE_VISIT_CREATE', 'CollegeVisit', row.id, { collegeId: input.collegeId, outcome: row.outcome, status: row.status }, ip);
    return row;
  });
}

const VISIT_SELECT = {
  id: true, visitDate: true, contactPersonName: true, contactDesignation: true, contactPhone: true, contactEmail: true, purpose: true, discussionDetails: true,
  outcome: true, interestLevel: true, nextFollowupDate: true, status: true, createdAt: true, visitedBy: PERSON, college: { select: { id: true, name: true, city: true } },
} as const;

// ===================================== HTTP =====================================

export interface SalesDeps extends OpsAuthDeps {
  db: OpsDb;
}

const done = (e: unknown) => failure(e);

function leadFields(e: Errors, b: Record<string, unknown>, creating: boolean): LeadPatch {
  const L = SALES_LIMITS;
  const out: LeadPatch = {
    clientName: text(e, b, 'clientName', { max: L.name, required: creating, min: 1 }) ?? undefined,
    contactPerson: text(e, b, 'contactPerson', { max: L.short, required: creating, min: 1 }) ?? undefined,
    phone: text(e, b, 'phone', { max: L.phone, required: creating, min: 1 }) ?? undefined,
    email: text(e, b, 'email', { max: L.email, required: creating, min: 1 }) ?? undefined,
    interestedService: oneOf(e, b, 'interestedService', SERVICES, creating),
    leadSource: oneOf(e, b, 'leadSource', LEAD_SOURCES),
    interestLevel: oneOf(e, b, 'interestLevel', LEVELS),
    estimatedDealValue: numberField(e, b, 'estimatedDealValue', 0, L.maxDealValue),
    pillar: oneOf(e, b, 'pillar', SALES_PILLARS, creating),
    salesAccountId: uuidField(e, b, 'salesAccountId'),
    salesContactId: uuidField(e, b, 'salesContactId'),
    qualificationNotes: text(e, b, 'qualificationNotes', { max: L.notes }),
    decisionProcess: text(e, b, 'decisionProcess', { max: L.notes }),
    expectedCloseAt: timestamp(e, b, 'expectedCloseAt'),
    estimatedDealAmount: decimalString(e, b, 'estimatedDealAmount'),
    currency: currencyCode(e, b, 'currency'),
    collegeId: uuidField(e, b, 'collegeId'),
    assignedToId: uuidField(e, b, 'assignedToId'),
    nextFollowupDate: timestamp(e, b, 'nextFollowupDate'),
    notes: text(e, b, 'notes', { max: L.notes }),
  };
  if (out.phone && !PHONE.test(out.phone)) e.phone = 'phone is not a valid phone number.';
  if (out.email && !EMAIL.test(out.email)) e.email = 'email is not a valid email address.';
  if (out.estimatedDealAmount !== undefined && !out.currency) e.currency = 'Currency is required when an indicative amount is provided.';
  if (out.currency !== undefined && out.estimatedDealAmount === undefined && creating) e.estimatedDealAmount = 'Amount is required when a currency is provided.';
  return out;
}
function decimalString(errors: Errors, body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(value)) {
    errors[key] = `${key} must be a non-negative decimal with up to 4 fractional digits.`;
    return undefined;
  }
  return value;
}
function currencyCode(errors: Errors, body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) {
    errors[key] = `${key} must be a three-letter uppercase ISO currency code.`;
    return undefined;
  }
  return value;
}
const LEAD_KEYS = ['clientName', 'contactPerson', 'phone', 'email', 'interestedService', 'leadSource', 'interestLevel', 'estimatedDealValue', 'collegeId', 'assignedToId', 'nextFollowupDate', 'notes', 'pillar', 'salesAccountId', 'salesContactId', 'qualificationNotes', 'decisionProcess', 'expectedCloseAt', 'estimatedDealAmount', 'currency'];

/** GET /api/sales/leads — ?stage&assignedToId&collegeId&q&page&pageSize (scope: own leads, or all for ORG holders). */
export async function handleListLeads(request: Request, deps: SalesDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { stage: LEAD_STAGES, assignedToId: 'uuid', collegeId: 'uuid', pillar: SALES_PILLARS });
  if (!f.ok) return f.response;
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length > 100) return invalid({ q: 'q must be at most 100 characters.' });
  const scope = scopeWhere(g.ctx, VIEW, { employee: ['assignedToId'] });
  if (!scope.ok) return fail(scope.status, scope.error);
  const filter: Record<string, unknown> = {};
  if (f.values.stage) filter.currentStage = f.values.stage;
  if (f.values.assignedToId) filter.assignedToId = f.values.assignedToId;
  if (f.values.collegeId) filter.collegeId = f.values.collegeId;
  if (f.values.pillar) filter.pillar = f.values.pillar;
  if (q) filter.OR = [{ clientName: { contains: q, mode: 'insensitive' } }, { contactPerson: { contains: q, mode: 'insensitive' } }];
  const { take, skip, page, pageSize } = pageOf(url);
  const where = andWhere(scope.where, filter);
  try {
    const [rows, total] = await Promise.all([
      deps.db.salesLead.findMany({ where, select: LEAD_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take, skip }),
      deps.db.salesLead.count({ where }),
    ]);
    return json({ leads: rows, page, pageSize, total });
  } catch (e) {
    return done(e);
  }
}

/** POST /api/sales/leads */
export async function handleCreateLead(request: Request, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, LEAD_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = leadFields(e, b.body, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createLead(deps.db, g.ctx, input as LeadInput, clientIp(request)), 201);
  } catch (err) {
    return done(err);
  }
}

/** GET /api/sales/leads/[id] — the lead with its follow-up history. */
export async function handleGetLead(request: Request, id: string, deps: SalesDeps) {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const row = await deps.db.salesLead.findUnique({
      where: { id },
      select: { ...LEAD_SELECT, stageHistory: { select: { id: true, fromStage: true, toStage: true, reason: true, createdAt: true, actor: PERSON }, orderBy: { createdAt: 'asc' } }, followups: { select: { id: true, followupDate: true, interactionType: true, summary: true, outcome: true, outcomeDetails: true, nextFollowupDate: true, scheduledAt: true, createdAt: true, conductedBy: PERSON }, orderBy: { followupDate: 'desc' } } },
    });
    const visible = row && (row.assignedTo ? canSee(g.ctx, VIEW, [row.assignedTo.id]) : holdsAtOrg(g.ctx, VIEW));
    return visible ? json(row) : fail(404, 'Not found.');
  } catch (e) {
    return done(e);
  }
}

/** PATCH /api/sales/leads/[id] */
export async function handleUpdateLead(request: Request, id: string, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, [...LEAD_KEYS, 'currentStage', 'lostReason']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch = leadFields(e, b.body, false);
  patch.currentStage = oneOf(e, b.body, 'currentStage', LEAD_STAGES);
  const lostReason = text(e, b.body, 'lostReason', { max: 1000 });
  if (lostReason !== undefined) patch.lostReason = lostReason;
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updateLead(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (err) {
    return done(err);
  }
}

/** POST /api/sales/leads/[id]/followups — { interactionType, summary, outcome, followupDate?, nextFollowupDate? } */
export async function handleAddFollowup(request: Request, id: string, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['interactionType', 'summary', 'outcome', 'followupDate', 'nextFollowupDate']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = {
    interactionType: oneOf(e, b.body, 'interactionType', INTERACTIONS, true),
    summary: text(e, b.body, 'summary', { max: SALES_LIMITS.summary, required: true }),
    outcome: oneOf(e, b.body, 'outcome', FOLLOWUP_OUTCOMES, true),
    followupDate: timestamp(e, b.body, 'followupDate') ?? undefined,
    nextFollowupDate: timestamp(e, b.body, 'nextFollowupDate'),
  };
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await addFollowup(deps.db, g.ctx, id, input as FollowupInput, clientIp(request)), 201);
  } catch (err) {
    return done(err);
  }
}

function collegeFields(e: Errors, b: Record<string, unknown>, creating: boolean): Partial<CollegeInput> {
  const L = SALES_LIMITS;
  const out: Partial<CollegeInput> = {
    name: text(e, b, 'name', { max: L.name, required: creating, min: 1 }) ?? undefined,
    code: text(e, b, 'code', { max: 40 }),
    state: text(e, b, 'state', { max: L.short, required: creating, min: 1 }) ?? undefined,
    city: text(e, b, 'city', { max: L.short, required: creating, min: 1 }) ?? undefined,
    address: text(e, b, 'address', { max: L.address }),
    website: text(e, b, 'website', { max: L.url }),
    tier: oneOf(e, b, 'tier', COLLEGE_TIERS),
    type: oneOf(e, b, 'type', COLLEGE_TYPES),
    status: oneOf(e, b, 'status', COLLEGE_STATUSES),
    notes: text(e, b, 'notes', { max: L.notes }),
  };
  if (out.website && !/^https:\/\/[^\s]+$/i.test(out.website)) e.website = 'website must be an https:// URL.';
  if (creating) delete out.status;
  return out;
}
const COLLEGE_KEYS = ['name', 'code', 'state', 'city', 'address', 'website', 'tier', 'type', 'status', 'notes'];

/** GET /api/sales/colleges — ?q&state&city&status&page&pageSize. Shared institution records (any sales.view holder). */
export async function handleListColleges(request: Request, deps: SalesDeps) {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: COLLEGE_STATUSES, tier: COLLEGE_TIERS, type: COLLEGE_TYPES });
  if (!f.ok) return f.response;
  const q = (url.searchParams.get('q') ?? '').trim();
  const city = (url.searchParams.get('city') ?? '').trim();
  const state = (url.searchParams.get('state') ?? '').trim();
  if (q.length > 100 || city.length > 100 || state.length > 100) return invalid({ q: 'Search terms must be at most 100 characters.' });
  const where: Record<string, unknown> = { ...f.values };
  if (q) where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }];
  if (city) where.city = { equals: city, mode: 'insensitive' };
  if (state) where.state = { equals: state, mode: 'insensitive' };
  const { take, skip, page, pageSize } = pageOf(url);
  try {
    const [rows, total] = await Promise.all([
      deps.db.college.findMany({ where, select: COLLEGE_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }], take, skip }),
      deps.db.college.count({ where }),
    ]);
    return json({ colleges: rows, page, pageSize, total });
  } catch (e) {
    return done(e);
  }
}

/** GET /api/sales/colleges/[id] — the college with contacts; visits and leads only within the caller's scope. */
export async function handleGetCollege(request: Request, id: string, deps: SalesDeps) {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const visitScope = scopeWhere(g.ctx, VIEW, { employee: ['visitedById'] });
  const leadScope = scopeWhere(g.ctx, VIEW, { employee: ['assignedToId'] });
  if (!visitScope.ok || !leadScope.ok) return fail(403, 'You do not have permission to perform this action.');
  try {
    const row = await deps.db.college.findUnique({
      where: { id },
      select: {
        ...COLLEGE_SELECT,
        contacts: { select: { id: true, name: true, designation: true, department: true, phone: true, email: true, isPrimary: true }, orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }] },
        visits: { where: visitScope.where, select: VISIT_SELECT, orderBy: { visitDate: 'desc' }, take: 50 },
        leads: { where: leadScope.where, select: { id: true, clientName: true, currentStage: true, assignedTo: PERSON }, orderBy: { updatedAt: 'desc' }, take: 50 },
      },
    });
    return row ? json(row) : fail(404, 'Not found.');
  } catch (e) {
    return done(e);
  }
}

/** POST /api/sales/colleges (sales.manage at ORG) */
export async function handleCreateCollege(request: Request, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, COLLEGE_KEYS.filter((k) => k !== 'status'));
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = collegeFields(e, b.body, true);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await createCollege(deps.db, g.ctx, input as CollegeInput, clientIp(request)), 201);
  } catch (err) {
    return done(err);
  }
}

/** PATCH /api/sales/colleges/[id] (sales.manage at ORG) */
export async function handleUpdateCollege(request: Request, id: string, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, COLLEGE_KEYS);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const patch = collegeFields(e, b.body, false);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await updateCollege(deps.db, g.ctx, id, patch, clientIp(request)));
  } catch (err) {
    return done(err);
  }
}

/** POST /api/sales/colleges/[id]/contacts (sales.manage at ORG) */
export async function handleAddContact(request: Request, id: string, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const b = await readBody(request, ['name', 'designation', 'department', 'phone', 'email', 'isPrimary']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = {
    name: text(e, b.body, 'name', { max: SALES_LIMITS.short, required: true }),
    designation: text(e, b.body, 'designation', { max: SALES_LIMITS.short, required: true }),
    department: text(e, b.body, 'department', { max: SALES_LIMITS.short }),
    phone: text(e, b.body, 'phone', { max: SALES_LIMITS.phone, required: true }),
    email: text(e, b.body, 'email', { max: SALES_LIMITS.email, required: true }),
    isPrimary: b.body.isPrimary === undefined ? undefined : b.body.isPrimary,
  };
  if (input.isPrimary !== undefined && typeof input.isPrimary !== 'boolean') e.isPrimary = 'isPrimary must be true or false.';
  if (input.phone && !PHONE.test(input.phone)) e.phone = 'phone is not a valid phone number.';
  if (input.email && !EMAIL.test(input.email)) e.email = 'email is not a valid email address.';
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await addContact(deps.db, g.ctx, id, input as ContactInput, clientIp(request)), 201);
  } catch (err) {
    return done(err);
  }
}

/** GET /api/sales/visits — ?collegeId&from&to&page&pageSize (scope: own visits, or all for ORG holders). */
export async function handleListVisits(request: Request, deps: SalesDeps) {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { collegeId: 'uuid', visitedById: 'uuid', status: VISIT_STATUSES });
  if (!f.ok) return f.response;
  const scope = scopeWhere(g.ctx, VIEW, { employee: ['visitedById'] });
  if (!scope.ok) return fail(scope.status, scope.error);
  const { take, skip, page, pageSize } = pageOf(url);
  const where = andWhere(scope.where, { ...f.values });
  try {
    const [rows, total] = await Promise.all([
      deps.db.collegeVisit.findMany({ where, select: VISIT_SELECT, orderBy: [{ visitDate: 'desc' }, { id: 'desc' }], take, skip }),
      deps.db.collegeVisit.count({ where }),
    ]);
    return json({ visits: rows, page, pageSize, total });
  } catch (e) {
    return done(e);
  }
}

/** POST /api/sales/visits — recorded by the caller for themselves. */
export async function handleRecordVisit(request: Request, deps: SalesDeps) {
  const g = await gate(request, deps, MANAGE, true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['collegeId', 'visitDate', 'contactPersonName', 'contactDesignation', 'contactPhone', 'contactEmail', 'purpose', 'discussionDetails', 'outcome', 'interestLevel', 'nextFollowupDate', 'status']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const input = {
    collegeId: uuidField(e, b.body, 'collegeId', true),
    visitDate: timestamp(e, b.body, 'visitDate', true),
    contactPersonName: text(e, b.body, 'contactPersonName', { max: SALES_LIMITS.short, required: true }),
    contactDesignation: text(e, b.body, 'contactDesignation', { max: SALES_LIMITS.short, required: true }),
    contactPhone: text(e, b.body, 'contactPhone', { max: SALES_LIMITS.phone }),
    contactEmail: text(e, b.body, 'contactEmail', { max: SALES_LIMITS.email }),
    purpose: oneOf(e, b.body, 'purpose', VISIT_PURPOSES, true),
    discussionDetails: text(e, b.body, 'discussionDetails', { max: SALES_LIMITS.summary, required: true }),
    outcome: oneOf(e, b.body, 'outcome', VISIT_OUTCOMES),
    interestLevel: oneOf(e, b.body, 'interestLevel', LEVELS),
    nextFollowupDate: timestamp(e, b.body, 'nextFollowupDate'),
    status: oneOf(e, b.body, 'status', VISIT_STATUSES),
  };
  if (input.contactEmail && !EMAIL.test(input.contactEmail)) e.contactEmail = 'contactEmail is not a valid email address.';
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(await recordVisit(deps.db, g.ctx, input as VisitInput, clientIp(request)), 201);
  } catch (err) {
    return done(err);
  }
}

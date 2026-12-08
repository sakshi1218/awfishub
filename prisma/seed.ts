import { existsSync } from 'node:fs';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { resolveSeedTarget } from '../src/lib/seed-guard';

// SAFETY GUARD: this seed is additive only. It never deletes, truncates, updates or overwrites existing rows.
// It may only ever run against the local awfishub_dev PostgreSQL database, and only when explicitly allowed.
function resolveLocalSeedUrl(): string {
  const refuse = (reason: string): never => {
    console.error(`Seed refused: ${reason}`);
    process.exit(1);
  };
  // The rules and their order live in src/lib/seed-guard.ts (behaviour-tested offline in seed-guard.test.ts): the
  // opt-in is checked BEFORE .env is loaded, so a .env file can never supply ALLOW_LOCAL_SEED itself; every rule is then
  // checked again after loading.
  // Prisma only loads .env inside the PrismaClient constructor, which runs after this guard.
  // Load the repository .env here; values already set in the shell are not overwritten.
  const envFile = path.resolve(__dirname, '..', '.env');
  const resolved = resolveSeedTarget(process.env, () => {
    if (existsSync(envFile)) process.loadEnvFile(envFile);
  });
  if (!resolved.ok) return refuse(resolved.reason);
  console.log(`Seed target: ${resolved.target}`);
  return resolved.url;
}

const prisma = new PrismaClient({ datasourceUrl: resolveLocalSeedUrl() });

type Tx = Prisma.TransactionClient;

/** Existing data conflicts with the demo fixtures. Raised before anything is written. */
class SeedConflict extends Error {}

/** Set just before a conflict is thrown, so the diagnostic survives even if the transaction layer wraps the error. */
let conflictReport: string | null = null;

// Unique keys of the demo fixtures. They are used only to detect what already exists; existing rows are never changed.
const FIXTURE = {
  founderEmployeeId: 'ML-F01',
  employees: [
    { employeeId: 'ML-D01', email: 'anchal.agawane@mindlyft.in' },
    { employeeId: 'ML-D02', email: 'rutuja.botre@mindlyft.in' },
    { employeeId: 'ML-D03', email: 'shubham.jadhav@mindlyft.in' },
    { employeeId: 'ML-M01', email: 'ananya.iyer@mindlyft.in' },
    { employeeId: 'ML-M02', email: 'rohit.verma@mindlyft.in' },
    { employeeId: 'ML-M03', email: 'sneha.kapoor@mindlyft.in' },
    { employeeId: 'ML-E01', email: 'amit.patel@mindlyft.in' },
    { employeeId: 'ML-E02', email: 'rohan.sen@mindlyft.in' },
    { employeeId: 'ML-E03', email: 'neha.gupta@mindlyft.in' },
    { employeeId: 'ML-E04', email: 'devanshi.shah@mindlyft.in' },
    { employeeId: 'ML-E05', email: 'tanmay.joshi@mindlyft.in' },
  ],
  departments: [
    { code: 'SALES_BD', name: 'Sales & Business Development' },
    { code: 'TECH_DEV', name: 'Technology & Development' },
    { code: 'OPS', name: 'Operations' },
    { code: 'HR_ADMIN', name: 'HR & Administration' },
    { code: 'MKTG', name: 'Marketing' },
    { code: 'FIN_ACC', name: 'Finance & Accounts' },
    { code: 'TRAIN_EDU', name: 'Training & Education' },
  ],
  colleges: [
    { code: 'VJTI-MUM', name: 'Veermata Jijabai Technological Institute (VJTI)' },
    { code: 'COEP-PUN', name: 'COEP Technological University' },
    { code: 'NMIMS-MPSTME', name: 'NMIMS Mukesh Patel School of Technology (MPSTME)' },
    { code: 'SPIT-MUM', name: 'Sardar Patel Institute of Technology (SPIT)' },
    { code: 'MIT-PUN', name: 'MIT World Peace University (MIT-WPU)' },
  ],
  taskIds: ['TSK-1001', 'TSK-1002', 'TSK-1003', 'TSK-1004', 'TSK-1005', 'TSK-1006'],
  leaveNumbers: ['LV-2026-008', 'LV-2026-004'],
};

interface FreshPlan {
  /** The existing Founder record. The seed references it but never creates, changes or links a Founder. */
  founderId: string;
  /** Existing departments that are reused untouched, by code. */
  departmentIds: Map<string, string>;
}

/**
 * Read-only preflight. Returns null when every demo employee is already present (nothing to do), a plan when none
 * is present, and throws SeedConflict (before any write) when the existing data is partial or conflicting.
 */
async function planSeed(tx: Tx): Promise<FreshPlan | null> {
  const problems: string[] = [];

  const employees = await tx.employee.findMany({
    where: {
      OR: [
        { employeeId: { in: FIXTURE.employees.map((e) => e.employeeId) } },
        { email: { in: FIXTURE.employees.map((e) => e.email) } },
      ],
    },
    select: { id: true, employeeId: true, email: true },
  });
  const present: string[] = [];
  const missing: string[] = [];
  for (const f of FIXTURE.employees) {
    const byId = employees.find((e) => e.employeeId === f.employeeId);
    const byEmail = employees.find((e) => e.email === f.email);
    if (!byId && !byEmail) missing.push(f.employeeId);
    else if (byId && byEmail && byId.id === byEmail.id) present.push(f.employeeId);
    else problems.push(`${f.employeeId}: its employee number or e-mail already belongs to a different record.`);
  }
  if (problems.length === 0 && missing.length === 0) return null;
  if (present.length > 0 && missing.length > 0) {
    problems.push(`The demo employees are only partly present (present: ${present.join(', ')}; missing: ${missing.join(', ')}).`);
  }

  const founder = await tx.employee.findUnique({ where: { employeeId: FIXTURE.founderEmployeeId }, select: { id: true } });
  if (!founder) {
    problems.push(`The existing Founder record ${FIXTURE.founderEmployeeId} was not found. This seed never creates a Founder.`);
  }

  const departments = await tx.department.findMany({
    where: { OR: [{ code: { in: FIXTURE.departments.map((d) => d.code) } }, { name: { in: FIXTURE.departments.map((d) => d.name) } }] },
    select: { id: true, code: true, name: true, isActive: true },
  });
  const departmentIds = new Map<string, string>();
  for (const f of FIXTURE.departments) {
    const byCode = departments.find((d) => d.code === f.code);
    const byName = departments.find((d) => d.name === f.name);
    if (byCode && byName && byCode.id === byName.id) {
      if (byCode.isActive) departmentIds.set(f.code, byCode.id);
      else problems.push(`Department ${f.code} exists but is inactive. It is neither reused nor reactivated.`);
    } else if (byCode || byName) problems.push(`Department ${f.code}: its code or name already belongs to a different record.`);
  }

  const colleges = await tx.college.findMany({
    where: { OR: [{ code: { in: FIXTURE.colleges.map((c) => c.code) } }, { name: { in: FIXTURE.colleges.map((c) => c.name) } }] },
    select: { code: true, name: true },
  });
  for (const f of FIXTURE.colleges) {
    if (colleges.some((c) => c.code === f.code || c.name === f.name)) problems.push(`College ${f.code} already exists.`);
  }
  const tasks = await tx.task.findMany({ where: { taskId: { in: FIXTURE.taskIds } }, select: { taskId: true } });
  for (const t of tasks) problems.push(`Task ${t.taskId} already exists.`);
  const leaves = await tx.leaveRequest.findMany({ where: { leaveNumber: { in: FIXTURE.leaveNumbers } }, select: { leaveNumber: true } });
  for (const l of leaves) problems.push(`Leave request ${l.leaveNumber} already exists.`);

  if (problems.length > 0 || !founder) {
    conflictReport = problems.map((p) => `- ${p}`).join('\n');
    throw new SeedConflict(conflictReport);
  }
  return { founderId: founder.id, departmentIds };
}

/** Returns an existing department untouched, or creates the missing one. */
async function ensureDepartment(
  tx: Tx,
  plan: FreshPlan,
  data: { name: string; code: string; description: string },
): Promise<{ id: string }> {
  const id = plan.departmentIds.get(data.code);
  return id ? { id } : tx.department.create({ data, select: { id: true } });
}

async function main() {
  console.log('Seeding MindLyft AWFIS HUB demo data (additive only; nothing is deleted or overwritten)...');
  // One Serializable transaction: the read-only preflight and every create commit together or not at all.
  const outcome = await prisma.$transaction(
    async (tx) => {
      const plan = await planSeed(tx);
      if (!plan) return 'unchanged' as const;
      await seedDemoData(tx, plan);
      return 'created' as const;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 120_000 },
  );
  console.log(
    outcome === 'unchanged'
      ? `All ${FIXTURE.employees.length} expected demo employees are already present. No records were changed. ` +
        'Child demo records (tasks, leads, visits, notifications and so on) were NOT checked, and any that are missing will not be repaired by this run.'
      : 'Seeding completed: the demo data was created in a single transaction.',
  );
}

async function seedDemoData(tx: Tx, plan: FreshPlan) {
  // The existing Founder is referenced only. No Founder, Admin, Finance or other role or grant is ever created here.
  const founder = { id: plan.founderId };

  // 1. Departments (existing ones are reused untouched; missing ones are created)
  const deptSales = await ensureDepartment(tx, plan, {
    name: 'Sales & Business Development',
    code: 'SALES_BD',
    description: 'Institutional partnerships, college tie-ups, FDPs, and revenue generation.',
  });

  const deptTech = await ensureDepartment(tx, plan, {
    name: 'Technology & Development',
    code: 'TECH_DEV',
    description: 'Platform development, EdTech infrastructure, LMS, and internal tools.',
  });

  const deptOps = await ensureDepartment(tx, plan, {
    name: 'Operations',
    code: 'OPS',
    description: 'Campus program logistics, bootcamps execution, and venue coordination.',
  });

  const deptHR = await ensureDepartment(tx, plan, {
    name: 'HR & Administration',
    code: 'HR_ADMIN',
    description: 'Talent acquisition, organizational culture, employee benefits, and policy compliance.',
  });

  const deptMktg = await ensureDepartment(tx, plan, {
    name: 'Marketing',
    code: 'MKTG',
    description: 'Brand awareness, digital campaigns, social media, and college ambassador programs.',
  });

  const deptFin = await ensureDepartment(tx, plan, {
    name: 'Finance & Accounts',
    code: 'FIN_ACC',
    description: 'Invoicing, institutional agreements billing, payroll, and fiscal audits.',
  });

  const deptTraining = await ensureDepartment(tx, plan, {
    name: 'Training & Education',
    code: 'TRAIN_EDU',
    description: 'Curriculum design, masterclass delivery, pedagogical research, and faculty upskilling.',
  });

  // 2. Create Employees (Founder -> Directors -> Managers -> Employees)
  
  // The Founder (ML-F01) is looked up, never created.

  // DIRECTORS
  const dirSales = await tx.employee.create({
    data: {
      employeeId: 'ML-D01',
      isDemo: true,
      name: 'Anchal Agawane',
      email: 'anchal.agawane@mindlyft.in',
      phone: '+91 98200 22002',
      designation: 'Director of Sales & Partnerships',
      role: 'SALES_DIRECTOR',
      departmentId: deptSales.id,
      reportingDirectorId: founder.id,
      joiningDate: new Date('2022-03-01'),
      status: 'ACTIVE',
      responsibilities: 'Driving university MoUs, national college outreach, FDP contracts, and executive revenue pipeline.',
    },
  });

  const dirTech = await tx.employee.create({
    data: {
      employeeId: 'ML-D02',
      isDemo: true,
      name: 'Rutuja Botre',
      email: 'rutuja.botre@mindlyft.in',
      phone: '+91 98200 33003',
      designation: 'Director of Technology & Product',
      role: 'DIRECTOR',
      departmentId: deptTech.id,
      reportingDirectorId: founder.id,
      joiningDate: new Date('2022-04-15'),
      status: 'ACTIVE',
      responsibilities: 'Overseeing engineering teams, scalable cloud infrastructure, AI education platform, and data security.',
    },
  });

  const dirOps = await tx.employee.create({
    data: {
      employeeId: 'ML-D03',
      isDemo: true,
      name: 'Shubham Jadhav',
      email: 'shubham.jadhav@mindlyft.in',
      phone: '+91 98200 44004',
      designation: 'Director of Operations & People',
      role: 'DIRECTOR',
      departmentId: deptOps.id,
      reportingDirectorId: founder.id,
      joiningDate: new Date('2022-06-01'),
      status: 'ACTIVE',
      responsibilities: 'Operational excellence, vendor coordination, HR governance, and cross-departmental delivery.',
    },
  });

  // MANAGERS
  const mgrSales = await tx.employee.create({
    data: {
      employeeId: 'ML-M01',
      isDemo: true,
      name: 'Ananya Iyer',
      email: 'ananya.iyer@mindlyft.in',
      phone: '+91 98200 55005',
      designation: 'Senior Sales Manager',
      role: 'MANAGER',
      departmentId: deptSales.id,
      reportingManagerId: dirSales.id,
      reportingDirectorId: dirSales.id,
      joiningDate: new Date('2023-01-15'),
      status: 'ACTIVE',
      responsibilities: 'Managing West & South zone college sales teams, lead assignments, daily review meetings, and MoUs closure.',
    },
  });

  const mgrTech = await tx.employee.create({
    data: {
      employeeId: 'ML-M02',
      isDemo: true,
      name: 'Rohit Verma',
      email: 'rohit.verma@mindlyft.in',
      phone: '+91 98200 66006',
      designation: 'Engineering Manager & Tech Lead',
      role: 'MANAGER',
      departmentId: deptTech.id,
      reportingManagerId: dirTech.id,
      reportingDirectorId: dirTech.id,
      joiningDate: new Date('2023-02-10'),
      status: 'ACTIVE',
      responsibilities: 'Sprint planning, code review standards, tech mentoring, and product release architecture.',
    },
  });

  const mgrHR = await tx.employee.create({
    data: {
      employeeId: 'ML-M03',
      isDemo: true,
      name: 'Sneha Kapoor',
      email: 'sneha.kapoor@mindlyft.in',
      phone: '+91 98200 77007',
      designation: 'HR & Administrative Manager',
      role: 'MANAGER',
      departmentId: deptHR.id,
      reportingManagerId: dirOps.id,
      reportingDirectorId: dirOps.id,
      joiningDate: new Date('2023-03-01'),
      status: 'ACTIVE',
      responsibilities: 'Talent management, leave tracking, monthly payroll approvals, employee satisfaction, and onboarding.',
    },
  });

  // EMPLOYEES
  const empSales1 = await tx.employee.create({
    data: {
      employeeId: 'ML-E01',
      isDemo: true,
      name: 'Amit Patel',
      email: 'amit.patel@mindlyft.in',
      phone: '+91 98200 88008',
      designation: 'Senior Business Development Executive',
      role: 'SALES_EMPLOYEE',
      departmentId: deptSales.id,
      reportingManagerId: mgrSales.id,
      reportingDirectorId: dirSales.id,
      joiningDate: new Date('2023-06-15'),
      status: 'ACTIVE',
      responsibilities: 'Direct campus visits, institutional Dean meetings, FDP scheduling, and CRM pipeline progression.',
    },
  });

  const empSales2 = await tx.employee.create({
    data: {
      employeeId: 'ML-E02',
      isDemo: true,
      name: 'Rohan Sen',
      email: 'rohan.sen@mindlyft.in',
      phone: '+91 98200 88009',
      designation: 'Institutional Sales Associate',
      role: 'SALES_EMPLOYEE',
      departmentId: deptSales.id,
      reportingManagerId: mgrSales.id,
      reportingDirectorId: dirSales.id,
      joiningDate: new Date('2023-08-01'),
      status: 'ACTIVE',
      responsibilities: 'Lead prospecting, cold outreach to colleges in Maharashtra & Gujarat, visit follow-ups, and documentation.',
    },
  });

  const empTech1 = await tx.employee.create({
    data: {
      employeeId: 'ML-E03',
      isDemo: true,
      name: 'Neha Gupta',
      email: 'neha.gupta@mindlyft.in',
      phone: '+91 98200 88010',
      designation: 'Full Stack Software Engineer',
      role: 'EMPLOYEE',
      departmentId: deptTech.id,
      reportingManagerId: mgrTech.id,
      reportingDirectorId: dirTech.id,
      joiningDate: new Date('2023-07-01'),
      status: 'ACTIVE',
      responsibilities: 'Frontend Next.js modules, Prisma database queries, REST API development, and UI responsiveness.',
    },
  });

  const empOps1 = await tx.employee.create({
    data: {
      employeeId: 'ML-E04',
      isDemo: true,
      name: 'Devanshi Shah',
      email: 'devanshi.shah@mindlyft.in',
      phone: '+91 98200 88011',
      designation: 'Operations & Event Specialist',
      role: 'EMPLOYEE',
      departmentId: deptOps.id,
      reportingManagerId: dirOps.id,
      reportingDirectorId: dirOps.id,
      joiningDate: new Date('2023-09-15'),
      status: 'ACTIVE',
      responsibilities: 'Bootcamp schedule tracking, college lab hardware logistics, trainer travel, and student certificate issuance.',
    },
  });

  const empTrain1 = await tx.employee.create({
    data: {
      employeeId: 'ML-E05',
      isDemo: true,
      name: 'Tanmay Joshi',
      email: 'tanmay.joshi@mindlyft.in',
      phone: '+91 98200 88012',
      designation: 'Senior Lead Trainer & Curriculum Specialist',
      role: 'EMPLOYEE',
      departmentId: deptTraining.id,
      reportingManagerId: dirSales.id,
      reportingDirectorId: dirSales.id,
      joiningDate: new Date('2023-05-10'),
      status: 'ACTIVE',
      responsibilities: 'Conducting high-impact Faculty Development Programs (FDPs), Python/AI student masterclasses, and syllabus design.',
    },
  });

  // 3. Create Colleges
  const colVJTI = await tx.college.create({
    data: {
      name: 'Veermata Jijabai Technological Institute (VJTI)',
      code: 'VJTI-MUM',
      state: 'Maharashtra',
      city: 'Mumbai',
      address: 'H. R. Mahajani Rd, Matunga, Mumbai, Maharashtra 400019',
      website: 'https://vjti.ac.in',
      tier: 'TIER_1',
      type: 'ENGINEERING',
      status: 'ACTIVE',
      notes: 'Prestigious engineering institute. High interest in advanced AI & Full Stack curriculum integration.',
      contacts: {
        create: [
          {
            name: 'Dr. Sudhir Agashe',
            designation: 'Dean - Academic Affairs',
            department: 'Computer Science',
            phone: '+91 98111 22334',
            email: 'dean.acad@vjti.ac.in',
            isPrimary: true,
          },
          {
            name: 'Prof. Ramesh Kulkarni',
            designation: 'Head of Training & Placement Cell',
            department: 'Placements',
            phone: '+91 98111 22335',
            email: 'tpc@vjti.ac.in',
            isPrimary: false,
          },
        ],
      },
    },
  });

  const colCOEP = await tx.college.create({
    data: {
      name: 'COEP Technological University',
      code: 'COEP-PUN',
      state: 'Maharashtra',
      city: 'Pune',
      address: 'Wellesley Rd, Shivajinagar, Pune, Maharashtra 411005',
      website: 'https://coeptech.ac.in',
      tier: 'TIER_1',
      type: 'ENGINEERING',
      status: 'ACTIVE',
      notes: 'Autonomous unitary state university. Existing active training partner since Jan 2025.',
      contacts: {
        create: [
          {
            name: 'Dr. Sunita Jahagirdar',
            designation: 'Director of Industry Relations',
            department: 'Corporate Relations',
            phone: '+91 98222 33445',
            email: 'industry.liaison@coep.ac.in',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const colNMIMS = await tx.college.create({
    data: {
      name: 'NMIMS Mukesh Patel School of Technology (MPSTME)',
      code: 'NMIMS-MPSTME',
      state: 'Maharashtra',
      city: 'Mumbai',
      address: 'V. L. Mehta Road, Vile Parle West, Mumbai 400056',
      website: 'https://engineering.nmims.edu',
      tier: 'TIER_1',
      type: 'ENGINEERING',
      status: 'ACTIVE',
      notes: 'Interested in AI/ML corporate certification programs for 3rd and 4th year B.Tech students.',
      contacts: {
        create: [
          {
            name: 'Dr. Alka Mahajan',
            designation: 'Dean & Professor',
            department: 'Executive Office',
            phone: '+91 98333 44556',
            email: 'dean.mpstme@nmims.edu',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const colSPIT = await tx.college.create({
    data: {
      name: 'Sardar Patel Institute of Technology (SPIT)',
      code: 'SPIT-MUM',
      state: 'Maharashtra',
      city: 'Mumbai',
      address: 'Bhavans Campus, Munshi Nagar, Andheri West, Mumbai 400058',
      website: 'https://spit.ac.in',
      tier: 'TIER_1',
      type: 'ENGINEERING',
      status: 'ACTIVE',
      notes: 'High faculty engagement in technical upskilling. FDP session scheduled.',
      contacts: {
        create: [
          {
            name: 'Dr. Bhalchandra Chaudhari',
            designation: 'Principal',
            department: 'Administration',
            phone: '+91 98444 55667',
            email: 'principal@spit.ac.in',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const colMITWPU = await tx.college.create({
    data: {
      name: 'MIT World Peace University (MIT-WPU)',
      code: 'MIT-PUN',
      state: 'Maharashtra',
      city: 'Pune',
      address: 'Paud Road, Kothrud, Pune, Maharashtra 411038',
      website: 'https://mitwpu.edu.in',
      tier: 'TIER_2',
      type: 'UNIVERSITY',
      status: 'ACTIVE',
      notes: 'Signed FDP agreement expiring in 15 days. Need renewal discussion.',
      contacts: {
        create: [
          {
            name: 'Prof. Milind Pande',
            designation: 'Pro Vice Chancellor',
            department: 'Academic Partnerships',
            phone: '+91 98555 66778',
            email: 'provost@mitwpu.edu.in',
            isPrimary: true,
          },
        ],
      },
    },
  });

  // 4. College Visits
  await tx.collegeVisit.create({
    data: {
      collegeId: colVJTI.id,
      visitedById: empSales1.id,
      visitDate: new Date('2026-11-20'),
      contactPersonName: 'Dr. Sudhir Agashe',
      contactDesignation: 'Dean - Academic Affairs',
      contactPhone: '+91 98111 22334',
      contactEmail: 'dean.acad@vjti.ac.in',
      purpose: 'MoU Discussion for 2026 Campus Training Program & Faculty Upskilling',
      discussionDetails: 'Presented MindLyft curriculum on Generative AI, Cloud Native Engineering, and Cyber Defense. Dean was very positive about enrolling 240 computer and IT engineering students.',
      outcome: 'POSITIVE',
      interestLevel: 'HIGH',
      nextFollowupDate: new Date('2026-11-28'),
      status: 'COMPLETED',
    },
  });

  await tx.collegeVisit.create({
    data: {
      collegeId: colNMIMS.id,
      visitedById: empSales2.id,
      visitDate: new Date('2026-11-22'),
      contactPersonName: 'Dr. Alka Mahajan',
      contactDesignation: 'Dean & Professor',
      contactPhone: '+91 98333 44556',
      contactEmail: 'dean.mpstme@nmims.edu',
      purpose: 'Pitch MindLyft Industry 4.0 Lab Setup and Certifications',
      discussionDetails: 'Shared brochure and sample case studies. They requested a formal financial commercial proposal for 180 seats.',
      outcome: 'FOLLOWUP_REQUIRED',
      interestLevel: 'HIGH',
      nextFollowupDate: new Date('2026-11-29'),
      status: 'COMPLETED',
    },
  });

  await tx.collegeVisit.create({
    data: {
      collegeId: colSPIT.id,
      visitedById: empSales1.id,
      visitDate: new Date('2026-11-24'),
      contactPersonName: 'Dr. Bhalchandra Chaudhari',
      contactDesignation: 'Principal',
      contactPhone: '+91 98444 55667',
      contactEmail: 'principal@spit.ac.in',
      purpose: 'FDP Schedule Confirmation and Hands-on Lab Environment Verification',
      discussionDetails: 'Verified college computer center with 75 terminals. Internet bandwidth test passed. Finalized dates for next week.',
      outcome: 'POSITIVE',
      interestLevel: 'HIGH',
      nextFollowupDate: new Date('2026-12-02'),
      status: 'COMPLETED',
    },
  });

  // 5. FDP Sessions
  await tx.fDPSession.create({
    data: {
      collegeId: colVJTI.id,
      topic: 'Hands-on Generative AI & LLM Architecture for Engineering Faculty',
      sessionDate: new Date('2026-11-15'),
      trainerName: 'Tanmay Joshi',
      trainerEmployeeId: empTrain1.id,
      participantsCount: 65,
      durationHours: 6.0,
      attendanceDetails: '65 faculty members attended across CS, IT, and Electronics departments.',
      feedbackSummary: 'Rated 4.85/5.0. Praised practical prompt engineering and fine-tuning exercises.',
      certificatesIssuedCount: 65,
      status: 'COMPLETED',
    },
  });

  await tx.fDPSession.create({
    data: {
      collegeId: colCOEP.id,
      topic: 'Cloud Microservices, Kubernetes & CI/CD Pipelines in Production',
      sessionDate: new Date('2026-11-10'),
      trainerName: 'Tanmay Joshi',
      trainerEmployeeId: empTrain1.id,
      participantsCount: 48,
      durationHours: 5.0,
      attendanceDetails: '48 participants attended including 5 department heads.',
      feedbackSummary: 'Rated 4.9/5.0. Requested an advanced 2-day workshop next semester.',
      certificatesIssuedCount: 48,
      status: 'COMPLETED',
    },
  });

  await tx.fDPSession.create({
    data: {
      collegeId: colSPIT.id,
      topic: 'Modern Web Frameworks & Full-Stack Cloud Architecture',
      sessionDate: new Date('2026-12-04'),
      trainerName: 'Tanmay Joshi',
      trainerEmployeeId: empTrain1.id,
      participantsCount: 60,
      durationHours: 4.0,
      status: 'PLANNED',
    },
  });

  // 6. College Agreements (with expiry tracking)
  await tx.collegeAgreement.create({
    data: {
      collegeId: colCOEP.id,
      agreementType: 'TRAINING_PARTNERSHIP',
      signingDate: new Date('2025-01-15'),
      validityMonths: 24,
      expiryDate: new Date('2027-01-14'),
      authorizedSignatoryMindLyft: 'Pooja Ahire (Founder)',
      authorizedSignatoryCollege: 'Dr. Sunita Jahagirdar',
      agreementStatus: 'ACTIVE',
      documentUrl: '/agreements/COEP_MindLyft_Partnership_2025.pdf',
      notes: 'Active institutional partner. Comprehensive student training contract.',
    },
  });

  await tx.collegeAgreement.create({
    data: {
      collegeId: colVJTI.id,
      agreementType: 'MOU',
      signingDate: new Date('2025-11-20'),
      validityMonths: 12,
      expiryDate: new Date('2026-11-19'), // Expired recently or renewal
      authorizedSignatoryMindLyft: 'Anchal Agawane (Director)',
      authorizedSignatoryCollege: 'Dr. Sudhir Agashe',
      agreementStatus: 'RENEWED',
      documentUrl: '/agreements/VJTI_MoU_Renewed_2026.pdf',
      renewalDate: new Date('2026-11-20'),
      notes: 'Renewal under processing following successful FDP program.',
    },
  });

  await tx.collegeAgreement.create({
    data: {
      collegeId: colMITWPU.id,
      agreementType: 'FDP_AGREEMENT',
      signingDate: new Date('2025-12-10'),
      validityMonths: 12,
      expiryDate: new Date('2026-12-10'), // Expiring in 15 days!
      authorizedSignatoryMindLyft: 'Anchal Agawane (Director)',
      authorizedSignatoryCollege: 'Prof. Milind Pande',
      agreementStatus: 'EXPIRING_SOON',
      documentUrl: '/agreements/MIT_WPU_FDP_2025.pdf',
      notes: 'Expires in less than 3 weeks. Urgent renewal notice sent by Sales Team.',
    },
  });

  // 7. CRM Leads & Pipeline (8 Stages)
  await tx.salesLead.create({
    data: {
      collegeId: colNMIMS.id,
      clientName: 'NMIMS MPSTME Mumbai',
      contactPerson: 'Dr. Alka Mahajan',
      phone: '+91 98333 44556',
      email: 'dean.mpstme@nmims.edu',
      interestedService: 'CAMPUS_TRAINING',
      leadSource: 'COLLEGE_VISIT',
      assignedToId: empSales2.id,
      interestLevel: 'HIGH',
      estimatedDealValue: 750000,
      currentStage: 'PROPOSAL_SENT',
      notes: 'Proposal sent for 180 seats @ Rs. 4,166/student. Awaiting finance committee approval.',
      followups: {
        create: [
          {
            conductedById: empSales2.id,
            followupDate: new Date('2026-11-23'),
            interactionType: 'EMAIL',
            summary: 'Submitted customized proposal with detailed weekly syllabus breakdown.',
            outcome: 'POSITIVE',
            nextFollowupDate: new Date('2026-11-29'),
          },
        ],
      },
    },
  });

  await tx.salesLead.create({
    data: {
      collegeId: colVJTI.id,
      clientName: 'VJTI Computer Science Dept',
      contactPerson: 'Dr. Sudhir Agashe',
      phone: '+91 98111 22334',
      email: 'dean.acad@vjti.ac.in',
      interestedService: 'WORKSHOPS',
      leadSource: 'REFERRAL',
      assignedToId: empSales1.id,
      interestLevel: 'HIGH',
      estimatedDealValue: 480000,
      currentStage: 'NEGOTIATION',
      notes: 'Negotiating final trainer schedule and hardware prerequisites.',
      followups: {
        create: [
          {
            conductedById: empSales1.id,
            followupDate: new Date('2026-11-21'),
            interactionType: 'IN_PERSON',
            summary: 'Met HOD to finalize dates and batch distribution (3 batches of 40 students).',
            outcome: 'POSITIVE',
            nextFollowupDate: new Date('2026-11-28'),
          },
        ],
      },
    },
  });

  await tx.salesLead.create({
    data: {
      clientName: 'Symbiosis Institute of Technology (SIT Pune)',
      contactPerson: 'Dr. Ketan Kotecha',
      phone: '+91 98230 77889',
      email: 'director@sitpune.edu.in',
      interestedService: 'FDP',
      leadSource: 'COLD_CALL',
      assignedToId: empSales1.id,
      interestLevel: 'MEDIUM',
      estimatedDealValue: 320000,
      currentStage: 'MEETING_SCHEDULED',
      nextFollowupDate: new Date('2026-11-27'),
      notes: 'Online demo meeting booked for Friday 3 PM with Academic Council.',
    },
  });

  await tx.salesLead.create({
    data: {
      collegeId: colCOEP.id,
      clientName: 'COEP Tech University 2026 Batch',
      contactPerson: 'Dr. Sunita Jahagirdar',
      phone: '+91 98222 33445',
      email: 'industry.liaison@coep.ac.in',
      interestedService: 'CAMPUS_TRAINING',
      leadSource: 'COLLEGE_VISIT',
      assignedToId: empSales1.id,
      interestLevel: 'HIGH',
      estimatedDealValue: 1200000,
      currentStage: 'CONVERTED',
      notes: 'Deal closed! Training starts Jan 2027.',
    },
  });

  await tx.salesLead.create({
    data: {
      clientName: 'D. Y. Patil International University',
      contactPerson: 'Prof. Sandeep Shinde',
      phone: '+91 98900 12345',
      email: 'placements@dypiu.ac.in',
      interestedService: 'CERTIFICATION',
      leadSource: 'WEBSITE',
      assignedToId: empSales2.id,
      interestLevel: 'LOW',
      estimatedDealValue: 250000,
      currentStage: 'LOST',
      lostReason: 'Budget constraints; deferred to next academic year.',
      notes: 'Kept on warm nurturing list for March 2027.',
    },
  });

  // 8. Sales Targets
  await tx.salesTarget.create({
    data: {
      departmentId: deptSales.id,
      month: 11,
      year: 2026,
      targetVisits: 30,
      achievedVisits: 22,
      targetFDPs: 6,
      achievedFDPs: 4,
      targetAgreements: 5,
      achievedAgreements: 3,
      targetRevenue: 1500000,
      achievedRevenue: 1120000,
    },
  });

  await tx.salesTarget.create({
    data: {
      employeeId: empSales1.id,
      month: 11,
      year: 2026,
      targetVisits: 15,
      achievedVisits: 12,
      targetFDPs: 3,
      achievedFDPs: 2,
      targetAgreements: 3,
      achievedAgreements: 2,
      targetRevenue: 800000,
      achievedRevenue: 650000,
    },
  });

  // 9. Tasks Management
  const task1 = await tx.task.create({
    data: {
      taskId: 'TSK-1001',
      title: 'Finalize and Sign MoU with VJTI Mumbai for 2026 AI Campus Training',
      description: 'Review legal terms, verify indemnity clauses, and ensure signatories schedule for MoU signing ceremony.',
      departmentId: deptSales.id,
      assignedById: dirSales.id,
      assignedToId: empSales1.id,
      priority: 'CRITICAL',
      startDate: new Date('2026-11-18'),
      deadline: new Date('2026-11-28'),
      status: 'IN_PROGRESS',
      progressPercentage: 70,
      approvalStatus: 'PENDING',
      comments: {
        create: [
          {
            authorId: dirSales.id,
            content: 'Please ensure Dean Agashe has approved the lab schedule before the final sign-off.',
          },
          {
            authorId: empSales1.id,
            content: 'Lab schedule is verified and stamped. Proceeding with draft contract printout.',
          },
        ],
      },
    },
  });

  const task2 = await tx.task.create({
    data: {
      taskId: 'TSK-1002',
      title: 'Implement Interactive Organizational Hierarchy Tree in AWFIS HUB',
      description: 'Build responsive zoomable node tree visualization mapping Founder down to Employees with profile peek flyout.',
      departmentId: deptTech.id,
      assignedById: mgrTech.id,
      assignedToId: empTech1.id,
      priority: 'HIGH',
      startDate: new Date('2026-11-20'),
      deadline: new Date('2026-11-26'),
      status: 'SUBMITTED_FOR_REVIEW',
      progressPercentage: 90,
      approvalStatus: 'PENDING',
      comments: {
        create: [
          {
            authorId: empTech1.id,
            content: 'Tree hierarchy with responsive SVG connectors and role badge indicators is ready for QA review.',
          },
        ],
      },
    },
  });

  const task3 = await tx.task.create({
    data: {
      taskId: 'TSK-1003',
      title: 'Prepare FDP Training Kit & Jupyter Notebooks for Pune Engineering Colleges',
      description: 'Package containerized Colab links, sample datasets, and step-by-step slides for Faculty Development Program.',
      departmentId: deptTraining.id,
      assignedById: dirSales.id,
      assignedToId: empTrain1.id,
      priority: 'HIGH',
      startDate: new Date('2026-11-15'),
      deadline: new Date('2026-11-22'),
      status: 'COMPLETED',
      progressPercentage: 100,
      approvalStatus: 'APPROVED',
      completedAt: new Date('2026-11-22'),
      approvalComments: 'Excellent work. Comprehensive notebooks with zero dependencies.',
    },
  });

  const task4 = await tx.task.create({
    data: {
      taskId: 'TSK-1004',
      title: 'Company-Wide Performance Appraisal Review Form Rollout',
      description: 'Set up Q4 appraisal criteria, self-evaluation rubric, and manager 360-feedback deadlines.',
      departmentId: deptHR.id,
      assignedById: founder.id,
      assignedToId: mgrHR.id,
      priority: 'MEDIUM',
      startDate: new Date('2026-11-22'),
      deadline: new Date('2026-12-05'),
      status: 'IN_PROGRESS',
      progressPercentage: 40,
    },
  });

  const task5 = await tx.task.create({
    data: {
      taskId: 'TSK-1005',
      title: 'Coordinate Logistics & Hardware Lab for SPIT Hands-on Session',
      description: 'Confirm projector setup, WiFi credentials for 75 systems, and participant badge lanyards.',
      departmentId: deptOps.id,
      assignedById: dirOps.id,
      assignedToId: empOps1.id,
      priority: 'HIGH',
      startDate: new Date('2026-11-23'),
      deadline: new Date('2026-12-01'),
      status: 'IN_PROGRESS',
      progressPercentage: 50,
    },
  });

  const task6 = await tx.task.create({
    data: {
      taskId: 'TSK-1006',
      title: 'Prepare Strategic University Expansion Pitch Deck for Board Meeting',
      description: 'Consolidate 2026 revenue projections, top 20 target engineering colleges, and unit economics.',
      departmentId: deptSales.id,
      assignedById: dirSales.id,
      assignedToId: dirSales.id, // Self-assigned task by Director!
      priority: 'CRITICAL',
      startDate: new Date('2026-11-24'),
      deadline: new Date('2026-11-30'),
      status: 'IN_PROGRESS',
      progressPercentage: 60,
    },
  });

  // 10. Daily Work Reports
  const todayStr = '2026-11-25';
  const yesterdayStr = '2026-11-24';

  await tx.dailyReport.create({
    data: {
      employeeId: empSales1.id,
      reportDate: todayStr,
      tasksWorkedOn: JSON.stringify(['TSK-1001: VJTI MoU Finalization', 'Follow-up calls with SPIT Principal']),
      tasksCompleted: JSON.stringify(['Verified lab hardware specs with VJTI IT Dept']),
      tasksPending: JSON.stringify(['Physical agreement signing pending Dean schedule']),
      timeSpentHours: 8.5,
      workDescription: 'Conducted morning conference call with VJTI Academic Dean. Verified all 5 annexures of the MoU. Prepared pricing breakdown for 3 batches. Logged visit details in CRM.',
      challengesFaced: 'College legal counsel requested a minor clause tweak on intellectual property rights for student capstones.',
      planForTomorrow: 'Deliver signed hardcopy to VJTI campus and follow up with SIT Pune for Friday demo.',
      status: 'SUBMITTED',
    },
  });

  await tx.dailyReport.create({
    data: {
      employeeId: empTech1.id,
      reportDate: todayStr,
      tasksWorkedOn: JSON.stringify(['TSK-1002: Hierarchy Tree & Role Dashboards']),
      tasksCompleted: JSON.stringify(['Integrated Prisma SQLite models and REST API endpoints']),
      tasksPending: JSON.stringify(['Mobile responsive test on smaller tablet screens']),
      timeSpentHours: 8.0,
      workDescription: 'Implemented interactive company hierarchy viewer with drill-down modals, department filters, and seamless role switcher.',
      challengesFaced: 'SVG curve rendering on dynamic hierarchy resizing needed responsive SVG bounding boxes.',
      planForTomorrow: 'Add PDF export generator and wire up real-time in-app notification toasts.',
      status: 'REVIEWED',
      reviewComments: 'Great velocity! Clean code structure.',
      reviewedById: mgrTech.id,
      reviewedAt: new Date(),
    },
  });

  await tx.dailyReport.create({
    data: {
      employeeId: empOps1.id,
      reportDate: todayStr,
      tasksWorkedOn: JSON.stringify(['TSK-1005: SPIT Logistics & Event badges']),
      tasksCompleted: JSON.stringify(['Printed 75 participant badges and certificates']),
      tasksPending: JSON.stringify(['Courier tracking for hardware microcontroller kits']),
      timeSpentHours: 7.5,
      workDescription: 'Coordinated with courier partner for timely dispatch of 15 IoT experiment kits to SPIT Mumbai campus.',
      challengesFaced: 'None today.',
      planForTomorrow: 'Receive lab confirmation from SPIT lab technician.',
      status: 'SUBMITTED',
    },
  });

  // Yesterday's reports for historical trends
  await tx.dailyReport.create({
    data: {
      employeeId: empSales1.id,
      reportDate: yesterdayStr,
      tasksWorkedOn: JSON.stringify(['In-person visit to SPIT Mumbai']),
      tasksCompleted: JSON.stringify(['Completed campus visit & inspected computer lab']),
      tasksPending: JSON.stringify(['Submit visit report']),
      timeSpentHours: 9.0,
      workDescription: 'Visited SPIT Andheri campus. Had productive 45 min discussion with Principal Dr. Bhalchandra Chaudhari.',
      planForTomorrow: 'Draft MoU for VJTI and follow up with NMIMS.',
      status: 'REVIEWED',
      reviewComments: 'Good outcome. Follow up actively on next steps.',
      reviewedById: mgrSales.id,
      reviewedAt: new Date('2026-11-24T18:30:00'),
    },
  });

  // 11. Meetings & Sessions
  const meetFounder = await tx.meeting.create({
    data: {
      title: 'MindLyft Monthly Leadership & Executive Review',
      meetingType: 'FOUNDER_REVIEW',
      agenda: 'Review Q4 growth metrics, department KPIs, institutional pipeline expansion, and 2027 hiring roadmap.',
      scheduledAt: new Date('2026-11-25T15:00:00'),
      durationMinutes: 60,
      locationOrLink: 'Executive Boardroom & Zoom',
      hostId: founder.id,
      status: 'SCHEDULED',
      participants: {
        create: [
          { employeeId: founder.id, attendanceStatus: 'ATTENDED' },
          { employeeId: dirSales.id, attendanceStatus: 'INVITED' },
          { employeeId: dirTech.id, attendanceStatus: 'INVITED' },
          { employeeId: dirOps.id, attendanceStatus: 'INVITED' },
        ],
      },
      actionItems: {
        create: [
          {
            title: 'Prepare updated college conversion forecast for West Zone',
            assignedToId: dirSales.id,
            deadline: new Date('2026-11-28'),
            status: 'IN_PROGRESS',
          },
          {
            title: 'Benchmark server infrastructure costs for 10,000 concurrent LMS users',
            assignedToId: dirTech.id,
            deadline: new Date('2026-11-30'),
            status: 'PENDING',
          },
        ],
      },
    },
  });

  const meetSalesSync = await tx.meeting.create({
    data: {
      title: 'Sales & College Partnerships Weekly Review',
      meetingType: 'DIRECTOR_REVIEW',
      agenda: 'Review campus visits from past 7 days, MoU pending sign-offs, and upcoming FDP sessions.',
      scheduledAt: new Date('2026-11-25T11:00:00'),
      durationMinutes: 45,
      locationOrLink: 'Sales Meeting Room 201',
      hostId: dirSales.id,
      status: 'COMPLETED',
      notes: 'Reviewed 5 active college leads. VJTI MoU close to completion. MIT-WPU agreement renewal requires urgent follow-up before expiry.',
      decisions: '1. Fast-track VJTI MoU.\n2. Rohan Sen to contact MIT-WPU Academic office tomorrow morning.',
      participants: {
        create: [
          { employeeId: dirSales.id, attendanceStatus: 'ATTENDED' },
          { employeeId: mgrSales.id, attendanceStatus: 'ATTENDED' },
          { employeeId: empSales1.id, attendanceStatus: 'ATTENDED' },
          { employeeId: empSales2.id, attendanceStatus: 'ATTENDED' },
        ],
      },
    },
  });

  // 12. Attendance & Leave
  const employeesList = [dirSales, dirTech, dirOps, mgrSales, mgrTech, mgrHR, empSales1, empSales2, empTech1, empOps1, empTrain1];
  
  for (const emp of employeesList) {
    await tx.attendance.create({
      data: {
        employeeId: emp.id,
        date: todayStr,
        checkInTime: new Date('2026-11-25T09:15:00'),
        status: emp.employeeId === 'ML-E02' ? 'LATE' : 'PRESENT',
        workHours: 8.5,
        location: 'MindLyft Corporate HQ, Mumbai',
      },
    });
  }

  // Leave Request
  await tx.leaveRequest.create({
    data: {
      leaveNumber: 'LV-2026-008',
      employeeId: empTech1.id,
      leaveType: 'CASUAL',
      startDate: new Date('2026-11-28'),
      endDate: new Date('2026-11-29'),
      totalDays: 2,
      reason: 'Attending family wedding ceremony in Ahmedabad.',
      status: 'PENDING',
    },
  });

  await tx.leaveRequest.create({
    data: {
      leaveNumber: 'LV-2026-004',
      employeeId: empSales2.id,
      leaveType: 'SICK',
      startDate: new Date('2026-11-12'),
      endDate: new Date('2026-11-12'),
      totalDays: 1,
      reason: 'Fever and viral infection.',
      // PENDING: a demo employee is not an eligible approver, so no approval is recorded and no LeaveApproval row is created.
      status: 'PENDING',
    },
  });

  // 13. Notifications
  await tx.notification.create({
    data: {
      recipientId: dirSales.id,
      title: 'Urgent: MIT-WPU Agreement Expiring in 15 Days',
      message: 'The FDP Agreement with MIT World Peace University expires on 10 Dec 2026. Action required for renewal.',
      type: 'AGREEMENT',
      linkUrl: '/sales/agreements',
    },
  });

  await tx.notification.create({
    data: {
      recipientId: empSales1.id,
      title: 'New Task Assignment: TSK-1001',
      message: 'Anchal Agawane assigned you a critical task: Finalize and Sign MoU with VJTI Mumbai.',
      type: 'TASK',
      linkUrl: '/tasks',
    },
  });

  await tx.notification.create({
    data: {
      recipientId: mgrSales.id,
      title: 'Daily Report Submitted by Amit Patel',
      message: 'Amit Patel has submitted his daily work report for 25 Nov 2026.',
      type: 'REPORT',
      linkUrl: '/daily-reports',
    },
  });

  await tx.notification.create({
    data: {
      recipientId: mgrHR.id,
      title: 'New Leave Request from Neha Gupta',
      message: 'Neha Gupta applied for 2 days Casual Leave (28-29 Nov). Pending approval.',
      type: 'LEAVE',
      linkUrl: '/attendance',
    },
  });

}

main()
  .catch((e) => {
    if (conflictReport !== null) {
      console.error(`Seed refused; nothing was changed:\n${conflictReport}`);
      if (!(e instanceof SeedConflict)) console.error('The transaction layer also reported:', e instanceof Error ? e.name : typeof e);
    } else {
      console.error('Error seeding database (the transaction was rolled back):', e instanceof Error ? e.message : e);
    }
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

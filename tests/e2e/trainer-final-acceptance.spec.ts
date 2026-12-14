import { expect, test, type Browser, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const credentials = {
  trainer: { email: process.env.TRAINER_ACCEPTANCE_TRAINER_EMAIL ?? '', password: process.env.TRAINER_ACCEPTANCE_TRAINER_PASSWORD ?? '' },
  founder: { email: process.env.TRAINER_ACCEPTANCE_FOUNDER_EMAIL ?? '', password: process.env.TRAINER_ACCEPTANCE_FOUNDER_PASSWORD ?? '' },
};
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

function mark(message: string) {
  const directory = join(process.cwd(), 'test-results');
  mkdirSync(directory, { recursive: true });
  appendFileSync(join(directory, 'trainer-final-acceptance-progress.txt'), `${new Date().toISOString()} ${message}\n`, 'utf8');
}

async function signIn(browser: Browser, email: string, password: string, expectedRole: string) {
  expect(email, `${expectedRole} account username was not supplied`).toBeTruthy();
  expect(password, `${expectedRole} password was not supplied`).toBeTruthy();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  try {
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/password/i).fill(password);
    const loginResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/login' && response.request().method() === 'POST');
    await page.getByRole('button', { name: /sign in|log in/i }).click();
    const response = await loginResponse;
    const requestHeaders = response.request().headers();
    const originEvidence = { requestOrigin: requestHeaders.origin ?? 'missing', fetchSite: requestHeaders['sec-fetch-site'] ?? 'missing', targetOrigin: new URL(response.url()).origin };
    if (!response.ok()) console.log(JSON.stringify({ evidence: `${expectedRole} sign-in response`, status: response.status(), message: 'sign-in rejected', originEvidence }));
    expect(response.ok(), `${expectedRole} sign-in was rejected (HTTP ${response.status()})`).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 30_000 });
    const identityResponse = await page.request.get('/api/me');
    expect(identityResponse.status(), `${expectedRole} identity endpoint did not resolve`).toBe(200);
    const identity = await identityResponse.json();
    expect(identity.authenticated).toBe(true);
    expect(identity.eligible).toBe(true);
    expect(identity.roles).toContain(expectedRole);
    await page.reload();
    const refreshedIdentity = await page.request.get('/api/me');
    expect(refreshedIdentity.status(), `${expectedRole} session did not persist across refresh`).toBe(200);
    expect((await refreshedIdentity.json()).roles).toContain(expectedRole);
    mark(`PASS authenticated ${expectedRole} role and refresh persistence`);
    console.log(`PASS: authenticated ${expectedRole} identity and browser session persistence`);
    return { context, page, identity };
  } catch (error) {
    try { await page.request.post('/api/auth/logout', { timeout: 3_000, headers: { Origin: new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000').origin, Accept: 'application/json' } }); } catch { /* best-effort session cleanup */ }
    try { await context.close(); } catch { /* Playwright may already have closed a failed context. */ }
    throw error;
  }
}

async function jsonGet(page: Page, path: string, expectedStatus = 200) {
  mark(`START GET ${path}`);
  const response = await page.request.get(path, { timeout: 60_000 });
  expect(response.status(), `${path} returned unexpected status`).toBe(expectedStatus);
  mark(`PASS HTTP ${expectedStatus} ${path}`);
  return response.headers()['content-type']?.includes('application/json') ? response.json() : null;
}

function containsContactFields(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsContactFields);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, child]) => /^(email|phone|contact|mobile)$/i.test(key) || containsContactFields(child));
}

test('authenticated Trainer and Founder desktop acceptance preflight', async ({ browser }) => {
  test.setTimeout(600_000);
  const browserConsole = { errors: 0, pageErrors: 0 };

  const trainerSession = await signIn(browser, credentials.trainer.email, credentials.trainer.password, 'TRAINER');
  let founderSession: Awaited<ReturnType<typeof signIn>> | null = null;
  try {
  const trainer = trainerSession.page;
  trainer.on('console', message => { if (message.type() === 'error') browserConsole.errors += 1; });
  trainer.on('pageerror', () => { browserConsole.pageErrors += 1; });
  await trainer.goto('/trainer/workspace');
  await expect(trainer.getByRole('navigation', { name: 'Trainer pages' })).toBeVisible({ timeout: 30_000 });
  await expect(trainer.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  const trainerNav = trainer.getByRole('navigation', { name: 'Trainer pages' });
  await trainerNav.screenshot({ path: 'test-results/trainer-acceptance-nav.png' });
  mark('PASS Trainer workspace landing');

  const trainerMetrics = await jsonGet(trainer, '/api/academic/dashboard');
  const trainerBatches = await jsonGet(trainer, '/api/academic/batches');
  const trainerStudents = await jsonGet(trainer, '/api/academic/students');
  const trainerSessions = await jsonGet(trainer, '/api/academic/sessions');
  const trainerProgress = await jsonGet(trainer, '/api/academic/progress');
  const trainerAssessments = await jsonGet(trainer, '/api/academic/assessments');
  const trainerReports = await jsonGet(trainer, '/api/academic/reports');
  expect(containsContactFields(trainerStudents), 'Trainer student API exposed contact fields').toBe(false);
  expect(trainerMetrics.identity.roles).toContain('TRAINER');
  expect(Array.isArray(trainerBatches.items)).toBe(true);
  expect(Array.isArray(trainerStudents.items)).toBe(true);

  const trainerRoutes = [
    ['/trainer/workspace/batches', 'My Batches'],
    ['/trainer/workspace/students', 'Students'],
    ['/trainer/workspace/schedule', 'Training Schedule'],
    ['/trainer/workspace/student-attendance', 'Student Attendance'],
    ['/trainer/workspace/course-progress', 'Course Progress'],
    ['/trainer/workspace/assessments', 'Assessments'],
    ['/trainer/workspace/training-reports', 'Training Reports'],
  ] as const;
  for (const [route, heading] of trainerRoutes) {
    await trainer.goto(route);
    await expect(trainer.getByRole('navigation', { name: 'Trainer pages' })).toBeVisible({ timeout: 30_000 });
    await expect(trainer.getByRole('heading', { name: heading, exact: true })).toBeVisible({ timeout: 30_000 });
    mark(`PASS Trainer page ${route}`);
    console.log(`PASS: Trainer workspace route ${route}`);
  }
  const trainerCsv = await trainer.request.get('/api/academic/reports?format=csv', { timeout: 60_000 });
  expect(trainerCsv.status(), 'Trainer report CSV export was not authorized').toBe(200);
  expect(trainerCsv.headers()['content-type']).toContain('text/csv');
  mark('PASS Trainer CSV export response');

  const deniedAssignments = await trainer.request.get('/api/academic/assignments', { timeout: 15_000 });
  expect(deniedAssignments.status(), 'Trainer could access Founder assignment management API').toBe(403);
  const fakeId = '00000000-0000-4000-8000-000000000001';
  const correctionRequests = [
    trainer.request.patch('/api/academic/progress/correction', { data: { enrollmentId: fakeId, topicId: fakeId, status: 'IN_PROGRESS', progressPercent: 50, reason: 'Browser security verification' } }),
    trainer.request.patch(`/api/academic/attendance/${fakeId}/correction`, { data: { status: 'PRESENT', reason: 'Browser security verification' } }),
    trainer.request.patch(`/api/academic/assessments/${fakeId}/results/correction`, { data: { enrollmentId: fakeId, marksObtained: 1, feedback: 'test', reason: 'Browser security verification' } }),
  ];
  for (const pending of correctionRequests) expect((await pending).status()).toBe(403);
  const trainerFounderApi = await trainer.request.get('/api/academic/trainers');
  expect(trainerFounderApi.status()).toBe(403);

  founderSession = await signIn(browser, credentials.founder.email, credentials.founder.password, 'FOUNDER');
  const founder = founderSession.page;
  founder.on('console', message => { if (message.type() === 'error') browserConsole.errors += 1; });
  founder.on('pageerror', () => { browserConsole.pageErrors += 1; });
  await founder.goto('/education/academic-setup');
  await expect(founder.getByRole('heading', { name: 'Academic setup', exact: true })).toBeVisible();
  const tabs = ['Courses & Curriculum', 'Training Batches', 'Students & Enrollment', 'Trainer Assignments', 'Training Sessions', 'Attendance', 'Progress & Assessments', 'Training Reports'];
  for (const label of tabs) {
    const tab = founder.getByRole('tab', { name: label, exact: true });
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    mark(`PASS Founder tab ${label}`);
  }
  console.log('PASS: all eight Founder Academic Setup tabs opened');
  await founder.getByRole('tablist', { name: 'Academic setup sections' }).screenshot({ path: 'test-results/founder-acceptance-tabs.png' });
  const founderBatches = await jsonGet(founder, '/api/academic/batches');
  await jsonGet(founder, '/api/academic/courses');
  await jsonGet(founder, '/api/academic/students');
  await jsonGet(founder, '/api/academic/trainers');
  await jsonGet(founder, '/api/academic/sessions');
  await jsonGet(founder, '/api/academic/assignments');
  await jsonGet(founder, '/api/academic/progress');
  await jsonGet(founder, '/api/academic/reports');

  const assignedIds = new Set((trainerBatches.items ?? []).map((batch: { id: string }) => batch.id));
  const unassigned = (founderBatches.items ?? []).find((batch: { id: string }) => !assignedIds.has(batch.id));
  if (unassigned) {
    expect((await trainer.request.get(`/api/academic/batches/${unassigned.id}`, { timeout: 15_000 })).status()).toBe(404);
    const restrictedResponse = await trainer.request.get(`/api/academic/students?batchId=${encodeURIComponent(unassigned.id)}`, { timeout: 15_000 });
    expect(restrictedResponse.status()).toBe(200);
    const restrictedStudents = await restrictedResponse.json();
    expect(restrictedStudents.items).toHaveLength(0);
  }

  const founderDashboard = await founder.request.get('/api/academic/dashboard');
  expect(founderDashboard.status()).toBe(200);
  const dashboard = await founderDashboard.json();
  expect(dashboard.identity.roles).toContain('FOUNDER');
  await founder.goto('/trainer/dashboard');
  await expect(founder.getByRole('heading').first()).toBeVisible();
  await founder.goto('/trainer/workspace');
  await expect(founder.getByRole('navigation', { name: 'Trainer pages' })).toHaveCount(0);

  console.log(JSON.stringify({
    evidence: 'authenticated browser preflight',
    trainer: { role: 'TRAINER', batches: trainerBatches.items.length, students: trainerStudents.items.length, sessions: trainerSessions.items.length, progressBatches: trainerProgress.items?.length ?? 0, assessments: trainerAssessments.items.length, reportBatches: trainerReports.items.length, contactFieldsExposed: false, founderCorrectionDenials: correctionRequests.length, assignmentManagementDenied: deniedAssignments.status() === 403, unassignedBatchTested: Boolean(unassigned) },
    founder: { role: 'FOUNDER', batches: founderBatches.items.length, academicTabs: tabs.length, dashboardIdentityVerified: true },
    browserConsole,
  }));

  } finally {
    for (const session of [trainerSession, founderSession]) {
      if (!session) continue;
      try { await session.page.request.post('/api/auth/logout', { timeout: 3_000, headers: { Origin: new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000').origin, Accept: 'application/json' } }); } catch { /* best-effort session cleanup */ }
      try { await session.context.close(); } catch { /* Playwright may already have closed a failed context. */ }
    }
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { isTrainerRoute } from './trainer-workspace';

const ROOT = process.env.AWFISHUB_TEST_ROOT ?? path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

test('Founder Trainer department route restores the retained overview through the normal Education shell', () => {
  assert.equal(isTrainerRoute('/trainer/dashboard'), false);
  assert.equal(isTrainerRoute('/trainer/workspace'), true);
  const catchall = source('src/app/[...slug]/page.tsx');
  assert.match(catchall, /pathname === '\/trainer\/dashboard'\) return <FounderTrainerDepartmentOverview \/>/);
  assert.match(catchall, /if \(pathname\.startsWith\('\/trainer\/'\)\) redirect\('\/trainer\/workspace'\)/);
  const routeShell = source('src/components/auth-shell/RouteShell.tsx');
  assert.match(routeShell, /isTrainerRoute\(pathname\)\s*\?\s*children\s*:\s*<AppProvider><AppLayout>/);
  const home = source('src/app/page.tsx');
  assert.match(home, /resolution\.dashboard === 'TRAINER'[\s\S]*?<TrainerWorkspaceRedirect \/>/);
  const boundaries = source('docs/product-architecture/14_WORKSPACE_SHELL_BOUNDARIES.md');
  assert.match(boundaries, /must never remove, replace, or redirect an existing Founder-facing department overview/);
});

test('Founder overview verifies the Founder identity and makes retained fixture data explicit', () => {
  const route = source('src/components/trainer/FounderTrainerDepartmentOverview.tsx');
  assert.match(route, /identity\?\.eligible !== true \|\| !isFounder/);
  assert.match(route, /TrainerDashboard/);
  assert.match(route, /LiveAcademicSnapshot/);
  assert.match(route, /fetch\('\/api\/academic\/dashboard'/);
  assert.match(route, /Organization-wide values from current academic records/);
  const overview = source('src/components/trainer/TrainerDashboard.tsx');
  assert.match(overview, /Trainer Department Overview/);
  assert.match(overview, /Prototype overview/);
  assert.match(overview, /existing LMS demo fixtures/);
  assert.match(overview, /education\/academic-setup/);
});

test('Founder overview changes do not weaken the independent Trainer workspace access guard', () => {
  const layout = source('src/components/trainer/TrainerWorkspaceLayout.tsx');
  assert.match(layout, /identity\.roles\.includes\('TRAINER'\)/);
  assert.match(layout, /resolution\.dashboard === 'TRAINER'/);
  assert.match(layout, /Trainer workspace access denied/);
});

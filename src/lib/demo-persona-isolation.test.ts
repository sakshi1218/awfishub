// Run: node --import tsx --test src/lib/demo-persona-isolation.test.ts
// M14 completion: the demo persona (AppContext) is presentation-only mock state. It is off by default, has no
// privileged default, can be activated only by a signed-in AND eligible identity, never reaches AuthContext / APIs, and every
// persona consumer reads it only through AppContext's demo-preview boundary. Offline: source guards + mock data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { MOCK_DOCUMENTS } from '../data/mock/operations';
import { MOCK_EMPLOYEES } from '../data/mock/employees';
import { canEmployeeViewDocument } from './employeeAccess';
import { requiresDemoPersona } from './demo-persona-routes';
import type { Employee } from '../types';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const code = (rel: string) => read(rel).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? (name === 'api' || name === 'node_modules' ? [] : walk(p)) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
const APP = code('src/context/AppContext.tsx');

test('guard: no default privileged persona; the persona state starts as the neutral placeholder', () => {
  assert.doesNotMatch(APP, /useState<RoleType>\(\s*'(CHAIRPERSON|DIRECTOR|OPERATION_HEAD)'\s*\)/);
  assert.doesNotMatch(APP, /getDefaultEmployee\(\s*'CHAIRPERSON'\s*,\s*MOCK_EMPLOYEES\s*\)/);
  assert.match(APP, /useState<RoleType>\(NO_DEMO_PERSONA\.role\)/);
  assert.match(APP, /useState<Employee>\(NO_DEMO_PERSONA\)/);
  // A distinct neutral sentinel, never a real persona role (STAFF, INTERN, ... would activate employee workflows).
  assert.match(APP, /export const NO_PERSONA_ROLE = 'NO_PERSONA' as unknown as RoleType;/);
  assert.match(APP, /const NO_DEMO_PERSONA: Employee = \{[\s\S]*?role: NO_PERSONA_ROLE,/);
  const neutral = APP.slice(APP.indexOf('const NO_DEMO_PERSONA'), APP.indexOf('};', APP.indexOf('const NO_DEMO_PERSONA')));
  assert.doesNotMatch(neutral, /'(CHAIRPERSON|DIRECTOR|OPERATION_HEAD|TEAM_LEAD|FACULTY|STAFF|INTERN|EMPLOYEE)'/);
  assert.match(APP, /id:\s*'NO-DEMO-PERSONA'/);
  assert.ok(!MOCK_EMPLOYEES.some((e) => e.id === 'NO-DEMO-PERSONA'), 'the placeholder id matches no mock employee');
  assert.ok(!MOCK_EMPLOYEES.some((e) => (e.role as string) === 'NO_PERSONA'), 'the sentinel role matches no mock employee');
});

test('guard: demo preview is off by default and honoured only for a signed-in AND eligible identity', () => {
  assert.match(APP, /\[demoPreviewRequested, setDemoPreview\] = useState\(false\)/);
  assert.match(APP, /const \{ status: authStatus, identity: authIdentity \} = useAuth\(\);/);
  assert.match(APP, /const previewEligible = authStatus === 'signed-in' && authIdentity\?\.eligible === true;/);
  assert.match(APP, /const demoPreview = demoPreviewRequested && previewEligible;/);
  // Losing eligibility ends the preview; it does not resume without a new explicit choice.
  assert.match(APP, /if \(!previewEligible\) setDemoPreview\(false\);/);
  // A signed-in-only gate is not accepted anywhere.
  assert.doesNotMatch(APP, /demoPreviewRequested && authStatus === 'signed-in'|if \(authStatus !== 'signed-in'\) return;/);
  assert.match(code('src/components/layout/Navbar.tsx'), /const canPreview = authStatus === 'signed-in' && authIdentity\?\.eligible === true;/);
  assert.match(code('src/context/useDashboardPresentation.ts'), /app\.demoPreview && auth\.status === 'signed-in' && auth\.identity\?\.eligible === true/);
  assert.match(APP, /const currentRole: RoleType = demoPreview \? personaRole : NO_DEMO_PERSONA\.role;/);
  assert.match(APP, /const currentEmployee: Employee = demoPreview \? personaEmployee : NO_DEMO_PERSONA;/);
  // Consumers only ever receive the derived values: the raw persona state is never named currentRole/currentEmployee.
  assert.doesNotMatch(APP, /const \[(currentRole|currentEmployee)\b/);
  // Every activation path (Navbar persona list -> switchRole; organization preview and Admin simulated login ->
  // switchEmployee) refuses a non-eligible identity before activating anything.
  for (const fn of ['switchRole', 'switchEmployee']) {
    const body = APP.slice(APP.indexOf(`const ${fn} = `), APP.indexOf('};', APP.indexOf(`const ${fn} = `)));
    assert.match(body, /if \(!previewEligible\) return;/, fn);
    assert.ok(body.indexOf('!previewEligible') < body.indexOf('setDemoPreview(true)'), `${fn} checks eligibility first`);
  }
  assert.equal((APP.match(/setDemoPreview\(true\)/g) ?? []).length, 2, 'only switchRole and switchEmployee activate the preview');
});

test('guard: demo state never flows into authenticated identity, permissions or API calls', () => {
  assert.doesNotMatch(APP, /fetch\(|XMLHttpRequest|\/api\/|localStorage|sessionStorage/);
  // AppContext only READS the auth status and identity eligibility; it never refreshes or changes the real identity.
  assert.match(APP, /const \{ status: authStatus, identity: authIdentity \} = useAuth\(\);/);
  // The identity is read only to require eligibility, never merely destructured.
  assert.match(APP, /const previewEligible = authStatus === 'signed-in' && authIdentity\?\.eligible === true;/);
  assert.equal((APP.match(/\bauthIdentity\b/g) ?? []).length, 2, 'authIdentity is used only in the eligibility condition');
  assert.doesNotMatch(APP, /\brefresh\(|setState\(|fetchSessionIdentity/);
  for (const rel of ['src/context/AuthContext.tsx', 'src/lib/session-identity-client.ts', 'src/lib/dashboard-mapping.ts']) {
    assert.doesNotMatch(code(rel), /AppContext|useApp\b|currentRole|currentEmployee|demoPreview/, rel);
  }
});

test('guard: real mode grants no Chairperson/Director/Admin presentation; only FOUNDER -> FounderDashboard', () => {
  const hook = code('src/context/useDashboardPresentation.ts');
  const real = hook.slice(hook.indexOf("mode: 'real'"));
  for (const flag of ['founderExperience', 'directorExperience', 'operationHeadExperience', 'adminConsole', 'staffWorkspace', 'accountsSidebar']) {
    assert.match(real, new RegExp(`${flag}: false,`), flag);
  }
  assert.match(real, /founderDashboard: founder,/);
  assert.match(hook, /resolution\.kind === 'mapped' && resolution\.dashboard === 'FOUNDER'/);
});

test('guard: every persona consumer reads the persona only through AppContext (no private persona source)', () => {
  const files = [...walk(path.join(ROOT, 'src/app')), ...walk(path.join(ROOT, 'src/components')), ...walk(path.join(ROOT, 'src/modules'))];
  const offenders: string[] = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const rel = path.relative(ROOT, f);
    if (/useState<RoleType>\(\s*'(CHAIRPERSON|DIRECTOR|OPERATION_HEAD)'\s*\)/.test(src)) offenders.push(`${rel} (privileged default role)`);
    if (/localStorage[^;]*(currentRole|currentEmployee|persona|active_user)/i.test(src)) offenders.push(`${rel} (persisted persona)`);
    if (/MOCK_EMPLOYEES\.find\([^)]*AWF-EMP-001/.test(src)) offenders.push(`${rel} (hard-coded Founder persona)`);
  }
  assert.deepEqual(offenders, []);
});

test('guard: persona-specific "my" pages render only inside an active demo preview', () => {
  for (const rel of ['src/app/my-profile/page.tsx', 'src/app/my-learning/page.tsx', 'src/app/my-projects/page.tsx']) {
    assert.match(code(rel), /if \(!demoPreview \|\| currentEmployee\.role !== 'STAFF'\)/, rel);
  }
});

test('guard: every route whose page tree reads the persona identity is gated outside an eligible preview', () => {
  const PERSONA = /\b(currentEmployee|currentRole|getVisibleTasksForCurrentUser|getVisibleEmployees|getDirectorAllowedDepartments)\b/;
  // Reviewed exceptions: see src/lib/demo-persona-routes.ts.
  const EXCEPTIONS = new Set(['/accounts', '/innovation', '/settings', '/', '/dashboard', '/overview']);
  const appDir = path.join(ROOT, 'src/app');
  const pages = walk(appDir).filter((f) => /[\\/]page\.tsx$/.test(f));
  const ungated: string[] = [];
  for (const page of pages) {
    const route = '/' + path.relative(appDir, path.dirname(page)).split(path.sep).join('/');
    const normalized = route === '/.' || route === '/' ? '/' : route;
    if (normalized.includes('[')) continue; // catch-all route: no persona use
    // The page plus the components/modules it imports directly.
    const src = readFileSync(page, 'utf8');
    const deps = Array.from(src.matchAll(/from '@\/((?:components|modules)\/[^']+)'/g)).map((m) => m[1]);
    const tree = [src, ...deps.flatMap((d) => [`src/${d}.tsx`, `src/${d}.ts`].filter((p) => statSync(path.join(ROOT, p), { throwIfNoEntry: false })).map((p) => read(p)))].join('\n');
    if (!PERSONA.test(tree) || EXCEPTIONS.has(normalized)) continue;
    if (!requiresDemoPersona(normalized)) ungated.push(normalized);
  }
  assert.deepEqual(ungated, []);
  for (const route of ['/attendance', '/leave', '/documents', '/meetings', '/notifications', '/my-tasks', '/my-profile', '/my-learning', '/my-projects', '/daily-reports', '/telecaller', '/campaigns', '/media', '/tasks', '/assets']) {
    assert.ok(requiresDemoPersona(route) && requiresDemoPersona(`${route}/x`), route);
  }
  for (const route of ['/', '/dashboard', '/overview', '/accounts', '/login', '/my-taskss']) assert.equal(requiresDemoPersona(route), false, route);
});

test('guard: AppLayout replaces gated routes with an explicit state whenever demo preview is not active', () => {
  const layout = code('src/components/layout/AppLayout.tsx');
  assert.match(layout, /const personaRouteBlocked = mode !== 'demo' && requiresDemoPersona\(pathname\);/);
  assert.match(layout, /\{personaRouteBlocked \? \(\s*<DashboardAccessState kind=\{blockedStateKind\}/);
  assert.match(layout, /resolution\.kind === 'mapped' \|\| resolution\.kind === 'unsupported' \? 'preview-required' : resolution\.kind/);
});

test('guard: settings never selects a persona role as the current user outside preview', () => {
  const settings = code('src/app/settings/page.tsx');
  assert.match(settings, /useState<RoleType>\(demoPreview \? currentRole : ROLES\[0\]\)/);
  assert.match(settings, /selectedEmployee\?\.role \?\? selectedRole/);
});

test('placeholder: department and team filters expose no Department Only or Confidential document', () => {
  const field = (name: string) => APP.match(new RegExp(`const NO_DEMO_PERSONA[\\s\\S]*?${name}:\\s*'([^']*)'`))?.[1] ?? '';
  const placeholder = { name: field('name'), department: field('department'), team: field('team') } as Employee;
  assert.ok(placeholder.name && placeholder.department && placeholder.team, 'non-empty strings (an empty team would match every module)');
  const visible = MOCK_DOCUMENTS.filter((d) => canEmployeeViewDocument(placeholder, d));
  assert.deepEqual(visible.filter((d) => d.classification !== 'Public Internal').map((d) => d.id), []);
});

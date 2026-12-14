// Run: node --import tsx --test src/lib/workspace-sidebar-boundaries.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { requiresDemoPersona } from './demo-persona-routes';

const ROOT = process.env.AWFISHUB_TEST_ROOT ?? path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

test('verified Founder navigation exposes FDP & STP using founderDashboard, not demo-only founderExperience', () => {
  const sidebar = source('src/components/layout/Sidebar.tsx');
  assert.match(sidebar, /founderDashboard:\s*isFounderDashboard/);
  const fdpItem = sidebar.match(/\{ label: 'FDP & STP',[^\r\n]*\}/)?.[0] ?? '';
  assert.match(fdpItem, /href:\s*'\/fdp-sessions'/);
  assert.match(fdpItem, /visible:\s*isFounderDashboard/);
  assert.doesNotMatch(fdpItem, /visible:\s*isChairperson/);

  const sections = sidebar.slice(sidebar.indexOf('const navSections'), sidebar.indexOf('const adminNavSections'));
  assert.match(sections, /Programs & Opportunities'[\s\S]*?\['FDP & STP', 'Placement Drives', 'Events & Expos'\]/);
});

test('FDP & STP sidebar entry opens the existing FDP/STP page without replacing its UI', () => {
  const page = source('src/app/fdp-sessions/page.tsx');
  assert.match(page, /SalesView defaultTab="FDP" fdpOnly/);
  const fdpViewSource = source('src/modules/crm/SalesView.tsx');
  assert.match(fdpViewSource, /\['FDP', 'STP'\] as const/);
  assert.match(fdpViewSource, /Search \$\{activeSectionMeta\.label\.toLowerCase\(\)\}/);
  assert.match(fdpViewSource, /title: f\.collegeName/);
  assert.match(fdpViewSource, /status: f\.status/);
  assert.match(fdpViewSource, /\['Topic', f\.sessionTitle\]/);
  assert.match(fdpViewSource, /sectionRecords\.map\(\(item\)/);
  assert.match(fdpViewSource, /openIds\[item\.id\]/);
});

test('Education sidebar keeps nearby items and business-pillar navigation is unchanged', () => {
  const sidebar = source('src/components/layout/Sidebar.tsx');
  assert.match(sidebar, /label:\s*'Placement Drives',[\s\S]*?href:\s*'\/placement-drives',[\s\S]*?visible:\s*isChairperson/);
  assert.match(sidebar, /label:\s*'Events & Expos',[\s\S]*?href:\s*'\/events'/);
  assert.match(sidebar, /href:\s*'\/innovation'/);
  assert.match(sidebar, /href:\s*'\/tech'/);
  const employee = source('src/components/employee/EmployeeWorkspaceLayout.tsx');
  assert.doesNotMatch(employee, /FDP & STP|placement-drives|\/innovation|\/tech/);
});

test('Founder Academic Setup appears above LMS in Learning & Development and uses the verified identity', () => {
  const sidebar = source('src/components/layout/Sidebar.tsx');
  assert.match(sidebar, /canSeeAcademicSetup\s*=\s*mode === 'real' && authStatus === 'signed-in' && identity\?\.eligible === true && identity\.roles\.includes\('FOUNDER'\)/);
  assert.match(sidebar, /label: 'Academic Setup', href: '\/education\/academic-setup', icon: BookOpen, visible: canSeeAcademicSetup/);
  assert.match(sidebar, /\['Academic Setup', 'LMS Dashboard', 'Workshops'\]/);
  assert.match(sidebar, /pathname === item\.href \|\| pathname\.startsWith\(item\.href \+ '\/'\)/);
  assert.equal(requiresDemoPersona('/education/academic-setup'), true);
  const page = source('src/components/education/AcademicSetup.tsx');
  assert.match(page, /status === 'signed-in' && identity\?\.eligible && identity\.roles\.includes\('FOUNDER'\)/);
});

test('Employee workspace never mounts the Education sidebar or mock persona shell', () => {
  const routeShell = source('src/components/auth-shell/RouteShell.tsx');
  assert.match(routeShell, /isEmployeeWorkspacePath\(pathname\)\s*\|\|\s*isTrainerRoute\(pathname\)[\s\S]*?\?\s*children\s*:\s*<AppProvider><AppLayout>/);
  const employeeLayout = source('src/components/employee/EmployeeWorkspaceLayout.tsx');
  assert.match(employeeLayout, /identity\.roles\.includes\('EMPLOYEE'\)/);
  assert.match(employeeLayout, /Verifying employee workspace access/);
  assert.doesNotMatch(employeeLayout, /MindLyft|Mock UI State|Business Pillars/);
});

test('direct FDP/STP navigation retains the existing verified-Founder/demo boundary', () => {
  assert.equal(requiresDemoPersona('/fdp-sessions'), true);
  assert.equal(requiresDemoPersona('/fdp-sessions/details'), true);
  const appLayout = source('src/components/layout/AppLayout.tsx');
  assert.match(appLayout, /mode !== 'demo' && !isFounder && requiresDemoPersona\(pathname\)/);
  const route = source('src/app/fdp-sessions/page.tsx');
  assert.match(route, /SalesView defaultTab="FDP" fdpOnly/);
});

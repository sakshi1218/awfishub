import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

test('employee daily reports use own identity, supported report APIs and existing submit permission', () => {
  const page = source('src/app/employee/workspace/reports/page.tsx');
  assert.match(page, /dailyreports\.view/);
  assert.match(page, /dailyreports\.submit/);
  assert.match(page, /\/api\/daily-reports/);
  assert.match(page, /EMPLOYEE_DASHBOARD_REFRESH_EVENT/);
  assert.doesNotMatch(page, /EmployeeWorkspaceUnavailable|localStorage|sessionStorage/);
  assert.doesNotMatch(page, /reviewStatus\s*:/);
});

test('employee tasks query only assigned tasks and update only assignee fields', () => {
  const page = source('src/app/employee/workspace/tasks/page.tsx');
  assert.match(page, /tasks\.view/);
  assert.match(page, /tasks\.update_assigned/);
  assert.match(page, /mine=assigned/);
  assert.match(page, /progressPercentage/);
  assert.match(page, /\/comments/);
  assert.doesNotMatch(page, /EmployeeWorkspaceUnavailable|localStorage|sessionStorage/);
  assert.doesNotMatch(page, /assignedToId|assignedById|action\s*:\s*['"](?:APPROVE|REQUEST_CHANGES|CANCEL|REOPEN)/);
});

test('employee meetings use authorized listing and detail endpoints without creation', () => {
  const page = source('src/app/employee/workspace/meetings/page.tsx');
  assert.match(page, /meetings\.view/);
  assert.match(page, /\/api\/meetings/);
  assert.match(page, /scheduledAt/);
  assert.doesNotMatch(page, /EmployeeWorkspaceUnavailable|localStorage|sessionStorage/);
  assert.doesNotMatch(page, /method:\s*['"]POST['"]|Create meeting|New meeting/i);
});

test('employee notifications use own scoped API, supported read mutations and employee workflow links', () => {
  const page = source('src/app/employee/workspace/notifications/page.tsx');
  assert.match(page, /notifications\.view_own/);
  assert.match(page, /\/api\/notifications/);
  assert.match(page, /isRead/);
  assert.match(page, /EMPLOYEE_DASHBOARD_REFRESH_EVENT/);
  assert.match(page, /employee\/workspace\/(?:tasks|meetings|leave|reports|attendance)/);
  assert.doesNotMatch(page, /EmployeeWorkspaceUnavailable|localStorage|sessionStorage/);
  assert.doesNotMatch(page, /window\.open|href=\{notification\.linkUrl/);
});

test('verified employee sidebar unread badge is sourced from the own notifications API', () => {
  const sidebar = source('src/components/layout/Sidebar.tsx');
  const dashboard = source('src/components/dashboard/EmployeeDashboardOverview.tsx');
  assert.match(sidebar, /\/api\/notifications\?unread=true/);
  assert.match(sidebar, /EMPLOYEE_DASHBOARD_REFRESH_EVENT/);
  assert.match(sidebar, /employeeUnreadCount/);
  assert.match(dashboard, /unreadCount/);
  assert.match(dashboard, /addEventListener\(EMPLOYEE_DASHBOARD_REFRESH_EVENT/);
});

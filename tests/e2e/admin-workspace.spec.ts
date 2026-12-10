import { test, expect, type Page, type Response } from '@playwright/test';

// Run from the repository root, using the same origin as authenticate-admin.ts.
// Never print or upload the storage-state file. No API mocks or database writes.
const origin = process.env.ADMIN_QA_BASE_URL || 'http://localhost:3000';
test.use({
  baseURL: origin,
  storageState: '.auth/admin.json',
  viewport: { width: 1440, height: 1000 },
  trace: 'off',
  screenshot: 'off',
  video: 'off',
});

type Employee = { id: string; employeeId: string; name: string; designation: string; status: string; department: { id: string; name: string } | null };
type Role = { id: string; name: string; code: string; permissions: { code: string; scope: string }[] };
type AuditEntry = { id: string; action: string; entityId: string; userId?: string | null };
type AuditResult = { entries: AuditEntry[]; total: number; page: number; pageSize: number };

function apiResponse(page: Page, path: string, matches?: (url: URL) => boolean) {
  return page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === new URL(origin).origin && url.pathname === path &&
      response.request().method() === 'GET' && (!matches || matches(url));
  }, { timeout: 30_000 });
}

async function readJson<T>(response: Response): Promise<T> {
  expect(response.ok(), `Authorized GET ${new URL(response.url()).pathname} returned ${response.status()}`).toBe(true);
  return await response.json() as T;
}

async function load<T>(page: Page, route: string, api: string): Promise<T> {
  const pending = apiResponse(page, api);
  await page.goto(route);
  const response = await pending;
  await expect(page).toHaveURL(new URL(route, origin).href);
  await expect(page.getByRole('navigation', { name: 'Administrator pages', exact: true })).toBeVisible();
  return readJson<T>(response);
}

const directory = (page: Page) => page.getByRole('region', { name: 'User Directory', exact: true });
const rolesRegion = (page: Page) => page.getByRole('region', { name: 'Roles & Access', exact: true });
const auditRegion = (page: Page) => page.getByRole('region', { name: 'Audit History', exact: true });
const directoryRows = (page: Page) => directory(page).getByRole('table').locator('tbody tr');
const countLabel = (n: number) => `${n} matching ${n === 1 ? 'record' : 'records'} in your authorized results`;
const readOnlyControls = /^(assign role|revoke role|grant access|revoke access|grant department access|revoke department access|create role|edit role|delete role|verify identity|link account)(\b|$)/i;

async function loadDirectory(page: Page) {
  const employees = await load<Employee[]>(page, '/admin/users', '/api/employees');
  expect(Array.isArray(employees)).toBe(true);
  await expect(directory(page)).toBeVisible();
  if (employees.length) {
    await expect(directory(page).getByText(countLabel(employees.length), { exact: true })).toBeVisible();
  } else {
    await expect(directory(page).getByText('No employee records', { exact: true })).toBeVisible();
  }
  return employees;
}

async function loadRoles(page: Page) {
  const data = await load<{ roles: Role[] }>(page, '/admin/roles', '/api/rbac/roles');
  expect(Array.isArray(data.roles)).toBe(true);
  await expect(rolesRegion(page)).toBeVisible();
  return data.roles;
}

async function loadAudit(page: Page) {
  const data = await load<AuditResult>(page, '/admin/audit', '/api/rbac/audit');
  expect(Array.isArray(data.entries)).toBe(true);
  await expect(auditRegion(page).getByText('Records for selected action', { exact: true })).toBeVisible();
  return data;
}

test.describe('Verified Administrator — read-only functional QA', () => {
  test('overview uses authorized employee API and navigation links', async ({ page }) => {
    const employees = await load<Employee[]>(page, '/admin', '/api/employees');
    expect(Array.isArray(employees)).toBe(true);
    const main = page.getByRole('main');
    for (const href of ['/admin/users', '/admin/roles', '/admin/audit']) {
      await expect(main.locator(`a[href="${href}"]`)).toBeVisible();
    }
    // Exact metric-card labels and values require the latest overview source.
    await expect(page.getByRole('banner').getByRole('button', { name: /^Notifications/i })).toHaveCount(0);
    await expect(main.getByRole('button', { name: readOnlyControls })).toHaveCount(0);
  });

  test('sidebar navigates all four pages with active indicators and header titles', async ({ page }) => {
    test.setTimeout(120_000);
    // Wait for the client-side employee request before exercising Next.js links.
    await load<Employee[]>(page, '/admin', '/api/employees');
    const nav = page.getByRole('navigation', { name: 'Administrator pages', exact: true });
    for (const [name, path] of [['User Directory', '/admin/users'], ['Roles & Access', '/admin/roles'], ['Audit History', '/admin/audit'], ['Overview', '/admin']]) {
      const link = nav.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', path);
      await link.click();
      // Retain actual link navigation; allow cold Next.js dev routes to compile.
      await expect(page).toHaveURL(new URL(path, origin).href, { timeout: 20_000 });
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(page.getByRole('banner').getByText(name, { exact: true })).toBeVisible();
      await expect(page.getByRole('banner').getByRole('button', { name: /^Notifications/i })).toHaveCount(0);
    }
  });

  test('directory matches live count, searches by code and clears no-match state', async ({ page }) => {
    const employees = await loadDirectory(page);
    test.skip(!employees.length, 'No authorized employee records to search.');
    const region = directory(page);
    const employee = employees[0];
    await region.getByRole('searchbox', { name: 'Search', exact: true }).fill(employee.employeeId);
    const expected = employees.filter(e => [e.employeeId, e.name, e.designation].some(v => (v ?? '').toLowerCase().includes(employee.employeeId.toLowerCase())));
    await expect(region.getByText(countLabel(expected.length), { exact: true })).toBeVisible();
    await region.getByRole('searchbox', { name: 'Search', exact: true }).fill('__qa_no_matching_employee_8f3a__');
    await expect(region.getByText('No matching employees', { exact: true })).toBeVisible();
    await region.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await expect(region.getByText(countLabel(employees.length), { exact: true })).toBeVisible();
    await expect(directoryRows(page)).toHaveCount(Math.min(10, employees.length));
  });

  test('directory status filter and code sorting match live results', async ({ page }) => {
    test.setTimeout(60_000);
    const employees = await loadDirectory(page);
    const status = employees.find(e => e.status)?.status;
    test.skip(!status, 'No employee employment status available.');
    const region = directory(page);
    await region.getByRole('combobox', { name: /^Employment status\b/i }).selectOption(status!);
    const matching = employees.filter(e => e.status === status);
    await expect(region.getByText(countLabel(matching.length), { exact: true })).toBeVisible();
    await region.getByRole('button', { name: 'Clear filters', exact: true }).click();
    for (const direction of ['asc', 'desc'] as const) {
      await region.getByRole('combobox', { name: /^Sort\b/i }).selectOption(`employeeId:${direction}`);
      const sorted = [...employees].sort((a, b) => a.employeeId.localeCompare(b.employeeId) * (direction === 'asc' ? 1 : -1));
      await expect(directoryRows(page).locator('th p:nth-child(2)')).toHaveText(sorted.slice(0, 10).map(e => e.employeeId));
    }
  });

  test('directory department filter uses returned department assignments', async ({ page }) => {
    const employees = await loadDirectory(page);
    const department = employees.find(e => e.department)?.department;
    test.skip(!department, 'No assigned departments available in authorized results.');
    await directory(page).getByRole('combobox', { name: /^Department\b/i }).selectOption(department!.id);
    await expect(directory(page).getByText(countLabel(employees.filter(e => e.department?.id === department!.id).length), { exact: true })).toBeVisible();
  });

  test('directory pagination and page size', async ({ page }) => {
    test.setTimeout(60_000);
    const employees = await loadDirectory(page);
    test.skip(!employees.length, 'No authorized employee records.');
    const region = directory(page);
    const nav = region.getByRole('navigation', { name: 'Employee directory pagination' });
    await expect(nav.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await region.getByRole('combobox', { name: /^Rows per page\b/i }).selectOption('25');
    await expect(directoryRows(page)).toHaveCount(Math.min(25, employees.length));
    await region.getByRole('combobox', { name: /^Rows per page\b/i }).selectOption('10');
    if (employees.length <= 10) {
      await expect(nav.getByRole('button', { name: 'Next' })).toBeDisabled();
      test.info().annotations.push({ type: 'coverage limitation', description: 'Multiple pages require more than 10 authorized employee records.' });
      return;
    }
    await nav.getByRole('button', { name: 'Next' }).click();
    await expect(nav.getByText(`Page 2 of ${Math.ceil(employees.length / 10)}`, { exact: true })).toBeVisible();
    await expect(directoryRows(page)).toHaveCount(Math.min(10, employees.length - 10));
    await nav.getByRole('button', { name: 'Previous' }).click();
    await expect(nav.getByText(`Page 1 of ${Math.ceil(employees.length / 10)}`, { exact: true })).toBeVisible();
  });

  test('View Access requests the selected employee UUID through the authorized API', async ({ page }) => {
    const employees = await loadDirectory(page);
    test.skip(!employees.length, 'No employee to inspect.');
    const employee = employees[0];
    await directory(page).getByRole('searchbox', { name: 'Search', exact: true }).fill(employee.employeeId);
    const button = directory(page).getByRole('button', { name: `View Access for ${employee.name} (${employee.employeeId})`, exact: true });
    const pending = apiResponse(page, `/api/rbac/employees/${employee.id}`);
    await button.click();
    await readJson<unknown>(await pending);
    // The access-panel source was not supplied; panel content/close need separate assertions.
    await expect(page.getByRole('main').getByRole('button', { name: readOnlyControls })).toHaveCount(0);
  });

  test('roles expand, search and filter permissions by returned scope', async ({ page }) => {
    test.setTimeout(60_000);
    const roles = await loadRoles(page);
    const role = roles.find(r => r.permissions.length > 0);
    test.skip(!role, 'No role with permissions returned.');
    const region = rolesRegion(page);
    await region.getByPlaceholder('Role name or code').fill(role!.code);
    const expand = region.getByRole('button', { name: `View Details for ${role!.name}`, exact: true });
    await expand.click();
    const details = region.getByRole('region', { name: `${role!.name} role details`, exact: true });
    const collapse = region.getByRole('button', { name: `Hide Details for ${role!.name}`, exact: true });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(details.locator('li > code')).toHaveCount(role!.permissions.length);
    const permission = role!.permissions[0];
    await details.getByLabel('Search permissions', { exact: true }).fill(permission.code);
    await expect(details.locator('li > code').filter({ hasText: permission.code }).first()).toBeVisible();
    await details.getByLabel('Search permissions', { exact: true }).fill('__qa_no_matching_permission_8f3a__');
    await expect(details.getByText('No permissions match these filters.', { exact: true })).toBeVisible();
    await details.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await details.getByRole('combobox', { name: /^Authorization scope\b/i }).selectOption(permission.scope);
    await expect(details.locator('li > code')).toHaveCount(role!.permissions.filter(p => p.scope === permission.scope).length);
    await expect(details.getByRole('button', { name: readOnlyControls })).toHaveCount(0);
    await collapse.click();
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expect(details).toHaveCount(0);
  });

  test('audit current-page search and expandable record details', async ({ page }) => {
    const data = await loadAudit(page);
    test.skip(!data.entries.length, 'No audit entries on the loaded page.');
    const region = auditRegion(page);
    const records = region.getByRole('list', { name: 'RBAC audit entries', exact: true });
    await expect(records.getByRole('listitem')).toHaveCount(data.entries.length);
    const search = region.getByRole('searchbox', { name: 'Search this page', exact: true });
    await search.fill('__qa_no_matching_audit_8f3a__');
    await expect(region.getByText('No matching records on this page', { exact: true })).toBeVisible();
    await region.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await expect(records.getByRole('listitem')).toHaveCount(data.entries.length);
    const entry = records.getByRole('listitem').first();
    await expect(entry.getByText(data.entries[0].action, { exact: true })).toBeVisible();
    const details = entry.locator('details');
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open', '');
    await expect(details.getByText('Recorded change details', { exact: true })).toBeVisible();
    await expect(details.getByText(data.entries[0].entityId || 'Not provided', { exact: true }).first()).toBeVisible();
    await details.locator('summary').click();
    await expect(details).not.toHaveAttribute('open', '');
  });

  test('audit action filter requests server results', async ({ page }) => {
    test.setTimeout(60_000);
    const data = await loadAudit(page);
    const region = auditRegion(page);
    const filter = region.getByRole('combobox', { name: /^Action\b/i });
    await expect(filter).toHaveCount(1);
    await expect(filter).toBeVisible();
    await expect(filter.locator('option').nth(1)).toBeAttached();
    const values = await filter.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(Boolean));
    const action = data.entries.find(e => values.includes(e.action))?.action ?? values[0];
    expect(action, 'No action options returned by the UI').toBeTruthy();
    const pending = apiResponse(page, '/api/rbac/audit', url => url.searchParams.get('action') === action);
    await filter.selectOption(action);
    const filtered = await readJson<AuditResult>(await pending);
    expect(filtered.entries.every(e => e.action === action)).toBe(true);
    await expect(region.getByText('Records for selected action', { exact: true })).toBeVisible();
    if (filtered.entries.length) {
      await expect(region.getByRole('list', { name: 'RBAC audit entries' }).getByRole('listitem')).toHaveCount(filtered.entries.length);
    } else if (!filtered.total) {
      await expect(region.getByText('No audit records', { exact: true })).toBeVisible();
    }
  });

  test('audit pagination respects server total', async ({ page }) => {
    const data = await loadAudit(page);
    test.skip(!data.total, 'No audit records available for pagination.');
    const nav = auditRegion(page).getByRole('navigation', { name: 'Audit history pagination' });
    await expect(nav.getByRole('button', { name: 'Previous' })).toBeDisabled();
    if (data.total <= data.pageSize) {
      await expect(nav.getByRole('button', { name: 'Next' })).toBeDisabled();
      test.info().annotations.push({ type: 'coverage limitation', description: 'Multiple pages require more audit records than the server page size.' });
      return;
    }
    const pending = apiResponse(page, '/api/rbac/audit', url => url.searchParams.get('page') === '2');
    await nav.getByRole('button', { name: 'Next' }).click();
    const next = await readJson<AuditResult>(await pending);
    expect(next.page).toBe(2);
    await expect(nav.getByRole('button', { name: 'Previous' })).toBeEnabled();
  });
});

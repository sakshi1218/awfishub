import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

test('employee creation and profile editing load assignable departments from scoped form-options API', () => {
  const create = read('src/app/employees/new/page.tsx');
  const detail = read('src/components/hr/EmployeeDetail.tsx');
  assert.match(create, /fetch\('\/api\/employees\/form-options'/);
  assert.match(detail, /fetch\('\/api\/employees\/form-options'/);
  assert.doesNotMatch(detail, /fetch\('\/api\/departments'/);
  assert.match(detail, /departmentOptionsError/);
  assert.match(detail, /role="alert"[^>]*>[^<]*\{departmentOptionsError\}/);
});

test('form options and transfer service retain permission scope and server side destination checks', () => {
  const route = read('src/app/api/employees/form-options/route.ts');
  const creation = read('src/lib/employee-creation.ts');
  const mutations = read('src/lib/employee-mutations.ts');
  assert.match(route, /requirePermission\('employees\.manage'\)/);
  assert.match(route, /isActive: true/);
  assert.match(creation, /accessScope\(ctx, EMPLOYEE_CREATE_PERMISSION\)/);
  assert.match(mutations, /canAccessRecord\(ctx, EMPLOYEE_MANAGE_PERMISSION, \{ employeeIds: \[\], departmentIds: \[destinationId\] \}\)/);
  assert.match(mutations, /targetCheck\(ctx, 'transfer'\)/);
  assert.match(mutations, /reason: reason\.trim\(\)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Milestone 6I-2: the previously unauthenticated handlers must stay locked until RBAC lands. Phase 9.1 rebuilt attendance
// and leave on RBAC; Phase 9.3 rebuilt sales leads, colleges and visits (pinned below). Agreements, FDP and performance
// (business policy not approved) remain locked.

const LOCKED: Record<string, string[]> = {
  'sales/agreements': ['GET', 'POST', 'PUT'],
  'sales/fdp': ['GET', 'POST'],
  'sales/performance': ['GET'],
};

const routeFile = (route: string) => path.join(process.cwd(), 'src', 'app', 'api', route, 'route.ts');

/** A request whose every property access is recorded: a locked handler must not read anything. */
function trapRequest() {
  const touched: PropertyKey[] = [];
  const request = new Proxy(new Request('http://localhost/api/x?employeeId=E1', { method: 'POST', body: '{"a":1}' }), {
    get(target, prop) {
      touched.push(prop);
      return Reflect.get(target, prop);
    },
  });
  return { request, touched };
}

test('exactly 6 handlers are covered (13 before Phase 9.3 moved sales leads, colleges and visits to RBAC)', () => {
  assert.equal(Object.values(LOCKED).flat().length, 6);
});

// Phase 9.1: the core-operations routes are rebuilt on RBAC. Each exports exactly these methods, delegates to the service
// layer in src/lib/ops (which resolves the actor from the verified session), and contains no inline data access.
const OPS_ROUTES: Record<string, string[]> = {
  attendance: ['GET', 'POST'],
  'attendance/corrections': ['GET', 'POST'],
  'attendance/corrections/[id]': ['PATCH'],
  leave: ['GET', 'POST'],
  'leave/[id]': ['GET', 'PATCH'],
  tasks: ['GET', 'POST'],
  'tasks/[id]': ['GET', 'PATCH'],
  'tasks/[id]/comments': ['POST'],
  'daily-reports': ['GET', 'POST'],
  'daily-reports/[id]': ['PATCH'],
  meetings: ['GET', 'POST'],
  'meetings/[id]': ['GET', 'PATCH'],
  'meetings/[id]/participants': ['PATCH'],
  'meetings/[id]/action-items': ['POST'],
  'meetings/action-items/[id]': ['PATCH'],
  // Phase 9.2
  notifications: ['GET', 'PATCH'],
  reports: ['GET'],
  'rbac/roles': ['GET'],
  'rbac/audit': ['GET'],
  'rbac/employees/[id]': ['GET'],
  'rbac/employees/[id]/roles': ['POST'],
  'rbac/employees/[id]/verify-identity': ['GET', 'POST'],
  'rbac/employees/[id]/department-grants': ['POST'],
  'rbac/assignments/[id]': ['PATCH'],
  'rbac/department-grants/[id]': ['PATCH'],
  // Phase 9.3
  'sales/leads': ['GET', 'POST'],
  'sales/leads/[id]': ['GET', 'PATCH'],
  'sales/leads/[id]/followups': ['POST'],
  'sales/colleges': ['GET', 'POST'],
  'sales/colleges/[id]': ['GET', 'PATCH'],
  'sales/colleges/[id]/contacts': ['POST'],
  'sales/visits': ['GET', 'POST'],
  // Wave A (A1 assets, A2 projects, A3 media)
  assets: ['GET', 'POST'],
  'assets/[id]': ['GET', 'PATCH'],
  'assets/[id]/custody': ['POST'],
  'assets/[id]/status': ['POST'],
  'assets/categories': ['GET', 'POST'],
  'assets/categories/[id]': ['PATCH'],
  projects: ['GET', 'POST'],
  'projects/[id]': ['GET', 'PATCH'],
  'projects/[id]/transition': ['POST'],
  'projects/[id]/reviews': ['POST'],
  'projects/[id]/members': ['POST'],
  'projects/[id]/members/[employeeId]': ['DELETE'],
  media: ['GET', 'POST'],
  'media/[id]': ['GET', 'PATCH'],
  'media/[id]/transition': ['POST'],
  podcasts: ['GET', 'POST'],
  'podcasts/[id]': ['GET', 'PATCH'],
  'podcasts/[id]/transition': ['POST'],
};
for (const [route, methods] of Object.entries(OPS_ROUTES)) {
  test(`9.1 ${route}: exports exactly ${methods.join(', ')} through the RBAC service layer`, async () => {
    const source = readFileSync(routeFile(route), 'utf8');
    assert.match(source, /requireActor/);
    assert.match(source, /@\/lib\/ops\//);
    assert.doesNotMatch(source, /prisma\.[a-z]+\.(find|create|update|delete|upsert)|\$queryRaw|\.json\(\)|searchParams/);
    const mod = await import(pathToFileURL(routeFile(route)).href);
    const exported = Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort();
    assert.deepEqual(exported, [...methods].sort());
  });
}

// Still locked: action-item-to-task conversion (not approved). Notifications and reports moved to RBAC in Phase 9.2.
const STILL_LOCKED: Record<string, string[]> = { 'meetings/action-to-task': ['POST'] };
for (const [route, methods] of Object.entries(STILL_LOCKED)) {
  for (const method of methods) {
    test(`9.1 ${method} /api/${route} is still locked (401, reads nothing)`, async () => {
      const source = readFileSync(routeFile(route), 'utf8');
      assert.doesNotMatch(source, /prisma|@\/lib\/(authz|ops)/);
      const mod = await import(pathToFileURL(routeFile(route)).href);
      const { request, touched } = trapRequest();
      const response: Response = await mod[method](request);
      assert.equal(response.status, 401);
      assert.deepEqual(touched, []);
    });
  }
}

for (const [route, methods] of Object.entries(LOCKED)) {
  test(`${route}: route module has no data access and exports only the locked methods`, async () => {
    const source = readFileSync(routeFile(route), 'utf8');
    assert.doesNotMatch(source, /prisma/i);
    assert.doesNotMatch(source, /\.json\(\)|\.text\(\)|searchParams|formData/);
    const mod = await import(pathToFileURL(routeFile(route)).href);
    const exported = Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort();
    assert.deepEqual(exported, [...methods].sort());
  });

  for (const method of methods) {
    test(`${method} /api/${route} returns 401 without reading the request`, async () => {
      const mod = await import(pathToFileURL(routeFile(route)).href);
      const { request, touched } = trapRequest();
      const response: Response = await mod[method](request);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), { error: 'This action requires an authenticated session.' });
      assert.deepEqual(touched, []);
    });
  }
}

// Milestone 8.1a: the employee, department and hierarchy stubs (locked since before 6I-2) must stay locked until their
// RBAC rebuild (8.1b onwards). Each handler must answer 401 with only an error message, read nothing from the request,
// import no database client, and export exactly the methods below. Messages are asserted exactly as they are today.
// These stubs do not set Cache-Control: no-store (unlike the 6I-2 handlers above); that is recorded, not asserted.

const SESSION = 'This action requires an authenticated session.';
const ADMIN_SESSION = 'Employee management requires an authenticated administrator session.';

const DIRECTORY_STUBS: Record<string, Record<string, string>> = {
  employees: { POST: ADMIN_SESSION, PUT: ADMIN_SESSION }, // GET unlocked in 8.1b (RBAC; see employee-directory.test.ts)
  'employees/[id]': { DELETE: ADMIN_SESSION }, // GET unlocked in 8.1c, PATCH (profile update) in 8.1i (see employee-detail.test.ts, employee-profile.test.ts)
  departments: { PUT: SESSION }, // GET unlocked in 8.1d, POST in 8.1f-1 (RBAC; see department-directory.test.ts, department-mutations.test.ts)
  hierarchy: {}, // GET unlocked in 8.1e (RBAC; see hierarchy-directory.test.ts): the file must export exactly GET
};

/** Handlers already rebuilt on RBAC in the same route file; every other method there must stay locked. */
const UNLOCKED: Record<string, string[]> = { employees: ['GET'], 'employees/[id]': ['GET', 'PATCH'], departments: ['GET', 'POST'], hierarchy: ['GET'] };

test('8.1a: the 4 still-locked employee and department handlers are covered (GET employees, employees/[id], departments, POST departments and hierarchy moved to RBAC in 8.1b to 8.1f-1; PATCH employees/[id] in 8.1i)', () => {
  assert.equal(Object.values(DIRECTORY_STUBS).flatMap((m) => Object.keys(m)).length, 4);
});

for (const [route, methods] of Object.entries(DIRECTORY_STUBS)) {
  test(`8.1a ${route}: route module has no data access and exports only the locked methods`, async () => {
    const unlocked = UNLOCKED[route] ?? [];
    if (unlocked.length === 0) {
      // A fully locked route file has no data access at all.
      const source = readFileSync(routeFile(route), 'utf8');
      assert.doesNotMatch(source, /prisma|@\/lib\/(db|auth|authz)/i);
      assert.doesNotMatch(source, /\.json\(\)|\.text\(\)|searchParams|formData|params/);
    }
    const mod = await import(pathToFileURL(routeFile(route)).href);
    const exported = Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort();
    assert.deepEqual(exported, [...Object.keys(methods), ...unlocked].sort());
  });

  for (const [method, message] of Object.entries(methods)) {
    test(`8.1a ${method} /api/${route} returns 401 with only an error and reads nothing`, async () => {
      const mod = await import(pathToFileURL(routeFile(route)).href);
      const { request, touched } = trapRequest();
      const response: Response = await mod[method](request, { params: { id: '11111111-1111-4111-8111-111111111111' } });
      assert.equal(response.status, 401);
      const body = await response.json();
      assert.deepEqual(body, { error: message });
      assert.deepEqual(Object.keys(body), ['error'], 'no employee, department or hierarchy data');
      assert.deepEqual(touched, []);
    });
  }
}

// Milestone 8.1f-2/3/4: the department mutation routes added in 8.1f expose exactly PATCH (no GET, POST, PUT or DELETE).
const DEPARTMENT_MUTATION_ROUTES: Record<string, string[]> = {
  'departments/[id]': ['PATCH'],
  'departments/[id]/head': ['PATCH'],
  'departments/[id]/status': ['PATCH'],
};
for (const [route, methods] of Object.entries(DEPARTMENT_MUTATION_ROUTES)) {
  test(`8.1f ${route}: exports exactly ${methods.join(', ')}`, async () => {
    const mod = await import(pathToFileURL(routeFile(route)).href);
    const exported = Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort();
    assert.deepEqual(exported, methods);
  });
}

// Milestones 8.1g/8.1h: the employee transfer and lifecycle routes expose exactly their one method. Employee creation
// (POST /api/employees) and deletion stay locked above; PATCH /api/employees/[id] (profile) is pinned by the stub table.
const EMPLOYEE_MUTATION_ROUTES: Record<string, string[]> = {
  'employees/[id]/department': ['PATCH'],
  'employees/[id]/deactivate': ['POST'],
  'employees/[id]/reactivate': ['POST'],
};
for (const [route, methods] of Object.entries(EMPLOYEE_MUTATION_ROUTES)) {
  test(`8.1g/h ${route}: exports exactly ${methods.join(', ')}`, async () => {
    const mod = await import(pathToFileURL(routeFile(route)).href);
    const exported = Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort();
    assert.deepEqual(exported, methods);
  });
}

// Milestone 8.1j: reporting lines change ONLY through PATCH /api/employees/[id]/reporting (hierarchy.manage). No other
// reporting-line route may exist, and the hierarchy route must still export only GET (asserted above).
test('8.1j: employees/[id]/reporting exports exactly PATCH; no other reporting-line mutation route exists', async () => {
  const mod = await import(pathToFileURL(routeFile('employees/[id]/reporting')).href);
  assert.deepEqual(Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort(), ['PATCH']);
  for (const route of ['employees/[id]/reporting-line', 'employees/[id]/manager', 'employees/[id]/director', 'hierarchy/[id]']) {
    assert.equal(existsSync(routeFile(route)), false, route);
  }
});

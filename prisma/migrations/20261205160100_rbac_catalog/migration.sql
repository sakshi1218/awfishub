-- Milestone 7B: RBAC catalogue: roles, permissions, role permissions and the protected
-- ELEVATED_DIRECTOR bundle. Reference data only. It creates NO employee assignments or grants.
-- Safe to re-run: every insert is ON CONFLICT DO NOTHING keyed on stable codes.
-- Policy source: docs/database/RBAC_DECISION_REGISTER.md. Mapping details: docs/database/RBAC.md.

-- The catalogue tables are write-protected by triggers; reviewed migrations unlock them for this
-- transaction only.
SELECT set_config('awfishub.rbac_catalog_change', 'on', true);

-- ---------- Roles ----------
INSERT INTO "Role" ("id", "code", "name", "description", "isProtected", "updatedAt") VALUES
  (gen_random_uuid(), 'FOUNDER',         'Founder',          'Full organization-wide access. Assigned only by the reviewed system procedure.', true, now()),
  (gen_random_uuid(), 'DIRECTOR',        'Director',         'Standard Director: reporting tree (direct, indirect and reportingDirectorId assignees). No Finance/TDS/account management by default.', false, now()),
  (gen_random_uuid(), 'OPERATIONS_HEAD', 'Operations Head',  'Third mandatory leave-approval stage; operational oversight. Ranks below Directors.', false, now()),
  (gen_random_uuid(), 'ADMIN',           'Admin',            'Organization-wide operations. No Finance. Cannot touch protected grants.', false, now()),
  (gen_random_uuid(), 'HR',              'HR',               'Employee profiles and employment data; attendance and leave administration. No Finance.', false, now()),
  (gen_random_uuid(), 'MANAGER',         'Manager',          'Direct reports only; first leave and attendance-correction approver.', false, now()),
  (gen_random_uuid(), 'EMPLOYEE',        'Employee',         'Own records and assigned work only.', false, now()),
  (gen_random_uuid(), 'SALES_DIRECTOR',  'Sales Director',   'Sales module, organization-wide within Sales.', false, now()),
  (gen_random_uuid(), 'SALES_EMPLOYEE',  'Sales Employee',   'Own sales leads, visits and sessions.', false, now()),
  (gen_random_uuid(), 'FINANCE',         'Finance',          'Holds no permissions by itself: Finance users receive explicit grants (assignments deferred).', false, now())
ON CONFLICT ("code") DO NOTHING;

-- ---------- Permissions (module.action) ----------
INSERT INTO "Permission" ("id", "code", "module", "action", "description", "isSensitive")
SELECT gen_random_uuid(), v.code, split_part(v.code, '.', 1), substr(v.code, length(split_part(v.code, '.', 1)) + 2), v.description, v.sensitive
FROM (VALUES
  ('employees.view',                 'View employee profiles within scope', false),
  ('employees.manage',               'Create and edit employee profiles and employment data', false),
  ('employees.invite',               'Create employee invitations', false),
  ('departments.view',               'View departments', false),
  ('departments.manage',             'Create and edit departments', false),
  ('hierarchy.view',                 'View the reporting hierarchy within scope', false),
  ('rbac.view',                      'View roles, permissions and grants', true),
  ('rbac.roles.assign',              'Assign and revoke roles (database rules still apply)', true),
  ('rbac.grants.manage',             'Grant and revoke individual, bundle and department permissions', true),
  ('accounts.link.manage',           'Issue/revoke account-link invitations and unlink accounts', true),
  ('audit.view',                     'View audit logs', true),
  ('tasks.view',                     'View tasks within scope', false),
  ('tasks.create',                   'Create and assign tasks within scope', false),
  ('tasks.update_assigned',          'Update progress of tasks assigned to oneself', false),
  ('tasks.manage',                   'Edit and approve tasks within scope', false),
  ('projects.manage',                'Manage projects (no data model yet)', false),
  ('dailyreports.submit',            'Submit own daily reports', false),
  ('dailyreports.view',              'View daily reports within scope', false),
  ('dailyreports.review',            'Review daily reports within scope', false),
  ('attendance.checkin',             'Check in and out for oneself', false),
  ('attendance.view',                'View attendance within scope', false),
  ('attendance.correction.request',  'Request a correction of own attendance (previous 7 days)', false),
  ('attendance.correction.review',   'Review attendance correction requests within scope', false),
  ('attendance.correction.admin',    'Make administrative attendance corrections with a reason', false),
  ('leave.request',                  'Request leave for oneself', false),
  ('leave.cancel_own',               'Cancel own leave while PENDING', false),
  ('leave.view',                     'View leave requests within scope', false),
  ('leave.approve.manager',          'Leave approval stage 1: Reporting Manager', false),
  ('leave.approve.hr',               'Leave approval stage 2: HR', false),
  ('leave.approve.operations',       'Leave approval stage 3: Operations Head', false),
  ('leave.escalation.decide',        'Decide escalated leave requests (Director)', false),
  ('meetings.view',                  'View meetings within scope', false),
  ('meetings.manage',                'Create and manage meetings and action items', false),
  ('notifications.view_own',         'Read and update own notifications', false),
  ('reports.operational.view',       'View operational reports within scope', false),
  ('lms.manage',                     'Manage LMS (no data model yet)', false),
  ('events.manage',                  'Manage events (no data model yet)', false),
  ('assets.manage',                  'Manage assets (no data model yet)', false),
  ('documents.manage',               'Manage documents (no data model yet)', false),
  ('documents.upload_own',           'Upload permitted documents for oneself (no data model yet)', false),
  ('sales.view',                     'View sales data within scope', false),
  ('sales.manage',                   'Create and edit sales data within scope', false),
  ('finance.view',                   'View finance data', true),
  ('finance.manage',                 'Manage finance data', true),
  ('finance.tds.view',               'View TDS filings', true),
  ('finance.tds.manage',             'Manage TDS filings', true),
  ('finance.tds.admin',              'Administer TDS access', true)
) AS v(code, description, sensitive)
ON CONFLICT ("code") DO NOTHING;

-- ---------- Role permissions ----------
-- Every staff role also carries the employee self-service baseline (OWN scope), so a person holding
-- only DIRECTOR or MANAGER still manages their own attendance, leave and tasks.
WITH baseline(code) AS (VALUES
  ('employees.view'), ('attendance.checkin'), ('attendance.view'), ('attendance.correction.request'),
  ('leave.request'), ('leave.cancel_own'), ('leave.view'), ('tasks.view'), ('tasks.update_assigned'),
  ('dailyreports.submit'), ('dailyreports.view'), ('meetings.view'), ('notifications.view_own'),
  ('documents.upload_own'), ('departments.view')
),
grants(role_code, perm_code, scope) AS (
  -- FOUNDER: everything, organization-wide.
  SELECT 'FOUNDER', p."code", 'ORG' FROM "Permission" p
  UNION ALL
  -- Self-service baseline for every staff role (a wider scope listed below wins; see ranking).
  SELECT r.code, b.code, 'OWN' FROM baseline b
  CROSS JOIN (VALUES ('DIRECTOR'), ('OPERATIONS_HEAD'), ('ADMIN'), ('HR'), ('MANAGER'), ('EMPLOYEE'),
                     ('SALES_DIRECTOR'), ('SALES_EMPLOYEE')) AS r(code)
  UNION ALL
  SELECT v.role_code, v.perm_code, v.scope FROM (VALUES
    -- DIRECTOR (standard): reporting tree only; no Finance/TDS/account management/RBAC.
    ('DIRECTOR', 'employees.view',               'REPORTING_TREE'),
    ('DIRECTOR', 'hierarchy.view',               'REPORTING_TREE'),
    ('DIRECTOR', 'attendance.view',              'REPORTING_TREE'),
    ('DIRECTOR', 'attendance.correction.review', 'REPORTING_TREE'),
    ('DIRECTOR', 'leave.view',                   'REPORTING_TREE'),
    ('DIRECTOR', 'leave.escalation.decide',      'REPORTING_TREE'),
    ('DIRECTOR', 'tasks.view',                   'REPORTING_TREE'),
    ('DIRECTOR', 'tasks.create',                 'REPORTING_TREE'),
    ('DIRECTOR', 'tasks.manage',                 'REPORTING_TREE'),
    ('DIRECTOR', 'dailyreports.view',            'REPORTING_TREE'),
    ('DIRECTOR', 'dailyreports.review',          'REPORTING_TREE'),
    ('DIRECTOR', 'meetings.view',                'REPORTING_TREE'),
    ('DIRECTOR', 'meetings.manage',              'REPORTING_TREE'),
    ('DIRECTOR', 'reports.operational.view',     'REPORTING_TREE'),
    -- OPERATIONS_HEAD: leave stage 3 (organization-wide visibility of leave and attendance).
    ('OPERATIONS_HEAD', 'leave.view',               'ORG'),
    ('OPERATIONS_HEAD', 'leave.approve.operations', 'ORG'),
    ('OPERATIONS_HEAD', 'attendance.view',          'ORG'),
    -- ADMIN: organization-wide operations; no Finance, no protected items.
    ('ADMIN', 'employees.view',           'ORG'),
    ('ADMIN', 'employees.manage',         'ORG'),
    ('ADMIN', 'employees.invite',         'ORG'),
    ('ADMIN', 'departments.manage',       'ORG'),
    ('ADMIN', 'hierarchy.view',           'ORG'),
    ('ADMIN', 'attendance.view',          'ORG'),
    ('ADMIN', 'leave.view',               'ORG'),
    ('ADMIN', 'tasks.view',               'ORG'),
    ('ADMIN', 'tasks.create',             'ORG'),
    ('ADMIN', 'tasks.manage',             'ORG'),
    ('ADMIN', 'projects.manage',          'ORG'),
    ('ADMIN', 'dailyreports.view',        'ORG'),
    ('ADMIN', 'meetings.view',            'ORG'),
    ('ADMIN', 'meetings.manage',          'ORG'),
    ('ADMIN', 'reports.operational.view', 'ORG'),
    ('ADMIN', 'lms.manage',               'ORG'),
    ('ADMIN', 'events.manage',            'ORG'),
    ('ADMIN', 'assets.manage',            'ORG'),
    ('ADMIN', 'documents.manage',         'ORG'),
    ('ADMIN', 'rbac.view',                'ORG'),
    ('ADMIN', 'rbac.roles.assign',        'ORG'),
    ('ADMIN', 'rbac.grants.manage',       'ORG'),
    -- HR: employment data, attendance and leave administration, leave stage 2. No Finance.
    ('HR', 'employees.view',              'ORG'),
    ('HR', 'employees.manage',            'ORG'),
    ('HR', 'hierarchy.view',              'ORG'),
    ('HR', 'attendance.view',             'ORG'),
    ('HR', 'attendance.correction.admin', 'ORG'),
    ('HR', 'leave.view',                  'ORG'),
    ('HR', 'leave.approve.hr',            'ORG'),
    -- MANAGER: direct reports only; leave stage 1; first attendance-correction approver.
    ('MANAGER', 'employees.view',               'DIRECT_REPORTS'),
    ('MANAGER', 'attendance.view',              'DIRECT_REPORTS'),
    ('MANAGER', 'attendance.correction.review', 'DIRECT_REPORTS'),
    ('MANAGER', 'leave.view',                   'DIRECT_REPORTS'),
    ('MANAGER', 'leave.approve.manager',        'DIRECT_REPORTS'),
    ('MANAGER', 'tasks.view',                   'DIRECT_REPORTS'),
    ('MANAGER', 'tasks.create',                 'DIRECT_REPORTS'),
    ('MANAGER', 'dailyreports.view',            'DIRECT_REPORTS'),
    ('MANAGER', 'dailyreports.review',          'DIRECT_REPORTS'),
    -- Sales.
    ('SALES_DIRECTOR', 'sales.view',   'ORG'),
    ('SALES_DIRECTOR', 'sales.manage', 'ORG'),
    ('SALES_EMPLOYEE', 'sales.view',   'OWN'),
    ('SALES_EMPLOYEE', 'sales.manage', 'OWN')
  ) AS v(role_code, perm_code, scope)
)
-- One row per (role, permission): the widest scope wins.
INSERT INTO "RolePermission" ("roleId", "permissionId", "scope")
SELECT DISTINCT ON (r."id", p."id") r."id", p."id", g.scope
FROM grants g
JOIN "Role" r ON r."code" = g.role_code
JOIN "Permission" p ON p."code" = g.perm_code
ORDER BY r."id", p."id",
  array_position(ARRAY['ORG', 'REPORTING_TREE', 'DEPARTMENT', 'DIRECT_REPORTS', 'OWN'], g.scope)
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- ---------- Protected bundle: ELEVATED_DIRECTOR (Shubham Sir; granted later, by the Founder only) ----------
INSERT INTO "PermissionBundle" ("id", "code", "name", "description", "isProtected", "updatedAt") VALUES
  (gen_random_uuid(), 'ELEVATED_DIRECTOR', 'Elevated Director',
   'Founder-equivalent access for one approved Director: all modules, Finance, TDS, RBAC management, account management and delegation. Protected: only the Founder may grant or revoke it; the holder cannot change their own grants, grant this bundle, or change the Founder.',
   true, now())
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "BundlePermission" ("bundleId", "permissionId", "scope")
SELECT b."id", p."id", 'ORG'
FROM "PermissionBundle" b CROSS JOIN "Permission" p
WHERE b."code" = 'ELEVATED_DIRECTOR'
ON CONFLICT ("bundleId", "permissionId") DO NOTHING;

SELECT set_config('awfishub.rbac_catalog_change', 'off', true);

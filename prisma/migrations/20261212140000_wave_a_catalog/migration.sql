-- Wave A, A4: catalogue additions (approved permission matrix). Reference data only: NO employee assignment or grant.
--
-- New permissions (6, none sensitive):
--   assets.view_own   EMPLOYEE OWN, ADMIN OWN, FOUNDER ORG
--   projects.view     EMPLOYEE OWN (owner or current member), ADMIN ORG, FOUNDER ORG
--   projects.propose  EMPLOYEE OWN, ADMIN OWN, FOUNDER ORG
--   media.view        EMPLOYEE ORG (published content only, enforced in the service), ADMIN ORG, MEDIA ORG, FOUNDER ORG
--   media.manage      MEDIA OWN, FOUNDER ORG
--   media.publish     ADMIN ORG, FOUNDER ORG
-- New role: MEDIA (system-assigned: Role.systemAssignOnly, owner-run procedure only; not protected).
-- Unchanged by decision: ELEVATED_DIRECTOR (stays at its 48 permissions), FINANCE (no permission), every other role.
-- Existing assets.manage and projects.manage keep their rows; only their "(no data model yet)" descriptions are updated.
--
-- Totals after this migration: permissions 54, roles 11, role permissions 224 (207 + 17), bundle permissions 48.
-- (The planning report stated 223; the approved matrix above has 17 cells, so the exact total is 224.)
-- ADMIN still assigns EMPLOYEE: every EMPLOYEE permission is held by ADMIN at the same or a wider scope (verified below).
--
-- Rollback (manual, owner, inside the catalogue switch, one transaction): DELETE the 17 RolePermission rows of the 6
-- permissions, DELETE the 6 Permission rows and the MEDIA Role row, restore the two descriptions. It fails (RESTRICT) if
-- any assignment or grant references them; those must be revoked (MEDIA: through awfishub_system_role_change) first.

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF pg_catalog.to_regclass('public."MediaItem"') IS NULL THEN
    RAISE EXCEPTION 'wave-a catalogue: apply 20261212130000_media first';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Role" WHERE "code" = 'MEDIA')
     OR EXISTS (SELECT 1 FROM public."Permission" WHERE "code" IN ('assets.view_own', 'projects.view', 'projects.propose', 'media.view', 'media.manage', 'media.publish')) THEN
    RAISE EXCEPTION 'wave-a catalogue: already applied';
  END IF;
  IF (SELECT count(*) FROM public."Permission") <> 48 OR (SELECT count(*) FROM public."Role") <> 10
     OR (SELECT count(*) FROM public."BundlePermission") <> 48 THEN
    RAISE EXCEPTION 'wave-a catalogue: unexpected starting catalogue (permissions %, roles %, bundle permissions %)',
      (SELECT count(*) FROM public."Permission"), (SELECT count(*) FROM public."Role"), (SELECT count(*) FROM public."BundlePermission");
  END IF;
END $$;

SELECT set_config('awfishub.rbac_catalog_change', 'on', true);

-- ---------- Permissions ----------
INSERT INTO public."Permission" ("id", "code", "module", "action", "description", "isSensitive") VALUES
  (gen_random_uuid(), 'assets.view_own',  'assets',   'view_own', 'View assets currently assigned to oneself', false),
  (gen_random_uuid(), 'projects.view',    'projects', 'view',     'View projects within scope (OWN: owned or current member)', false),
  (gen_random_uuid(), 'projects.propose', 'projects', 'propose',  'Propose a project and edit or submit it while proposed', false),
  (gen_random_uuid(), 'media.view',       'media',    'view',     'View internal media and podcasts (published only, unless managing or publishing)', false),
  (gen_random_uuid(), 'media.manage',     'media',    'manage',   'Create and edit media items and podcasts within scope', false),
  (gen_random_uuid(), 'media.publish',    'media',    'publish',  'Publish submitted media and podcasts (never one''s own)', false);

UPDATE public."Permission" SET "description" = 'Manage the asset register, categories, custody and status' WHERE "code" = 'assets.manage';
UPDATE public."Permission" SET "description" = 'Review, approve and manage projects and their members' WHERE "code" = 'projects.manage';

-- ---------- Role ----------
INSERT INTO public."Role" ("id", "code", "name", "description", "isProtected", "systemAssignOnly", "updatedAt") VALUES
  (gen_random_uuid(), 'MEDIA', 'Media', 'Creates and manages own media items and podcasts. Assigned only through the owner-run system procedure with Founder approval.', false, true, now());

-- ---------- Role permissions (exactly 17) ----------
INSERT INTO public."RolePermission" ("roleId", "permissionId", "scope")
SELECT r."id", p."id", v.scope
FROM (VALUES
  ('EMPLOYEE', 'assets.view_own',  'OWN'),
  ('ADMIN',    'assets.view_own',  'OWN'),
  ('FOUNDER',  'assets.view_own',  'ORG'),
  ('EMPLOYEE', 'projects.view',    'OWN'),
  ('ADMIN',    'projects.view',    'ORG'),
  ('FOUNDER',  'projects.view',    'ORG'),
  ('EMPLOYEE', 'projects.propose', 'OWN'),
  ('ADMIN',    'projects.propose', 'OWN'),
  ('FOUNDER',  'projects.propose', 'ORG'),
  ('EMPLOYEE', 'media.view',       'ORG'),
  ('ADMIN',    'media.view',       'ORG'),
  ('MEDIA',    'media.view',       'ORG'),
  ('FOUNDER',  'media.view',       'ORG'),
  ('MEDIA',    'media.manage',     'OWN'),
  ('FOUNDER',  'media.manage',     'ORG'),
  ('ADMIN',    'media.publish',    'ORG'),
  ('FOUNDER',  'media.publish',    'ORG')
) AS v(role_code, perm_code, scope)
JOIN public."Role" r ON r."code" = v.role_code
JOIN public."Permission" p ON p."code" = v.perm_code;

SELECT set_config('awfishub.rbac_catalog_change', 'off', true);

-- ===== Verification (any mismatch rolls the migration back) =====
DO $$
DECLARE
  matrix text;
  uncovered text;
BEGIN
  IF (SELECT count(*) FROM public."Permission") <> 54 THEN
    RAISE EXCEPTION 'wave-a catalogue: expected 54 permissions, found %', (SELECT count(*) FROM public."Permission");
  END IF;
  IF (SELECT count(*) FROM public."Role") <> 11 THEN
    RAISE EXCEPTION 'wave-a catalogue: expected 11 roles, found %', (SELECT count(*) FROM public."Role");
  END IF;
  IF (SELECT count(*) FROM public."RolePermission") <> 224 THEN
    RAISE EXCEPTION 'wave-a catalogue: expected 224 role permissions, found %', (SELECT count(*) FROM public."RolePermission");
  END IF;
  -- The exact new matrix.
  SELECT string_agg(r."code" || ':' || p."code" || ':' || rp."scope", ',' ORDER BY p."code", r."code") INTO matrix
  FROM public."RolePermission" rp JOIN public."Role" r ON r."id" = rp."roleId" JOIN public."Permission" p ON p."id" = rp."permissionId"
  WHERE p."code" IN ('assets.view_own', 'projects.view', 'projects.propose', 'media.view', 'media.manage', 'media.publish');
  IF matrix IS DISTINCT FROM
     'ADMIN:assets.view_own:OWN,EMPLOYEE:assets.view_own:OWN,FOUNDER:assets.view_own:ORG,'
     'FOUNDER:media.manage:ORG,MEDIA:media.manage:OWN,'
     'ADMIN:media.publish:ORG,FOUNDER:media.publish:ORG,'
     'ADMIN:media.view:ORG,EMPLOYEE:media.view:ORG,FOUNDER:media.view:ORG,MEDIA:media.view:ORG,'
     'ADMIN:projects.propose:OWN,EMPLOYEE:projects.propose:OWN,FOUNDER:projects.propose:ORG,'
     'ADMIN:projects.view:ORG,EMPLOYEE:projects.view:OWN,FOUNDER:projects.view:ORG' THEN
    RAISE EXCEPTION 'wave-a catalogue: unexpected matrix: %', matrix;
  END IF;
  -- ELEVATED_DIRECTOR and FINANCE gain nothing.
  IF (SELECT count(*) FROM public."BundlePermission") <> 48
     OR EXISTS (SELECT 1 FROM public."BundlePermission" bp JOIN public."Permission" p ON p."id" = bp."permissionId"
                WHERE p."code" IN ('assets.view_own', 'projects.view', 'projects.propose', 'media.view', 'media.manage', 'media.publish')) THEN
    RAISE EXCEPTION 'wave-a catalogue: ELEVATED_DIRECTOR must stay at its 48 permissions';
  END IF;
  IF EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id" = rp."roleId" WHERE r."code" = 'FINANCE') THEN
    RAISE EXCEPTION 'wave-a catalogue: FINANCE must hold no permission';
  END IF;
  -- ADMIN covers every EMPLOYEE permission at the same or a wider scope (so Admin can still assign EMPLOYEE).
  SELECT string_agg(p."code", ',') INTO uncovered
  FROM public."RolePermission" e JOIN public."Role" er ON er."id" = e."roleId" AND er."code" = 'EMPLOYEE'
  JOIN public."Permission" p ON p."id" = e."permissionId"
  WHERE NOT EXISTS (
    SELECT 1 FROM public."RolePermission" a JOIN public."Role" ar ON ar."id" = a."roleId" AND ar."code" = 'ADMIN'
    WHERE a."permissionId" = e."permissionId"
      AND (a."scope" = 'ORG' OR a."scope" = e."scope"
           OR (e."scope" = 'OWN' AND a."scope" IN ('DIRECT_REPORTS', 'REPORTING_TREE'))
           OR (e."scope" = 'DIRECT_REPORTS' AND a."scope" = 'REPORTING_TREE')));
  IF uncovered IS NOT NULL THEN
    RAISE EXCEPTION 'wave-a catalogue: ADMIN does not cover EMPLOYEE permissions: %', uncovered;
  END IF;
  -- System-assigned roles: exactly ADMIN and MEDIA; EMPLOYEE is not.
  IF (SELECT string_agg("code", ',' ORDER BY "code") FROM public."Role" WHERE "systemAssignOnly") IS DISTINCT FROM 'ADMIN,MEDIA' THEN
    RAISE EXCEPTION 'wave-a catalogue: system-assigned roles must be exactly ADMIN and MEDIA';
  END IF;
  -- No assignment or grant of anything new.
  IF EXISTS (SELECT 1 FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId" WHERE r."code" = 'MEDIA') THEN
    RAISE EXCEPTION 'wave-a catalogue: MEDIA must have no assignment';
  END IF;
  IF EXISTS (SELECT 1 FROM public.awfishub_role_admin_reconcile()) THEN
    RAISE EXCEPTION 'wave-a catalogue: role-administration reconciliation must stay clean';
  END IF;
END $$;

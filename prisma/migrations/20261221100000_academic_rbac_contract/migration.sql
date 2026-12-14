-- Academic role and scope contract. Forward-only; does not alter any prior migration or EMPLOYEE/Admin grants.
SELECT set_config('awfishub.rbac_catalog_change', 'on', true);

INSERT INTO public."Role" ("id", "code", "name", "description", "isProtected", "systemAssignOnly", "isActive", "updatedAt")
VALUES (gen_random_uuid(), 'TRAINER', 'Trainer', 'Scoped access to explicitly assigned training batches.', false, false, true, now());

INSERT INTO public."Permission" ("id", "code", "module", "action", "description", "isSensitive")
SELECT gen_random_uuid(), v.code, 'academic', substr(v.code, length('academic.') + 1), v.description, false
FROM (VALUES
  ('academic.courses.manage', 'Manage course versions and curriculum.'),
  ('academic.batches.view', 'View batches within academic scope.'),
  ('academic.batches.manage', 'Create and manage training batches.'),
  ('academic.students.view', 'View minimal student academic records.'),
  ('academic.students.manage', 'Create and update student records.'),
  ('academic.students.contacts.view', 'View restricted student contact information.'),
  ('academic.enrollments.manage', 'Enroll and withdraw students.'),
  ('academic.assignments.manage', 'Assign and revoke Trainer batch assignments.'),
  ('academic.sessions.view', 'View sessions within academic scope.'),
  ('academic.sessions.manage', 'Manage sessions at organization scope.'),
  ('academic.sessions.schedule', 'Schedule a session for an assigned batch.'),
  ('academic.attendance.view', 'View student attendance within academic scope.'),
  ('academic.attendance.record', 'Record initial attendance within an assigned batch.'),
  ('academic.attendance.correct', 'Correct recorded student attendance with reason.')
) AS v(code, description)
ON CONFLICT ("code") DO NOTHING;

ALTER TABLE public."RolePermission" DROP CONSTRAINT "RolePermission_scope_check";
ALTER TABLE public."RolePermission" ADD CONSTRAINT "RolePermission_scope_check"
  CHECK ("scope" IN ('OWN', 'DIRECT_REPORTS', 'REPORTING_TREE', 'DEPARTMENT', 'ORG', 'ASSIGNED_BATCHES'));
ALTER TABLE public."BundlePermission" DROP CONSTRAINT "BundlePermission_scope_check";
ALTER TABLE public."BundlePermission" ADD CONSTRAINT "BundlePermission_scope_check"
  CHECK ("scope" IN ('OWN', 'DIRECT_REPORTS', 'REPORTING_TREE', 'DEPARTMENT', 'ORG', 'ASSIGNED_BATCHES'));
ALTER TABLE public."EmployeePermissionGrant" DROP CONSTRAINT "EmployeePermissionGrant_scope_check";
ALTER TABLE public."EmployeePermissionGrant" ADD CONSTRAINT "EmployeePermissionGrant_scope_check"
  CHECK ("scope" IN ('OWN', 'DIRECT_REPORTS', 'REPORTING_TREE', 'DEPARTMENT', 'ORG', 'ASSIGNED_BATCHES'));

CREATE FUNCTION public.academic_assigned_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE permission_code text; role_code text;
BEGIN
  IF NEW."scope" <> 'ASSIGNED_BATCHES' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'RolePermission' THEN
    SELECT p."code", r."code" INTO permission_code, role_code
      FROM public."Permission" p JOIN public."Role" r ON r."id" = NEW."roleId"
      WHERE p."id" = NEW."permissionId";
    IF role_code = 'TRAINER' AND permission_code = ANY(ARRAY[
      'academic.batches.view','academic.students.view','academic.sessions.view','academic.sessions.schedule',
      'academic.attendance.view','academic.attendance.record'
    ]) THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME = 'EmployeePermissionGrant' THEN
    SELECT "code" INTO permission_code FROM public."Permission" WHERE "id" = NEW."permissionId";
    IF permission_code LIKE 'academic.%' THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME = 'BundlePermission' THEN
    SELECT "code" INTO permission_code FROM public."Permission" WHERE "id" = NEW."permissionId";
    IF permission_code LIKE 'academic.%' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'ASSIGNED_BATCHES is limited to approved academic permissions and the TRAINER role' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER academic_assigned_scope_role_guard BEFORE INSERT OR UPDATE ON public."RolePermission"
  FOR EACH ROW EXECUTE FUNCTION public.academic_assigned_scope_guard();
CREATE TRIGGER academic_assigned_scope_grant_guard BEFORE INSERT OR UPDATE ON public."EmployeePermissionGrant"
  FOR EACH ROW EXECUTE FUNCTION public.academic_assigned_scope_guard();
CREATE TRIGGER academic_assigned_scope_bundle_guard BEFORE INSERT OR UPDATE ON public."BundlePermission"
  FOR EACH ROW EXECUTE FUNCTION public.academic_assigned_scope_guard();

WITH assignments(role_code, permission_code, scope) AS (VALUES
  ('FOUNDER','academic.courses.manage','ORG'),
  ('FOUNDER','academic.batches.view','ORG'), ('FOUNDER','academic.batches.manage','ORG'),
  ('FOUNDER','academic.students.view','ORG'), ('FOUNDER','academic.students.manage','ORG'),
  ('FOUNDER','academic.students.contacts.view','ORG'), ('FOUNDER','academic.enrollments.manage','ORG'),
  ('FOUNDER','academic.assignments.manage','ORG'), ('FOUNDER','academic.sessions.view','ORG'),
  ('FOUNDER','academic.sessions.manage','ORG'), ('FOUNDER','academic.attendance.view','ORG'),
  ('FOUNDER','academic.attendance.correct','ORG'),
  ('TRAINER','academic.batches.view','ASSIGNED_BATCHES'),
  ('TRAINER','academic.students.view','ASSIGNED_BATCHES'),
  ('TRAINER','academic.sessions.view','ASSIGNED_BATCHES'),
  ('TRAINER','academic.sessions.schedule','ASSIGNED_BATCHES'),
  ('TRAINER','academic.attendance.view','ASSIGNED_BATCHES'),
  ('TRAINER','academic.attendance.record','ASSIGNED_BATCHES')
)
INSERT INTO public."RolePermission" ("roleId", "permissionId", "scope")
SELECT r."id", p."id", a.scope FROM assignments a
JOIN public."Role" r ON r."code" = a.role_code JOIN public."Permission" p ON p."code" = a.permission_code
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

DO $$ BEGIN
  IF (SELECT count(*) FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" WHERE r."code"='ADMIN') <> 6 THEN
    RAISE EXCEPTION 'Academic RBAC: protected Admin six-permission fingerprint changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
             JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='EMPLOYEE' AND p."code" LIKE 'academic.%') THEN
    RAISE EXCEPTION 'Academic RBAC: EMPLOYEE fingerprint may not include academic permissions';
  END IF;
END $$;

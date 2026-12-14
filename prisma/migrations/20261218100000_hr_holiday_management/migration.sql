-- HR-005B: organization holiday catalogue and narrowly scoped HR/Founder permissions.
-- Forward-only, transactional. Leave duration and attendance calculations are unchanged.
BEGIN;

DO $$
DECLARE admin_id uuid; actual_admin text[];
BEGIN
  SELECT "id" INTO STRICT admin_id FROM public."Role"
    WHERE "code"='ADMIN' AND "isActive" AND "systemAssignOnly" AND NOT "isProtected";
  SELECT array_agg(p."code"||':'||rp."scope" ORDER BY p."code" COLLATE "C") INTO actual_admin
    FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
    WHERE rp."roleId"=admin_id;
  IF actual_admin IS DISTINCT FROM ARRAY['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']::text[]
     OR (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'Holiday migration preflight: Administrator policy differs from its approved baseline';
  END IF;
END $$;

CREATE TABLE public."Holiday" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "date" date NOT NULL,
  "type" text,
  "description" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Holiday_name_nonempty_check" CHECK (length(btrim("name")) BETWEEN 1 AND 200),
  CONSTRAINT "Holiday_type_length_check" CHECK ("type" IS NULL OR length(btrim("type")) BETWEEN 1 AND 80),
  CONSTRAINT "Holiday_description_length_check" CHECK ("description" IS NULL OR length(btrim("description")) BETWEEN 1 AND 2000),
  CONSTRAINT "Holiday_date_name_key" UNIQUE ("date", "name")
);
CREATE INDEX "Holiday_date_idx" ON public."Holiday" ("date");
CREATE UNIQUE INDEX "Holiday_date_normalized_name_key" ON public."Holiday" ("date", lower(btrim("name")));

CREATE FUNCTION public.awfishub_holiday_audit_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE record_id uuid; action_code text;
BEGIN
  record_id := CASE WHEN TG_OP='DELETE' THEN OLD."id" ELSE NEW."id" END;
  action_code := CASE TG_OP WHEN 'INSERT' THEN 'HOLIDAY_CREATE' WHEN 'UPDATE' THEN 'HOLIDAY_UPDATE' ELSE 'HOLIDAY_DELETE' END;
  IF NOT EXISTS (
    SELECT 1 FROM public."AuditLog" a
    WHERE a."userId" IS NOT NULL AND a."action"=action_code AND a."entity"='Holiday'
      AND a."entityId"=record_id::text
      AND a.xmin::text::bigint = pg_catalog.txid_current() % 4294967296
  ) THEN
    RAISE EXCEPTION 'Holiday changes require a matching same-transaction audit record' USING ERRCODE='check_violation';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.awfishub_holiday_audit_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER "Holiday_require_audit"
  AFTER INSERT OR UPDATE OR DELETE ON public."Holiday"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.awfishub_holiday_audit_guard();

SELECT pg_catalog.set_config('awfishub.rbac_catalog_change','on',true);
INSERT INTO public."Permission" ("id", "code", "module", "action", "description", "isSensitive", "createdAt")
VALUES
  (gen_random_uuid(), 'holidays.view', 'holidays', 'view', 'View the organization holiday calendar.', false, now()),
  (gen_random_uuid(), 'holidays.manage', 'holidays', 'manage', 'Create, edit and delete organization holidays.', false, now());
INSERT INTO public."RolePermission" ("roleId", "permissionId", "scope")
SELECT r."id", p."id", 'ORG'
FROM public."Role" r CROSS JOIN public."Permission" p
WHERE r."code" IN ('FOUNDER','HR') AND p."code" IN ('holidays.view','holidays.manage');
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change','off',true);

ALTER TABLE public."Holiday" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Holiday" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Holiday_runtime_policy" ON public."Holiday"
  FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE public."Holiday" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."Holiday" TO awfishub_app;

DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."Holiday" FROM %I', role_name);
      EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_holiday_audit_guard() FROM %I', role_name);
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE admin_id uuid; hr_id uuid; founder_id uuid; actual_admin text[];
BEGIN
  SELECT "id" INTO STRICT admin_id FROM public."Role" WHERE "code"='ADMIN';
  SELECT "id" INTO STRICT hr_id FROM public."Role" WHERE "code"='HR';
  SELECT "id" INTO STRICT founder_id FROM public."Role" WHERE "code"='FOUNDER';
  SELECT array_agg(p."code"||':'||rp."scope" ORDER BY p."code" COLLATE "C") INTO actual_admin
    FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE rp."roleId"=admin_id;
  IF actual_admin IS DISTINCT FROM ARRAY['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']::text[] THEN
    RAISE EXCEPTION 'Holiday migration self-check: Administrator permissions changed';
  END IF;
  IF (SELECT count(*) FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
      WHERE rp."roleId"=hr_id AND p."code" IN ('holidays.view','holidays.manage') AND rp."scope"='ORG') <> 2
     OR (SELECT count(*) FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
      WHERE rp."roleId"=founder_id AND p."code" IN ('holidays.view','holidays.manage') AND rp."scope"='ORG') <> 2
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
       AND pg_catalog.has_table_privilege(r.oid, 'public."Holiday"'::regclass, 'SELECT,INSERT,UPDATE,DELETE'))
     OR NOT pg_catalog.has_table_privilege('awfishub_app','public."Holiday"','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Holiday migration self-check: authorization or restricted table privileges are incorrect';
  END IF;
  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'Holiday migration self-check: Administrator delegation policy changed';
  END IF;
END $$;

COMMIT;

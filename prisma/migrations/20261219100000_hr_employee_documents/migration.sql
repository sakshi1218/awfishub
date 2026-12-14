-- HR-006: private employee document metadata, HR/Founder authorization, immutable content and mandatory audit.
-- Supabase Storage bucket creation is separate configuration; this migration never changes Storage policies.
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
    RAISE EXCEPTION 'Document migration preflight: Administrator policy differs from its approved baseline';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Permission" WHERE "code"='documents.view') THEN
    RAISE EXCEPTION 'Document migration preflight: document read permission code already exists';
  END IF;
END $$;

CREATE TABLE public."EmployeeDocument" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "employeeId" uuid NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "storageObjectKey" text NOT NULL,
  "mimeType" text NOT NULL,
  "fileSize" bigint NOT NULL,
  "uploadedAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "uploadedById" uuid NOT NULL,
  "verificationStatus" text NOT NULL DEFAULT 'PENDING',
  "reviewedById" uuid,
  "reviewedAt" timestamptz(3),
  "reviewReason" text,
  CONSTRAINT "EmployeeDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EmployeeDocument_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeDocument_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeDocument_name_check" CHECK (length(btrim("name")) BETWEEN 1 AND 200),
  CONSTRAINT "EmployeeDocument_name_control_check" CHECK ("name" !~ '[[:cntrl:]]'),
  CONSTRAINT "EmployeeDocument_category_check" CHECK ("category" IN ('IDENTITY','EMPLOYMENT','EDUCATION','CONTRACT','POLICY','OTHER')),
  CONSTRAINT "EmployeeDocument_storage_key_check" CHECK ("storageObjectKey" = "employeeId"::text || '/' || "id"::text),
  CONSTRAINT "EmployeeDocument_mime_check" CHECK ("mimeType" IN ('application/pdf','image/jpeg','image/png','text/plain')),
  CONSTRAINT "EmployeeDocument_size_check" CHECK ("fileSize" BETWEEN 1 AND 10485760),
  CONSTRAINT "EmployeeDocument_status_check" CHECK ("verificationStatus" IN ('PENDING','VERIFIED','REJECTED')),
  CONSTRAINT "EmployeeDocument_review_check" CHECK (
    ("verificationStatus"='PENDING' AND "reviewedById" IS NULL AND "reviewedAt" IS NULL AND "reviewReason" IS NULL)
    OR ("verificationStatus" IN ('VERIFIED','REJECTED') AND "reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL AND coalesce(length(btrim("reviewReason")),0) BETWEEN 3 AND 1000)
  ),
  CONSTRAINT "EmployeeDocument_no_self_review_check" CHECK ("reviewedById" IS NULL OR ("reviewedById" <> "employeeId" AND "reviewedById" <> "uploadedById")),
  CONSTRAINT "EmployeeDocument_storageObjectKey_key" UNIQUE ("storageObjectKey")
);

CREATE INDEX "EmployeeDocument_employee_uploaded_idx" ON public."EmployeeDocument" ("employeeId", "uploadedAt" DESC);
CREATE INDEX "EmployeeDocument_status_uploaded_idx" ON public."EmployeeDocument" ("verificationStatus", "uploadedAt" DESC);
CREATE INDEX "EmployeeDocument_category_uploaded_idx" ON public."EmployeeDocument" ("category", "uploadedAt" DESC);
CREATE INDEX "EmployeeDocument_uploader_uploaded_idx" ON public."EmployeeDocument" ("uploadedById", "uploadedAt" DESC);

CREATE FUNCTION public.awfishub_employee_document_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE audit_action text;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW."verificationStatus" <> 'PENDING' OR NEW."reviewedById" IS NOT NULL OR NEW."reviewedAt" IS NOT NULL OR NEW."reviewReason" IS NOT NULL THEN
      RAISE EXCEPTION 'document: new documents must begin pending review' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'document: delete is not supported' USING ERRCODE='check_violation';
  END IF;
  IF (NEW."id", NEW."employeeId", NEW."name", NEW."category", NEW."storageObjectKey", NEW."mimeType", NEW."fileSize", NEW."uploadedAt", NEW."uploadedById")
     IS DISTINCT FROM
     (OLD."id", OLD."employeeId", OLD."name", OLD."category", OLD."storageObjectKey", OLD."mimeType", OLD."fileSize", OLD."uploadedAt", OLD."uploadedById") THEN
    RAISE EXCEPTION 'document: uploaded metadata and storage reference are immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD."verificationStatus" <> 'PENDING' OR NEW."verificationStatus" NOT IN ('VERIFIED','REJECTED')
     OR NEW."reviewedById" IS NULL OR NEW."reviewedAt" IS NULL OR length(btrim(coalesce(NEW."reviewReason",''))) < 3 THEN
    RAISE EXCEPTION 'document: review must be a single pending-to-decision transition with a reason' USING ERRCODE='check_violation';
  END IF;
  IF NEW."reviewedById" IN (NEW."employeeId", NEW."uploadedById") THEN
    RAISE EXCEPTION 'document: employee and uploader cannot review this document' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.awfishub_employee_document_guard() FROM PUBLIC;
CREATE TRIGGER "EmployeeDocument_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON public."EmployeeDocument"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_employee_document_guard();

CREATE FUNCTION public.awfishub_employee_document_audit_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE record_id uuid; action_code text;
BEGIN
  record_id := CASE WHEN TG_OP='DELETE' THEN OLD."id" ELSE NEW."id" END;
  IF TG_OP='INSERT' THEN action_code := 'DOCUMENT_UPLOAD';
  ELSIF NEW."verificationStatus"='VERIFIED' THEN action_code := 'DOCUMENT_VERIFY';
  ELSE action_code := 'DOCUMENT_REJECT';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."AuditLog" a
    WHERE a."userId" IS NOT NULL AND a."action"=action_code AND a."entity"='EmployeeDocument'
      AND a."entityId"=record_id::text
      AND a.xmin::text::bigint = pg_catalog.txid_current() % 4294967296
  ) THEN
    RAISE EXCEPTION 'Employee document changes require a matching same-transaction audit record' USING ERRCODE='check_violation';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.awfishub_employee_document_audit_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER "EmployeeDocument_require_audit"
  AFTER INSERT OR UPDATE ON public."EmployeeDocument"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.awfishub_employee_document_audit_guard();

SELECT pg_catalog.set_config('awfishub.rbac_catalog_change','on',true);
INSERT INTO public."Permission" ("id","code","module","action","description","isSensitive","createdAt") VALUES
  (gen_random_uuid(),'documents.view','documents','view','View employee documents organization-wide within effective scope.',false,now());

INSERT INTO public."RolePermission" ("roleId","permissionId","scope")
SELECT r."id", p."id", 'ORG'
FROM public."Role" r CROSS JOIN public."Permission" p
WHERE r."code" IN ('FOUNDER','HR') AND p."code"='documents.view';

INSERT INTO public."RolePermission" ("roleId","permissionId","scope")
SELECT r."id", p."id", 'ORG'
FROM public."Role" r CROSS JOIN public."Permission" p
WHERE r."code"='HR' AND p."code"='documents.manage';

SELECT pg_catalog.set_config('awfishub.rbac_catalog_change','off',true);

ALTER TABLE public."EmployeeDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EmployeeDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY "EmployeeDocument_runtime_select" ON public."EmployeeDocument"
  FOR SELECT TO awfishub_app USING (true);
CREATE POLICY "EmployeeDocument_runtime_insert" ON public."EmployeeDocument"
  FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY "EmployeeDocument_runtime_update" ON public."EmployeeDocument"
  FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE public."EmployeeDocument" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public."EmployeeDocument" TO awfishub_app;

DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."EmployeeDocument" FROM %I', role_name);
      EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_employee_document_guard() FROM %I', role_name);
      EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_employee_document_audit_guard() FROM %I', role_name);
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
    RAISE EXCEPTION 'Document migration self-check: Administrator permissions changed';
  END IF;
  IF (SELECT count(*) FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
      WHERE rp."roleId"=hr_id AND p."code" IN ('documents.view','documents.manage') AND rp."scope"='ORG') <> 2
     OR (SELECT count(*) FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
      WHERE rp."roleId"=founder_id AND p."code" IN ('documents.view','documents.manage') AND rp."scope"='ORG') <> 2
     OR EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
      WHERE rp."roleId"=admin_id AND p."code" LIKE 'documents.%')
     OR NOT pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','SELECT,INSERT,UPDATE')
     OR pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','DELETE') THEN
    RAISE EXCEPTION 'Document migration self-check: permission coverage or restricted privileges are incorrect';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
    AND pg_catalog.has_table_privilege(r.oid,'public."EmployeeDocument"'::regclass,'SELECT,INSERT,UPDATE,DELETE')) THEN
    RAISE EXCEPTION 'Document migration self-check: optional Supabase role has table privileges';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) acl
    WHERE c.oid='public."EmployeeDocument"'::regclass AND acl.grantee=0
      AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')
  ) THEN
    RAISE EXCEPTION 'Document migration self-check: PUBLIC has table privileges';
  END IF;
  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'Document migration self-check: Administrator delegation policy changed';
  END IF;
END $$;

COMMIT;

-- One-time, Supabase development only: move the existing founder Auth link and protected FOUNDER role
-- from DEMO-F01 to Pooja Ahire (ML-F01), retaining the Auth UUID and historical demo row.
-- Requires the founder_test_email_real_identity Prisma migration first.
BEGIN;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;

DO $$
DECLARE
  source_id uuid;
  active_founder_count integer;
  active_permission_count integer;
  active_bundle_count integer;
  active_department_count integer;
  tds_access_count integer;
  tds_credential_count integer;
  tds_session_count integer;
BEGIN
  IF NOT public.awfishub_is_development()
     OR NOT EXISTS (SELECT 1 FROM public."DeploymentEnvironment"
                    WHERE "id" = 1 AND "environment" = 'development' AND "projectRef" = 'dvhunjdjfvowkbtmmvsf') THEN
    RAISE EXCEPTION 'refusing founder reconciliation outside the expected Supabase development project';
  END IF;
  IF (SELECT count(*) FROM public."Employee" WHERE "employeeId" = 'ML-F01') <> 0 THEN
    RAISE EXCEPTION 'ML-F01 already exists; refusing to merge employee records';
  END IF;
  IF (SELECT count(*) FROM public."Employee" WHERE "email" = 'founder@awfishub.test') <> 1
     OR (SELECT count(*) FROM public."Employee" WHERE "employeeId" = 'DEMO-F01'
                    AND "email" = 'founder@awfishub.test' AND "authUserId" IS NOT NULL
                    AND "status" = 'ACTIVE' AND NOT "isDemo" AND "identityVerifiedAt" IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'founder Auth source row differs from the reviewed preflight; refusing';
  END IF;
  SELECT "id" INTO source_id FROM public."Employee" WHERE "employeeId" = 'DEMO-F01';
  SELECT count(*) INTO active_founder_count FROM public."EmployeeRole" er
    JOIN public."Role" r ON r."id" = er."roleId"
    WHERE er."employeeId" = source_id AND er."revokedAt" IS NULL AND r."code" = 'FOUNDER';
  IF active_founder_count <> 1 OR EXISTS (
    SELECT 1 FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
    WHERE er."employeeId" = source_id AND er."revokedAt" IS NULL AND r."code" <> 'FOUNDER') THEN
    RAISE EXCEPTION 'Founder Demo role assignments differ from the reviewed preflight; refusing';
  END IF;
  SELECT count(*) INTO active_permission_count FROM public."EmployeePermissionGrant" WHERE "employeeId" = source_id AND "revokedAt" IS NULL;
  SELECT count(*) INTO active_bundle_count FROM public."EmployeeBundleGrant" WHERE "employeeId" = source_id AND "revokedAt" IS NULL;
  SELECT count(*) INTO active_department_count FROM public."DepartmentAccessGrant" WHERE "employeeId" = source_id AND "revokedAt" IS NULL;
  SELECT count(*) INTO tds_access_count FROM public."TdsAccess" WHERE "employeeId" = source_id;
  SELECT count(*) INTO tds_credential_count FROM public."TdsCredential" WHERE "employeeId" = source_id;
  SELECT count(*) INTO tds_session_count FROM public."TdsSession" WHERE "employeeId" = source_id;
  IF active_permission_count + active_bundle_count + active_department_count + tds_access_count
     + tds_credential_count + tds_session_count <> 0 THEN
    RAISE EXCEPTION 'Founder Demo has additional grants or TDS records; refusing partial transfer';
  END IF;
  IF NOT pg_catalog.pg_has_role(current_user,
       (SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = 'public."EmployeeRole"'::regclass), 'USAGE') THEN
    RAISE EXCEPTION 'current role cannot assign or revoke the protected FOUNDER role';
  END IF;
END $$;

CREATE TEMP TABLE _founder_transfer ON COMMIT DROP AS
SELECT "id" AS old_employee_id, "authUserId" AS auth_user_id
FROM public."Employee" WHERE "employeeId" = 'DEMO-F01';

-- Free the unique email while preserving the old demo markers and unlinking its Auth UUID.
UPDATE public."Employee" e
SET "email" = 'founder-demo@awfishub.test', "authUserId" = NULL
FROM _founder_transfer x WHERE e."id" = x.old_employee_id;

-- Create the real, verified employee identity with the same Supabase Auth UUID.
INSERT INTO public."Employee" (
  "id", "employeeId", "name", "email", "authUserId", "designation", "role", "status",
  "isDemo", "identityVerifiedAt", "identityVerifiedById", "createdAt", "updatedAt"
)
SELECT gen_random_uuid(), 'ML-F01', 'Pooja Ahire', 'founder@awfishub.test', x.auth_user_id,
       'Founder', 'FOUNDER', 'ACTIVE', false, clock_timestamp(), NULL, clock_timestamp(), clock_timestamp()
FROM _founder_transfer x;

-- Move the protected FOUNDER role. The owner-only database trigger is deliberately retained and enforced.
INSERT INTO public."EmployeeRole" (
  "id", "employeeId", "roleId", "activeSlot", "validFrom", "assignedById", "reason", "createdAt"
)
SELECT gen_random_uuid(), e."id", r."id", true, clock_timestamp(), NULL,
       'Owner-approved identity reconciliation: Pooja Ahire replaces the linked demo founder profile.', clock_timestamp()
FROM public."Employee" e CROSS JOIN public."Role" r
WHERE e."employeeId" = 'ML-F01' AND r."code" = 'FOUNDER' AND r."isActive" AND r."isProtected";

UPDATE public."EmployeeRole" er
SET "revokedAt" = clock_timestamp(), "activeSlot" = NULL, "revokedById" = NULL,
    "revokeReason" = 'Owner-approved identity reconciliation: protected FOUNDER role moved to Pooja Ahire.'
FROM _founder_transfer x JOIN public."Role" r ON r."code" = 'FOUNDER'
WHERE er."employeeId" = x.old_employee_id AND er."roleId" = r."id" AND er."revokedAt" IS NULL;

UPDATE public."Employee" e
SET "name" = 'Retired Founder Demo', "role" = 'EMPLOYEE', "status" = 'INACTIVE',
    "isDemo" = true, "identityVerifiedAt" = NULL, "identityVerifiedById" = NULL,
    "updatedAt" = clock_timestamp()
FROM _founder_transfer x WHERE e."id" = x.old_employee_id;

INSERT INTO public."AuditLog" ("id", "userId", "action", "entity", "entityId", "details", "ipAddress", "createdAt")
SELECT gen_random_uuid(), NULL, 'UPDATE', 'Employee', e."id"::text,
       'Owner-approved Supabase development identity reconciliation: founder Auth link and protected FOUNDER role moved to Pooja Ahire (ML-F01).',
       '127.0.0.1', clock_timestamp()
FROM public."Employee" e WHERE e."employeeId" = 'ML-F01';

DO $$
BEGIN
  IF (SELECT count(*) FROM public."Employee" WHERE "employeeId" = 'ML-F01' AND "email" = 'founder@awfishub.test'
      AND "authUserId" IS NOT NULL AND "status" = 'ACTIVE' AND NOT "isDemo" AND "identityVerifiedAt" IS NOT NULL) <> 1
     OR (SELECT count(*) FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId" = e."id"
         JOIN public."Role" r ON r."id" = er."roleId"
         WHERE e."employeeId" = 'ML-F01' AND er."revokedAt" IS NULL AND r."code" = 'FOUNDER') <> 1
     OR (SELECT count(*) FROM public."Employee" WHERE "employeeId" = 'DEMO-F01' AND "status" = 'INACTIVE'
         AND "isDemo" AND "authUserId" IS NULL) <> 1 THEN
    RAISE EXCEPTION 'founder reconciliation final-state check failed; rolling back';
  END IF;
END $$;

COMMIT;

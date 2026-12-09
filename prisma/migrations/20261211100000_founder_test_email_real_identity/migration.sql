-- Allow the established Pooja Ahire employee record to use founder@awfishub.test as a real identity.
-- DEMO-* employee codes remain demo identities regardless of email; all other @awfishub.test identities
-- remain demo identities. Only the exact ML-F01 + founder@awfishub.test pair is exempt.
-- This is additive to G5 and retains its development-only, fail-closed protection for DEMO-* employees.

DO $$
BEGIN
  IF to_regprocedure('public.awfishub_is_demo_employee(uuid)') IS NULL
     OR to_regprocedure('public.awfishub_demo_identity_guard()') IS NULL THEN
    RAISE EXCEPTION 'founder email exception requires the G5 development environment guard';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.awfishub_is_demo_employee(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public."Employee" e
                 WHERE e."id" = p_employee
                   AND (upper(e."employeeId") LIKE 'DEMO-%'
                        OR (lower(e."email") LIKE '%@awfishub.test'
                            AND NOT (upper(e."employeeId") = 'ML-F01'
                                     AND lower(e."email") = 'founder@awfishub.test'))))
$$;

CREATE OR REPLACE FUNCTION public.awfishub_demo_identity_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  has_code boolean := upper(NEW."employeeId") LIKE 'DEMO-%';
  has_mail boolean := lower(NEW."email") LIKE '%@awfishub.test'
                      AND NOT (upper(NEW."employeeId") = 'ML-F01'
                               AND lower(NEW."email") = 'founder@awfishub.test');
BEGIN
  IF has_code IS DISTINCT FROM has_mail THEN
    PERFORM rbac_fail('a demo identity needs both a DEMO- employee code and an @awfishub.test email, except the approved ML-F01 founder identity');
  END IF;
  IF has_code AND (TG_OP = 'INSERT'
                   OR NEW."employeeId" IS DISTINCT FROM OLD."employeeId"
                   OR NEW."email" IS DISTINCT FROM OLD."email"
                   OR (NEW."authUserId" IS NOT NULL AND NEW."authUserId" IS DISTINCT FROM OLD."authUserId")
                   OR (NEW."status" = 'ACTIVE' AND OLD."status" IS DISTINCT FROM 'ACTIVE')
                   OR (NEW."identityVerifiedAt" IS NOT NULL AND OLD."identityVerifiedAt" IS NULL)) THEN
    IF NOT awfishub_is_development() THEN
      PERFORM rbac_fail('demo identities exist only in the marked development environment');
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Fail-closed self-checks for the exact exception and retained demo behavior.
DO $$
BEGIN
  IF public.awfishub_is_demo_employee(
       (SELECT e."id" FROM public."Employee" e
        WHERE upper(e."employeeId") = 'ML-F01' AND lower(e."email") = 'founder@awfishub.test' LIMIT 1)
     ) THEN
    RAISE EXCEPTION 'founder email exception self-check failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
                 WHERE p.oid = 'public.awfishub_is_demo_employee(uuid)'::regprocedure
                   AND p.proconfig = ARRAY['search_path=pg_catalog, public, pg_temp']) THEN
    RAISE EXCEPTION 'demo predicate security self-check failed';
  END IF;
END $$;

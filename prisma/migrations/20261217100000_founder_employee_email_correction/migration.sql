BEGIN;

-- Refuse to change the catalogue if existing employee records collide after normalization.
-- No employee records are modified by this migration.
DO $$
DECLARE duplicate_groups bigint;
BEGIN
  SELECT count(*) INTO duplicate_groups
    FROM (
      SELECT lower(btrim("email"))
        FROM public."Employee"
       GROUP BY lower(btrim("email"))
      HAVING count(*) > 1
    ) duplicates;
  IF duplicate_groups > 0 THEN
    RAISE EXCEPTION 'migration 33: case-insensitive employee email duplicates exist; resolve them through the approved correction workflow before retrying';
  END IF;
END $$;

CREATE UNIQUE INDEX "Employee_email_lower_btrim_key"
  ON public."Employee" (lower(btrim("email")));

-- DEMO-* remains the authoritative development marker after email correction. A synthetic-domain
-- address still requires a DEMO-* code; DEMO-* records can use a reachable address, but any such
-- identity-changing update remains restricted to the database-marked development environment.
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
  IF has_mail AND NOT has_code THEN
    PERFORM public.rbac_fail('an @awfishub.test identity needs a DEMO- employee code');
  END IF;
  IF has_code AND (TG_OP = 'INSERT'
                   OR NEW."employeeId" IS DISTINCT FROM OLD."employeeId"
                   OR NEW."email" IS DISTINCT FROM OLD."email"
                   OR (NEW."authUserId" IS NOT NULL AND NEW."authUserId" IS DISTINCT FROM OLD."authUserId")
                   OR (NEW."status" = 'ACTIVE' AND OLD."status" IS DISTINCT FROM 'ACTIVE')
                   OR (NEW."identityVerifiedAt" IS NOT NULL AND OLD."identityVerifiedAt" IS NULL)) THEN
    IF NOT public.awfishub_is_development() THEN
      PERFORM public.rbac_fail('demo identities exist only in the marked development environment');
    END IF;
  END IF;
  RETURN NEW;
END $$;

COMMIT;

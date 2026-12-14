-- HR-002B: allocate organization-wide AWF employee numbers without client input.
-- Existing identifiers are retained. The sequence starts above every existing numeric AWF suffix.
-- Employee.employeeId immutability is already enforced by Employee_h3_identity_immutable; that applied guard is unchanged.
BEGIN;

LOCK TABLE public."Employee" IN ACCESS EXCLUSIVE MODE;

CREATE SEQUENCE public."EmployeeNumber_seq" AS bigint INCREMENT BY 1 MINVALUE 1 START WITH 1 NO CYCLE;

DO $migration$
DECLARE
  highest numeric;
BEGIN
  SELECT MAX(CASE
               WHEN "employeeId" ~ '^AWF-[0-9]{1,19}$' THEN
                 CASE WHEN substring("employeeId" FROM 5)::numeric BETWEEN 1 AND 9223372036854775807
                      THEN substring("employeeId" FROM 5)::numeric END
             END)
    INTO highest
    FROM public."Employee";
  IF highest IS NOT NULL THEN
    PERFORM setval('public."EmployeeNumber_seq"'::regclass, highest::bigint, true);
  END IF;
END
$migration$;

REVOKE ALL ON SEQUENCE public."EmployeeNumber_seq" FROM PUBLIC;
GRANT USAGE ON SEQUENCE public."EmployeeNumber_seq" TO awfishub_app;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE public."EmployeeNumber_seq" FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;

COMMIT;

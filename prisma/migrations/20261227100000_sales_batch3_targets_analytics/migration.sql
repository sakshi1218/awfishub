BEGIN;

CREATE TABLE public."SalesCommercialTarget" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "employeeId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "periodYear" integer NOT NULL CHECK ("periodYear" BETWEEN 2000 AND 9999),
  "periodMonth" integer NOT NULL CHECK ("periodMonth" BETWEEN 1 AND 12),
  "pillar" text NOT NULL DEFAULT 'ALL' CHECK ("pillar" IN ('ALL','EDUCATION','INNOVATION','AI_IT_SOLUTIONS')),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "targetValue" numeric(19,4) NOT NULL CHECK ("targetValue" >= 0),
  "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE ("employeeId","periodYear","periodMonth","pillar","currency")
);
CREATE INDEX "SalesCommercialTarget_periodYear_periodMonth_pillar_idx"
  ON public."SalesCommercialTarget"("periodYear","periodMonth","pillar");

ALTER TABLE public."SalesCommercialTarget" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."SalesCommercialTarget" FROM PUBLIC;
DO $$ BEGIN
  IF to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."SalesCommercialTarget" FROM anon'; END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."SalesCommercialTarget" FROM authenticated'; END IF;
  IF to_regrole('service_role') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."SalesCommercialTarget" FROM service_role'; END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON public."SalesCommercialTarget" TO awfishub_app;
CREATE POLICY awfishub_app_all ON public."SalesCommercialTarget"
  FOR ALL TO awfishub_app USING (true) WITH CHECK (true);

COMMIT;

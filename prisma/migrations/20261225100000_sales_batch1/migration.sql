BEGIN;

-- SAL-001 through SAL-004. Additive schema extension; existing College, CollegeContact,
-- SalesLead and SalesFollowup identifiers and relationships remain intact.
CREATE TABLE public."SalesAccount" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL CHECK (length(btrim("name")) BETWEEN 1 AND 200),
  "legalName" text,
  "accountType" text NOT NULL DEFAULT 'COMPANY' CHECK ("accountType" IN ('COMPANY','EDUCATIONAL_INSTITUTION','NON_PROFIT','GOVERNMENT','OTHER')),
  "website" text,
  "domain" text,
  "normalizedName" text NOT NULL,
  "status" text NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE','INACTIVE','DUPLICATE_REVIEW')),
  "notes" text,
  "createdById" uuid REFERENCES public."Employee"("id") ON DELETE SET NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SalesAccount_normalizedName_idx" ON public."SalesAccount"("normalizedName");
CREATE INDEX "SalesAccount_domain_idx" ON public."SalesAccount"("domain");
CREATE INDEX "SalesAccount_status_name_idx" ON public."SalesAccount"("status","name");

CREATE TABLE public."SalesAccountPillar" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId" uuid NOT NULL REFERENCES public."SalesAccount"("id") ON DELETE CASCADE,
  "pillar" text NOT NULL CHECK ("pillar" IN ('EDUCATION','INNOVATION','AI_IT_SOLUTIONS')),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "SalesAccountPillar_account_pillar_key" UNIQUE ("accountId","pillar")
);
CREATE INDEX "SalesAccountPillar_pillar_account_idx" ON public."SalesAccountPillar"("pillar","accountId");

CREATE TABLE public."SalesContact" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId" uuid NOT NULL REFERENCES public."SalesAccount"("id") ON DELETE CASCADE,
  "collegeContactId" uuid UNIQUE REFERENCES public."CollegeContact"("id") ON DELETE SET NULL,
  "name" text NOT NULL CHECK (length(btrim("name")) BETWEEN 1 AND 120),
  "designation" text,
  "department" text,
  "phone" text,
  "email" text,
  "isPrimary" boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE','INACTIVE')),
  "createdById" uuid REFERENCES public."Employee"("id") ON DELETE SET NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SalesContact_account_name_idx" ON public."SalesContact"("accountId","name");
CREATE INDEX "SalesContact_email_idx" ON public."SalesContact"("email");
CREATE INDEX "SalesContact_phone_idx" ON public."SalesContact"("phone");

ALTER TABLE public."College" ADD COLUMN "salesAccountId" uuid UNIQUE REFERENCES public."SalesAccount"("id") ON DELETE SET NULL;
ALTER TABLE public."SalesLead"
  ADD COLUMN "pillar" text CHECK ("pillar" IS NULL OR "pillar" IN ('EDUCATION','INNOVATION','AI_IT_SOLUTIONS')),
  ADD COLUMN "salesAccountId" uuid REFERENCES public."SalesAccount"("id") ON DELETE SET NULL,
  ADD COLUMN "salesContactId" uuid REFERENCES public."SalesContact"("id") ON DELETE SET NULL,
  ADD COLUMN "qualificationNotes" text,
  ADD COLUMN "decisionProcess" text,
  ADD COLUMN "expectedCloseAt" timestamptz(3),
  ADD COLUMN "estimatedDealAmount" numeric(19,4) CHECK ("estimatedDealAmount" IS NULL OR "estimatedDealAmount" >= 0),
  ADD COLUMN "currency" text CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$');
CREATE INDEX "SalesLead_pillar_currentStage_updatedAt_idx" ON public."SalesLead"("pillar","currentStage","updatedAt");
CREATE INDEX "SalesLead_salesAccountId_idx" ON public."SalesLead"("salesAccountId");

CREATE TABLE public."SalesLeadStageHistory" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "leadId" uuid NOT NULL REFERENCES public."SalesLead"("id") ON DELETE CASCADE,
  "fromStage" text,
  "toStage" text NOT NULL,
  "actorId" uuid REFERENCES public."Employee"("id") ON DELETE SET NULL,
  "reason" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SalesLeadStageHistory_lead_created_idx" ON public."SalesLeadStageHistory"("leadId","createdAt");
CREATE INDEX "SalesLeadStageHistory_actor_created_idx" ON public."SalesLeadStageHistory"("actorId","createdAt");

ALTER TABLE public."SalesFollowup"
  ADD COLUMN "scheduledAt" timestamptz(3),
  ADD COLUMN "outcomeDetails" text;

-- One account per College row. This mapping keeps duplicate legacy names/websites distinct.
CREATE TEMP TABLE "_SalesBatch1CollegeAccountMap" ON COMMIT DROP AS
SELECT c."id" AS "collegeId", gen_random_uuid() AS "accountId"
FROM public."College" c
WHERE c."salesAccountId" IS NULL;

INSERT INTO public."SalesAccount" ("id","name","accountType","website","normalizedName","status","createdById","createdAt","updatedAt")
SELECT m."accountId", c."name", 'EDUCATIONAL_INSTITUTION', c."website", lower(regexp_replace(btrim(c."name"), '\s+', ' ', 'g')),
       CASE WHEN c."status" = 'ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END, NULL, now(), now()
FROM "_SalesBatch1CollegeAccountMap" m JOIN public."College" c ON c."id" = m."collegeId";

UPDATE public."College" c SET "salesAccountId" = m."accountId"
FROM "_SalesBatch1CollegeAccountMap" m
WHERE c."id" = m."collegeId";

INSERT INTO public."SalesAccountPillar" ("accountId","pillar")
SELECT c."salesAccountId", 'EDUCATION' FROM public."College" c WHERE c."salesAccountId" IS NOT NULL
ON CONFLICT ("accountId","pillar") DO NOTHING;

INSERT INTO public."SalesContact" ("accountId","collegeContactId","name","designation","department","phone","email","isPrimary","createdById","createdAt","updatedAt")
SELECT c."salesAccountId", cc."id", cc."name", cc."designation", cc."department", cc."phone", cc."email", cc."isPrimary", NULL, now(), now()
FROM public."CollegeContact" cc JOIN public."College" c ON c."id" = cc."collegeId"
WHERE c."salesAccountId" IS NOT NULL
ON CONFLICT ("collegeContactId") DO NOTHING;

-- Only explicit College foreign keys establish account links for legacy leads. Pillar/currency/amount
-- remain NULL for all legacy opportunities until reviewed; the historic float field is not recast.
UPDATE public."SalesLead" l SET "salesAccountId" = c."salesAccountId"
FROM public."College" c WHERE l."collegeId" = c."id" AND l."salesAccountId" IS NULL;

-- A baseline is recorded at migration time; it does not claim an unknown historical actor or transition date.
INSERT INTO public."SalesLeadStageHistory" ("leadId","fromStage","toStage","actorId","reason","createdAt")
SELECT l."id", NULL, l."currentStage", NULL, 'Legacy stage baseline; prior transition history is unavailable.', now()
FROM public."SalesLead" l;

ALTER TABLE public."SalesAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SalesAccountPillar" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SalesContact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SalesLeadStageHistory" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."SalesAccount",public."SalesAccountPillar",public."SalesContact",public."SalesLeadStageHistory" FROM PUBLIC;
DO $$ BEGIN
  IF to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."SalesAccount",public."SalesAccountPillar",public."SalesContact",public."SalesLeadStageHistory" FROM anon'; END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."SalesAccount",public."SalesAccountPillar",public."SalesContact",public."SalesLeadStageHistory" FROM authenticated'; END IF;
  IF to_regrole('service_role') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."SalesAccount",public."SalesAccountPillar",public."SalesContact",public."SalesLeadStageHistory" FROM service_role'; END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON public."SalesAccount",public."SalesAccountPillar",public."SalesContact" TO awfishub_app;
REVOKE ALL ON public."SalesLeadStageHistory" FROM awfishub_app;
GRANT SELECT,INSERT ON public."SalesLeadStageHistory" TO awfishub_app;
CREATE POLICY awfishub_app_all ON public."SalesAccount" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."SalesAccountPillar" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."SalesContact" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."SalesLeadStageHistory" FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."SalesLeadStageHistory" FOR INSERT TO awfishub_app WITH CHECK (true);

COMMIT;

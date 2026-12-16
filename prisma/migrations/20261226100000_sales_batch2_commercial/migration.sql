BEGIN;

ALTER TABLE public."SalesFollowup"
  ADD COLUMN "status" text NOT NULL DEFAULT 'COMPLETED',
  ADD COLUMN "completedAt" timestamptz(3),
  ADD COLUMN "cancelledAt" timestamptz(3);
ALTER TABLE public."SalesFollowup"
  ADD CONSTRAINT "SalesFollowup_status_check" CHECK ("status" IN ('SCHEDULED','COMPLETED','CANCELLED'));
UPDATE public."SalesFollowup" SET "status"='SCHEDULED' WHERE "scheduledAt" IS NOT NULL;
UPDATE public."SalesFollowup" SET "completedAt"="followupDate" WHERE "status"='COMPLETED';

CREATE TABLE public."SalesFollowupEvent" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "followupId" uuid NOT NULL REFERENCES public."SalesFollowup"("id") ON DELETE CASCADE,
  "actorId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "eventType" text NOT NULL CHECK ("eventType" IN ('SCHEDULED','COMPLETED','CANCELLED','RESCHEDULED','UPDATED')),
  "details" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SalesFollowupEvent_followupId_createdAt_idx" ON public."SalesFollowupEvent"("followupId","createdAt");
INSERT INTO public."SalesFollowupEvent" ("followupId","actorId","eventType","details","createdAt")
SELECT f."id",f."conductedById",f."status",jsonb_build_object('migrationBaseline',true),f."createdAt" FROM public."SalesFollowup" f;

CREATE TABLE public."SalesProposal" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "leadId" uuid NOT NULL UNIQUE REFERENCES public."SalesLead"("id") ON DELETE CASCADE,
  "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "currentVersion" integer NOT NULL DEFAULT 1 CHECK ("currentVersion">0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);

CREATE TABLE public."SalesQuoteVersion" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "proposalId" uuid NOT NULL REFERENCES public."SalesProposal"("id") ON DELETE CASCADE,
  "version" integer NOT NULL CHECK ("version">0),
  "status" text NOT NULL DEFAULT 'DRAFT' CHECK ("status" IN ('DRAFT','IN_REVIEW','APPROVED','SENT','ACCEPTED','REJECTED','EXPIRED')),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "requiresPricingAuthorization" boolean NOT NULL DEFAULT false,
  "validUntil" date,
  "terms" text,
  "subtotal" numeric(19,4) NOT NULL CHECK ("subtotal">=0),
  "discountAmount" numeric(19,4) NOT NULL DEFAULT 0 CHECK ("discountAmount">=0),
  "taxAmount" numeric(19,4) NOT NULL DEFAULT 0 CHECK ("taxAmount">=0),
  "total" numeric(19,4) NOT NULL CHECK ("total">=0),
  "preparedById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "authorizedById" uuid REFERENCES public."Employee"("id") ON DELETE SET NULL,
  "authorizationReason" text,
  "sentAt" timestamptz(3),
  "decidedAt" timestamptz(3),
  "decisionReason" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE ("proposalId","version"),
  CHECK ("discountAmount" <= "subtotal"),
  CHECK ("total" = "subtotal" - "discountAmount" + "taxAmount")
);
CREATE INDEX "SalesQuoteVersion_status_validUntil_idx" ON public."SalesQuoteVersion"("status","validUntil");

CREATE TABLE public."SalesQuoteLineItem" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "quoteVersionId" uuid NOT NULL REFERENCES public."SalesQuoteVersion"("id") ON DELETE CASCADE,
  "position" integer NOT NULL CHECK ("position">0),
  "description" text NOT NULL CHECK (length(btrim("description")) BETWEEN 1 AND 500),
  "quantity" numeric(19,4) NOT NULL CHECK ("quantity">0),
  "unitPrice" numeric(19,4) NOT NULL CHECK ("unitPrice">=0),
  "discountAmount" numeric(19,4) NOT NULL DEFAULT 0 CHECK ("discountAmount">=0),
  "taxAmount" numeric(19,4) NOT NULL DEFAULT 0 CHECK ("taxAmount">=0),
  "lineTotal" numeric(19,4) NOT NULL CHECK ("lineTotal">=0),
  UNIQUE ("quoteVersionId","position"),
  CHECK ("discountAmount" <= "quantity" * "unitPrice"),
  CHECK ("lineTotal" = round("quantity" * "unitPrice" - "discountAmount" + "taxAmount",4))
);
CREATE INDEX "SalesQuoteLineItem_quoteVersionId_idx" ON public."SalesQuoteLineItem"("quoteVersionId");

CREATE TABLE public."SalesDealClosure" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "leadId" uuid NOT NULL REFERENCES public."SalesLead"("id") ON DELETE CASCADE,
  "quoteVersionId" uuid NOT NULL REFERENCES public."SalesQuoteVersion"("id") ON DELETE CASCADE,
  "closedDealValue" numeric(19,4) NOT NULL CHECK ("closedDealValue">=0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "closedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "closedById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SalesDealClosure_leadId_closedAt_idx" ON public."SalesDealClosure"("leadId","closedAt");

CREATE TABLE public."SalesHandoverPackage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "leadId" uuid NOT NULL REFERENCES public."SalesLead"("id") ON DELETE CASCADE,
  "version" integer NOT NULL CHECK ("version">0),
  "idempotencyKey" text NOT NULL UNIQUE,
  "payload" jsonb NOT NULL,
  "checksum" text NOT NULL CHECK ("checksum" ~ '^[a-f0-9]{64}$'),
  "status" text NOT NULL DEFAULT 'DRAFT' CHECK ("status" IN ('DRAFT','SUBMITTED')),
  "submittedAt" timestamptz(3),
  "submittedById" uuid,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE ("leadId","version"),
  CHECK (("status"='DRAFT' AND "submittedAt" IS NULL) OR ("status"='SUBMITTED' AND "submittedAt" IS NOT NULL AND "submittedById" IS NOT NULL))
);
CREATE INDEX "SalesHandoverPackage_status_submittedAt_idx" ON public."SalesHandoverPackage"("status","submittedAt");

CREATE FUNCTION public.sales_quote_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE quote_status text; quote_id uuid;
BEGIN
  IF TG_TABLE_NAME='SalesQuoteVersion' THEN
    quote_id := CASE WHEN TG_OP='DELETE' THEN OLD."id" ELSE NEW."id" END;
    quote_status := CASE WHEN TG_OP='DELETE' THEN OLD."status" ELSE OLD."status" END;
    IF TG_OP='DELETE' AND pg_trigger_depth()>1 THEN RETURN OLD; END IF;
    IF TG_OP='DELETE' AND OLD."status" IN ('SENT','ACCEPTED','REJECTED','EXPIRED') THEN RAISE EXCEPTION 'sent quotation versions are immutable'; END IF;
    IF TG_OP='UPDATE' AND OLD."status"='SENT' AND NEW."status" NOT IN ('SENT','ACCEPTED','REJECTED','EXPIRED') THEN RAISE EXCEPTION 'invalid sent quotation lifecycle transition'; END IF;
    IF TG_OP='UPDATE' AND OLD."status" IN ('ACCEPTED','REJECTED','EXPIRED') AND NEW."status" IS DISTINCT FROM OLD."status" THEN RAISE EXCEPTION 'quotation decision is final'; END IF;
    IF TG_OP='UPDATE' AND OLD."status" IN ('SENT','ACCEPTED','REJECTED','EXPIRED') AND
       (NEW."proposalId",NEW."version",NEW."currency",NEW."requiresPricingAuthorization",NEW."validUntil",NEW."terms",NEW."subtotal",NEW."discountAmount",NEW."taxAmount",NEW."total",NEW."preparedById",NEW."sentAt",NEW."authorizedById",NEW."authorizationReason")
       IS DISTINCT FROM
       (OLD."proposalId",OLD."version",OLD."currency",OLD."requiresPricingAuthorization",OLD."validUntil",OLD."terms",OLD."subtotal",OLD."discountAmount",OLD."taxAmount",OLD."total",OLD."preparedById",OLD."sentAt",OLD."authorizedById",OLD."authorizationReason") THEN
      RAISE EXCEPTION 'sent quotation versions are immutable';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP='DELETE' AND pg_trigger_depth()>1 THEN RETURN OLD; END IF;
  quote_id := CASE WHEN TG_OP='DELETE' THEN OLD."quoteVersionId" ELSE NEW."quoteVersionId" END;
  SELECT "status" INTO quote_status FROM public."SalesQuoteVersion" WHERE "id"=quote_id;
  IF quote_status IS DISTINCT FROM 'DRAFT' THEN RAISE EXCEPTION 'quotation lines are immutable after draft'; END IF;
  IF TG_OP='UPDATE' THEN
    SELECT "status" INTO quote_status FROM public."SalesQuoteVersion" WHERE "id"=OLD."quoteVersionId";
    IF quote_status IS DISTINCT FROM 'DRAFT' THEN RAISE EXCEPTION 'quotation lines are immutable after draft'; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER "SalesQuoteVersion_immutable" BEFORE UPDATE OR DELETE ON public."SalesQuoteVersion" FOR EACH ROW EXECUTE FUNCTION public.sales_quote_immutable_guard();
CREATE TRIGGER "SalesQuoteLineItem_immutable" BEFORE INSERT OR UPDATE OR DELETE ON public."SalesQuoteLineItem" FOR EACH ROW EXECUTE FUNCTION public.sales_quote_immutable_guard();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['SalesFollowupEvent','SalesProposal','SalesQuoteVersion','SalesQuoteLineItem','SalesDealClosure','SalesHandoverPackage'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
    IF to_regrole('anon') IS NOT NULL THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon',t); END IF;
    IF to_regrole('authenticated') IS NOT NULL THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated',t); END IF;
    IF to_regrole('service_role') IS NOT NULL THEN EXECUTE format('REVOKE ALL ON public.%I FROM service_role',t); END IF;
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO awfishub_app',t);
    EXECUTE format('CREATE POLICY awfishub_app_all ON public.%I FOR ALL TO awfishub_app USING (true) WITH CHECK (true)',t);
  END LOOP;
END $$;
REVOKE ALL ON public."SalesFollowupEvent" FROM awfishub_app;
GRANT SELECT,INSERT ON public."SalesFollowupEvent" TO awfishub_app;
REVOKE ALL ON public."SalesDealClosure" FROM awfishub_app;
GRANT SELECT,INSERT ON public."SalesDealClosure" TO awfishub_app;
REVOKE ALL ON FUNCTION public.sales_quote_immutable_guard() FROM PUBLIC;

COMMIT;

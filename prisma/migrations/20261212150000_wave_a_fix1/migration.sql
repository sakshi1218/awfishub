-- Wave A correction A-FIX-1: department asset custody and mandatory VIDEO URLs.
-- This migration is additive and intentionally fails if existing data violates the new invariants.

ALTER TABLE public."Asset" ADD COLUMN "assignedDepartmentId" uuid;
ALTER TABLE public."AssetAssignment" ADD COLUMN "fromDepartmentId" uuid;
ALTER TABLE public."AssetAssignment" ADD COLUMN "toDepartmentId" uuid;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public."Asset" WHERE "assignedToId" IS NOT NULL AND "assignedDepartmentId" IS NOT NULL) THEN
    RAISE EXCEPTION 'A-FIX-1: existing assets have both employee and department custody';
  END IF;
  IF EXISTS (SELECT 1 FROM public."MediaItem" WHERE "type" = 'VIDEO' AND ("url" IS NULL OR btrim("url") = '' OR lower(left(btrim("url"), 8)) <> 'https://')) THEN
    RAISE EXCEPTION 'A-FIX-1: existing VIDEO media requires a non-empty HTTPS URL';
  END IF;
END $$;

ALTER TABLE public."Asset" ADD CONSTRAINT "Asset_assignedDepartmentId_fkey"
  FOREIGN KEY ("assignedDepartmentId") REFERENCES public."Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Asset_assignedDepartmentId_idx" ON public."Asset" ("assignedDepartmentId");
ALTER TABLE public."Asset" ADD CONSTRAINT "Asset_single_holder_check"
  CHECK (NOT ("assignedToId" IS NOT NULL AND "assignedDepartmentId" IS NOT NULL));
ALTER TABLE public."Asset" DROP CONSTRAINT "Asset_holder_check";
ALTER TABLE public."Asset" ADD CONSTRAINT "Asset_holder_check"
  CHECK (("status" = 'ASSIGNED') = ("assignedToId" IS NOT NULL OR "assignedDepartmentId" IS NOT NULL));

ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_fromDepartmentId_fkey"
  FOREIGN KEY ("fromDepartmentId") REFERENCES public."Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_toDepartmentId_fkey"
  FOREIGN KEY ("toDepartmentId") REFERENCES public."Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "AssetAssignment_fromDepartmentId_idx" ON public."AssetAssignment" ("fromDepartmentId");
CREATE INDEX "AssetAssignment_toDepartmentId_idx" ON public."AssetAssignment" ("toDepartmentId");
ALTER TABLE public."AssetAssignment" DROP CONSTRAINT "AssetAssignment_action_check";
ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_custodian_shape_check"
  CHECK (
    ("action" = 'ASSIGN' AND "fromEmployeeId" IS NULL AND "fromDepartmentId" IS NULL AND (("toEmployeeId" IS NOT NULL) <> ("toDepartmentId" IS NOT NULL))) OR
    ("action" = 'RETURN' AND (("fromEmployeeId" IS NOT NULL) <> ("fromDepartmentId" IS NOT NULL)) AND "toEmployeeId" IS NULL AND "toDepartmentId" IS NULL) OR
    ("action" = 'TRANSFER' AND (("fromEmployeeId" IS NOT NULL) <> ("fromDepartmentId" IS NOT NULL)) AND (("toEmployeeId" IS NOT NULL) <> ("toDepartmentId" IS NOT NULL)))
  );

CREATE OR REPLACE FUNCTION public.awfishub_asset_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE holder record;
BEGIN
  PERFORM public.rbac_assert_eligible(NEW."actorId", 'asset actor');
  IF NOT public.rbac_holds_code(NEW."actorId", 'assets.manage') THEN PERFORM public.rbac_fail('asset actor lacks assets.manage'); END IF;
  IF TG_TABLE_NAME = 'AssetAssignment' THEN
    IF (NEW."toEmployeeId" IS NOT NULL) = (NEW."toDepartmentId" IS NOT NULL) AND NEW."action" <> 'RETURN' THEN
      PERFORM public.rbac_fail('asset custody must name exactly one employee or department');
    END IF;
    IF NEW."toEmployeeId" IS NOT NULL THEN
      SELECT e."status", e."isDemo" INTO holder FROM public."Employee" e WHERE e."id" = NEW."toEmployeeId" FOR SHARE;
      IF NOT FOUND OR holder."status" = 'INACTIVE' OR holder."isDemo" THEN PERFORM public.rbac_fail('assets are assigned only to active, non-demo employees'); END IF;
    ELSIF NEW."toDepartmentId" IS NOT NULL THEN
      SELECT d."isActive" INTO holder FROM public."Department" d WHERE d."id" = NEW."toDepartmentId" FOR SHARE;
      IF NOT FOUND OR NOT holder."isActive" THEN PERFORM public.rbac_fail('assets are assigned only to active departments'); END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE public."MediaItem" ADD CONSTRAINT "MediaItem_video_https_url_check"
  CHECK ("type" <> 'VIDEO' OR ("url" IS NOT NULL AND btrim("url") <> '' AND lower(left(btrim("url"), 8)) = 'https://'));

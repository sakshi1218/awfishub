-- A-FIX-1 closure: bind custody history to the locked pre-state and final Asset state.
-- The service inserts history before updating Asset; the deferred trigger validates the
-- resulting state at commit, so direct history inserts cannot stand alone.

CREATE OR REPLACE FUNCTION public.awfishub_asset_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  holder record;
  asset_state record;
BEGIN
  PERFORM public.rbac_assert_eligible(NEW."actorId", 'asset actor');
  IF NOT public.rbac_holds_code(NEW."actorId", 'assets.manage') THEN
    PERFORM public.rbac_fail('asset actor lacks assets.manage');
  END IF;

  IF TG_TABLE_NAME = 'AssetAssignment' THEN
    SELECT a."status", a."assignedToId", a."assignedDepartmentId"
      INTO asset_state
      FROM public."Asset" a
      WHERE a."id" = NEW."assetId"
      FOR UPDATE;
    IF NOT FOUND THEN PERFORM public.rbac_fail('asset does not exist'); END IF;

    IF NEW."action" = 'ASSIGN' THEN
      IF asset_state."status" <> 'AVAILABLE'
         OR asset_state."assignedToId" IS NOT NULL
         OR asset_state."assignedDepartmentId" IS NOT NULL THEN
        PERFORM public.rbac_fail('asset assignment requires an available, unassigned asset');
      END IF;
    ELSIF NEW."action" IN ('RETURN', 'TRANSFER') THEN
      IF asset_state."status" <> 'ASSIGNED'
         OR ((asset_state."assignedToId" IS NOT NULL) = (asset_state."assignedDepartmentId" IS NOT NULL))
         OR (NEW."fromEmployeeId" IS DISTINCT FROM asset_state."assignedToId")
         OR (NEW."fromDepartmentId" IS DISTINCT FROM asset_state."assignedDepartmentId") THEN
        PERFORM public.rbac_fail('asset history source does not match the current asset holder');
      END IF;
    ELSE
      PERFORM public.rbac_fail('unsupported asset custody action');
    END IF;

    IF NEW."toEmployeeId" IS NOT NULL THEN
      SELECT e."status", e."isDemo" INTO holder
        FROM public."Employee" e WHERE e."id" = NEW."toEmployeeId" FOR SHARE;
      IF NOT FOUND OR holder."status" = 'INACTIVE' OR holder."isDemo" THEN
        PERFORM public.rbac_fail('assets are assigned only to active, non-demo employees');
      END IF;
    ELSIF NEW."toDepartmentId" IS NOT NULL THEN
      SELECT d."isActive" INTO holder
        FROM public."Department" d WHERE d."id" = NEW."toDepartmentId" FOR SHARE;
      IF NOT FOUND OR NOT holder."isActive" THEN
        PERFORM public.rbac_fail('assets are assigned only to active departments');
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.awfishub_asset_history_final_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  asset_state record;
BEGIN
  SELECT a."status", a."assignedToId", a."assignedDepartmentId"
    INTO asset_state FROM public."Asset" a WHERE a."id" = NEW."assetId";
  IF NOT FOUND THEN PERFORM public.rbac_fail('asset does not exist'); END IF;

  IF NEW."action" = 'ASSIGN' OR NEW."action" = 'TRANSFER' THEN
    IF asset_state."status" <> 'ASSIGNED'
       OR (asset_state."assignedToId" IS DISTINCT FROM NEW."toEmployeeId")
       OR (asset_state."assignedDepartmentId" IS DISTINCT FROM NEW."toDepartmentId") THEN
      PERFORM public.rbac_fail('asset history does not match the final asset holder');
    END IF;
  ELSIF NEW."action" = 'RETURN' THEN
    IF asset_state."status" <> 'AVAILABLE'
       OR asset_state."assignedToId" IS NOT NULL
       OR asset_state."assignedDepartmentId" IS NOT NULL THEN
      PERFORM public.rbac_fail('asset return does not match the final asset state');
    END IF;
  ELSE
    PERFORM public.rbac_fail('unsupported asset custody action');
  END IF;
  RETURN NEW;
END $$;

CREATE CONSTRAINT TRIGGER "AssetAssignment_final_guard"
AFTER INSERT ON public."AssetAssignment"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.awfishub_asset_history_final_guard();

REVOKE ALL ON FUNCTION public.awfishub_asset_history_final_guard() FROM PUBLIC;
DO $$
DECLARE g text;
BEGIN
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g) THEN
      EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_asset_history_final_guard() FROM %I', g);
    END IF;
  END LOOP;
END $$;

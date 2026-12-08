-- Wave A, A0-1: owner-controlled administrative role changes.
--
-- WHAT THIS IS. ADMIN (and, from 20261212140000, MEDIA) become "system-assigned" roles (Role.systemAssignOnly). They are
-- assigned or revoked ONLY through public.awfishub_system_role_change(...), which only a session whose session_user is a
-- member of the table owner can complete. Every call requires a Founder approval reference and writes an append-only,
-- hash-chained public."RoleAdministrationLog" row in the same transaction.
--
-- WHAT THE DATABASE GUARANTEES. The application runtime login (awfishub_t_app via awfishub_app) cannot make these changes
-- under any supplied employee id or session variable: the guard trigger checks the authenticated session_user (which the
-- runtime cannot change; it cannot SET ROLE to the owner and SET SESSION AUTHORIZATION needs a superuser) and requires a
-- log row of the same transaction, and the runtime has no privilege on the log table or the procedure. session_user (not
-- current_user) is checked, so a SECURITY DEFINER function, if one were ever added, could not lend owner identity.
--
-- WHAT IT DOES NOT GUARANTEE. Founder approval is an operational requirement: PostgreSQL records the approval reference and
-- checks that the named approver currently holds FOUNDER, but cannot verify that the Founder actually approved. The
-- database owner and any superuser remain fully trusted: they can insert a matching log row by hand, disable or drop the
-- triggers, or rewrite the whole hash chain. For owner sessions the procedure, the log-row requirement and the trigger are
-- conventions that stop mistakes, not barriers. Bypasses are DETECTABLE (public.awfishub_role_admin_reconcile(), and the
-- external approval records), not preventable. Until named operator logins exist (separate administrator task), the log
-- identifies the database credential/session, not necessarily the individual operator.
--
-- Existing ADMIN assignments are NOT changed: each existing ADMIN assignment row (active or revoked) is recorded as a
-- BASELINE log row with its state at migration time.
--
-- Additive. New functions are named awfishub_* so the rbac_* set stays exactly 19. All are SECURITY INVOKER with a pinned
-- search_path and no EXECUTE for PUBLIC or any awfishub_* group. Any failed check rolls the migration back.
--
-- Rollback (manual, owner, one transaction; Prisma has no down migrations): drop trigger "EmployeeRole_system_assign_only";
-- drop functions awfishub_system_role_change, awfishub_role_admin_reconcile, awfishub_system_role_guard,
-- awfishub_role_admin_log_chain, awfishub_role_admin_log_hash; drop table "RoleAdministrationLog"; inside the catalogue
-- switch drop column "Role"."systemAssignOnly". Only on a database where no system-procedure change has been made, and only
-- through the reviewed process (the _prisma_migrations row is removed by the same process).

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF pg_catalog.to_regprocedure('public.awfishub_protected_role_guard()') IS NULL
     OR pg_catalog.to_regprocedure('public.rbac_employee_role_guard()') IS NULL THEN
    RAISE EXCEPTION 'a0: the RBAC EmployeeRole guards (rbac schema and G3) must be applied first';
  END IF;
  IF pg_catalog.to_regclass('public."RoleAdministrationLog"') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid = 'public."Role"'::regclass AND a.attname = 'systemAssignOnly' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'a0: already applied';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Role" WHERE "code" = 'ADMIN' AND NOT "isProtected") THEN
    RAISE EXCEPTION 'a0: the ADMIN role must exist and not be protected';
  END IF;
  IF pg_catalog.current_setting('server_version_num')::integer < 110000 THEN
    RAISE EXCEPTION 'a0: PostgreSQL 11 or later is required (built-in sha256)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app')
     AND pg_catalog.pg_has_role('awfishub_app', current_user, 'MEMBER') THEN
    RAISE EXCEPTION 'a0: awfishub_app must not be a member of the migration owner';
  END IF;
END $$;

-- ===== 2. Role flag (catalogue change, inside the reviewed switch) =====
ALTER TABLE public."Role" ADD COLUMN "systemAssignOnly" boolean NOT NULL DEFAULT false;
ALTER TABLE public."Role" ADD CONSTRAINT "Role_system_assign_not_protected_check" CHECK (NOT ("systemAssignOnly" AND "isProtected"));

SELECT set_config('awfishub.rbac_catalog_change', 'on', true);
UPDATE public."Role" SET "systemAssignOnly" = true, "updatedAt" = now() WHERE "code" = 'ADMIN';
SELECT set_config('awfishub.rbac_catalog_change', 'off', true);

-- ===== 3. The log table (owner only: no privilege for the runtime, operator, system or API roles) =====
CREATE TABLE public."RoleAdministrationLog" (
  "id"                bigint       NOT NULL,
  "prevHash"          char(64),
  "rowHash"           char(64)     NOT NULL,
  "action"            text         NOT NULL,
  "stateAtLog"        text         NOT NULL,
  "txid"              bigint       NOT NULL,
  "employeeId"        uuid         NOT NULL,
  "roleId"            uuid         NOT NULL,
  "roleCode"          text         NOT NULL,
  "assignmentId"      uuid         NOT NULL,
  "approvalRef"       text         NOT NULL,
  "founderApproverId" uuid,
  "operatorNote"      text         NOT NULL,
  "sessionUser"       text         NOT NULL,
  "clientAddr"        inet,
  "applicationName"   text,
  "backendPid"        integer      NOT NULL,
  "viaProcedure"      boolean      NOT NULL,
  "occurredAt"        timestamptz(3) NOT NULL,
  CONSTRAINT "RoleAdministrationLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RoleAdministrationLog_id_check" CHECK ("id" > 0),
  CONSTRAINT "RoleAdministrationLog_action_check" CHECK ("action" IN ('BASELINE', 'ASSIGN', 'REVOKE')),
  CONSTRAINT "RoleAdministrationLog_state_check" CHECK ("stateAtLog" IN ('ACTIVE', 'REVOKED')
    AND ("action" <> 'ASSIGN' OR "stateAtLog" = 'ACTIVE') AND ("action" <> 'REVOKE' OR "stateAtLog" = 'REVOKED')),
  CONSTRAINT "RoleAdministrationLog_approval_check" CHECK (
    ("action" = 'BASELINE' AND "approvalRef" = 'BASELINE-WAVE-A')
    OR ("action" <> 'BASELINE' AND "approvalRef" ~ '^FA-[0-9]{4}-[0-9]{4,}$' AND "founderApproverId" IS NOT NULL)),
  CONSTRAINT "RoleAdministrationLog_note_check" CHECK (length(btrim("operatorNote")) BETWEEN 3 AND 1000),
  CONSTRAINT "RoleAdministrationLog_hash_check" CHECK ("rowHash" ~ '^[0-9a-f]{64}$' AND ("prevHash" IS NULL OR "prevHash" ~ '^[0-9a-f]{64}$'))
);
-- One approval reference authorizes one assignment and one revocation at most.
CREATE UNIQUE INDEX "RoleAdministrationLog_approval_action_key" ON public."RoleAdministrationLog" ("approvalRef", "action") WHERE "action" <> 'BASELINE';
-- No forks: every row has a distinct predecessor, and exactly one genesis row.
CREATE UNIQUE INDEX "RoleAdministrationLog_prevHash_key" ON public."RoleAdministrationLog" ("prevHash");
CREATE UNIQUE INDEX "RoleAdministrationLog_genesis_key" ON public."RoleAdministrationLog" ((true)) WHERE "prevHash" IS NULL;
CREATE INDEX "RoleAdministrationLog_assignmentId_idx" ON public."RoleAdministrationLog" ("assignmentId");
CREATE INDEX "RoleAdministrationLog_txid_idx" ON public."RoleAdministrationLog" ("txid");

ALTER TABLE public."RoleAdministrationLog" ENABLE ROW LEVEL SECURITY; -- not forced; no policy: only the owner reaches rows

-- ===== 4. Hash and chain =====
-- Canonical payload: a JSON array of every field except rowHash (jsonb text output is deterministic).
CREATE FUNCTION public.awfishub_role_admin_log_hash(r public."RoleAdministrationLog") RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
    r."id", r."prevHash", r."action", r."stateAtLog", r."txid", r."employeeId", r."roleId", r."roleCode", r."assignmentId",
    r."approvalRef", r."founderApproverId", r."operatorNote", r."sessionUser", r."clientAddr"::text, r."applicationName",
    r."backendPid", r."viaProcedure",
    pg_catalog.to_char(r."occurredAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text, 'UTF8')), 'hex')
$$;

-- Every insert (procedure, baseline or a hand-written owner insert) is chained here. Chain writes are serialized by a
-- transaction-scoped advisory lock held until COMMIT/ROLLBACK, and read the head under READ COMMITTED (each statement sees
-- rows committed by the previous lock holder), so two transactions can never both extend the same head. The ids are
-- monotonic; a rolled-back transaction leaves no row and no gap. Session facts are taken from the server, not the caller.
CREATE FUNCTION public.awfishub_role_admin_log_chain() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  head record;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    PERFORM public.rbac_fail('RoleAdministrationLog is written only under READ COMMITTED (chain serialization)');
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(7239004101);
  SELECT l."id", l."rowHash" INTO head FROM public."RoleAdministrationLog" l ORDER BY l."id" DESC LIMIT 1;
  NEW."id" := coalesce(head."id", 0) + 1;
  NEW."prevHash" := head."rowHash";
  NEW."txid" := pg_catalog.txid_current();
  NEW."sessionUser" := session_user;
  NEW."clientAddr" := pg_catalog.inet_client_addr();
  NEW."applicationName" := nullif(pg_catalog.current_setting('application_name', true), '');
  NEW."backendPid" := pg_catalog.pg_backend_pid();
  NEW."occurredAt" := pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp());
  NEW."viaProcedure" := coalesce(pg_catalog.current_setting('awfishub.role_admin_procedure', true), '') = 'on';
  NEW."rowHash" := public.awfishub_role_admin_log_hash(NEW);
  RETURN NEW;
END $$;

CREATE TRIGGER "RoleAdministrationLog_chain" BEFORE INSERT ON public."RoleAdministrationLog"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_role_admin_log_chain();
CREATE TRIGGER "RoleAdministrationLog_no_update" BEFORE UPDATE ON public."RoleAdministrationLog"
  FOR EACH ROW EXECUTE FUNCTION public.rbac_append_only_update();
CREATE TRIGGER "RoleAdministrationLog_no_delete" BEFORE DELETE ON public."RoleAdministrationLog"
  FOR EACH ROW EXECUTE FUNCTION public.rbac_refuse_delete();
CREATE TRIGGER "RoleAdministrationLog_no_truncate" BEFORE TRUNCATE ON public."RoleAdministrationLog"
  FOR EACH STATEMENT EXECUTE FUNCTION public.rbac_refuse_delete();

-- ===== 5. EmployeeRole guard: system-assigned roles need an owner session AND a log row of this transaction =====
CREATE FUNCTION public.awfishub_system_role_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  flagged boolean;
  table_owner oid;
BEGIN
  SELECT r."systemAssignOnly" INTO flagged FROM public."Role" r WHERE r."id" = NEW."roleId";
  IF TG_OP = 'UPDATE' AND NOT coalesce(flagged, false) THEN
    SELECT r."systemAssignOnly" INTO flagged FROM public."Role" r WHERE r."id" = OLD."roleId";
  END IF;
  IF NOT coalesce(flagged, false) THEN
    RETURN NEW;
  END IF;
  -- session_user, never current_user: a SECURITY DEFINER context cannot satisfy this.
  SELECT c.relowner INTO table_owner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID;
  IF table_owner IS NULL OR NOT pg_catalog.pg_has_role(session_user, table_owner, 'MEMBER') THEN
    PERFORM public.rbac_fail('system-assigned roles (ADMIN, MEDIA) change only through the owner-run procedure awfishub_system_role_change');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."RoleAdministrationLog" l
                 WHERE l."txid" = pg_catalog.txid_current() AND l."assignmentId" = NEW."id"
                   AND l."employeeId" = NEW."employeeId" AND l."roleId" = NEW."roleId"
                   AND l."action" = CASE WHEN TG_OP = 'INSERT' THEN 'ASSIGN' ELSE 'REVOKE' END) THEN
    PERFORM public.rbac_fail('a system-assigned role change requires its RoleAdministrationLog entry in the same transaction (use awfishub_system_role_change)');
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "EmployeeRole_system_assign_only" BEFORE INSERT OR UPDATE ON public."EmployeeRole"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_system_role_guard();

-- ===== 6. The owner-run system procedure =====
-- SELECT public.awfishub_system_role_change('ASSIGN' | 'REVOKE', <employee uuid>, '<ROLE>', 'FA-YYYY-NNNN',
--                                           <founder approver uuid>, '<operator note>', '<reason>');
-- Returns the RoleAdministrationLog id. One change per call. Run as the database owner under READ COMMITTED.
CREATE FUNCTION public.awfishub_system_role_change(
  p_action text, p_employee uuid, p_role_code text, p_approval_ref text, p_founder_approver uuid, p_operator_note text, p_reason text
) RETURNS bigint
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  role_row record;
  assignment uuid;
  log_id bigint;
  table_owner oid;
BEGIN
  SELECT c.relowner INTO table_owner FROM pg_catalog.pg_class c WHERE c.oid = 'public."EmployeeRole"'::regclass;
  IF NOT pg_catalog.pg_has_role(session_user, table_owner, 'MEMBER') THEN
    RAISE EXCEPTION 'awfishub_system_role_change: only a database owner session may run this procedure' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('ASSIGN', 'REVOKE') THEN
    PERFORM public.rbac_fail('action must be ASSIGN or REVOKE');
  END IF;
  IF p_employee IS NULL OR p_founder_approver IS NULL THEN
    PERFORM public.rbac_fail('employee and Founder approver are required');
  END IF;
  IF p_approval_ref IS NULL OR p_approval_ref !~ '^FA-[0-9]{4}-[0-9]{4,}$' THEN
    PERFORM public.rbac_fail('a Founder approval reference of the form FA-YYYY-NNNN is required');
  END IF;
  IF length(btrim(coalesce(p_operator_note, ''))) NOT BETWEEN 3 AND 1000 THEN
    PERFORM public.rbac_fail('an operator note (3 to 1000 characters) is required');
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN
    PERFORM public.rbac_fail('a reason is required');
  END IF;
  SELECT r."id", r."code", r."systemAssignOnly", r."isActive" INTO role_row FROM public."Role" r WHERE r."code" = p_role_code;
  IF NOT FOUND OR NOT role_row."systemAssignOnly" THEN
    PERFORM public.rbac_fail('this procedure changes only system-assigned roles');
  END IF;
  IF p_founder_approver = p_employee THEN
    PERFORM public.rbac_fail('the Founder approver cannot be the target employee');
  END IF;
  PERFORM public.rbac_assert_eligible(p_founder_approver, 'Founder approver');
  IF NOT public.rbac_is_founder(p_founder_approver) THEN
    PERFORM public.rbac_fail('the named approver does not currently hold FOUNDER');
  END IF;
  -- Serialize changes to this employee (same lock the application takes for role changes).
  PERFORM 1 FROM public."Employee" e WHERE e."id" = p_employee FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.rbac_fail('employee does not exist');
  END IF;

  PERFORM pg_catalog.set_config('awfishub.role_admin_procedure', 'on', true);
  IF p_action = 'ASSIGN' THEN
    IF EXISTS (SELECT 1 FROM public."EmployeeRole" er WHERE er."employeeId" = p_employee AND er."roleId" = role_row."id" AND er."revokedAt" IS NULL) THEN
      PERFORM public.rbac_fail('the employee already holds this role');
    END IF;
    assignment := gen_random_uuid();
    INSERT INTO public."RoleAdministrationLog" ("id", "rowHash", "action", "stateAtLog", "txid", "employeeId", "roleId", "roleCode",
      "assignmentId", "approvalRef", "founderApproverId", "operatorNote", "sessionUser", "backendPid", "viaProcedure", "occurredAt")
    VALUES (0, repeat('0', 64), 'ASSIGN', 'ACTIVE', 0, p_employee, role_row."id", role_row."code", assignment, p_approval_ref,
      p_founder_approver, btrim(p_operator_note), '', 0, false, now())
    RETURNING "id" INTO log_id;
    -- assignedById is the approving Founder (the existing RBAC guard checks the Founder holds everything delegated).
    INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
    VALUES (assignment, p_employee, role_row."id", p_founder_approver, btrim(p_reason), now());
  ELSE
    SELECT er."id" INTO assignment FROM public."EmployeeRole" er
    WHERE er."employeeId" = p_employee AND er."roleId" = role_row."id" AND er."revokedAt" IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      PERFORM public.rbac_fail('the employee holds no active assignment of this role');
    END IF;
    INSERT INTO public."RoleAdministrationLog" ("id", "rowHash", "action", "stateAtLog", "txid", "employeeId", "roleId", "roleCode",
      "assignmentId", "approvalRef", "founderApproverId", "operatorNote", "sessionUser", "backendPid", "viaProcedure", "occurredAt")
    VALUES (0, repeat('0', 64), 'REVOKE', 'REVOKED', 0, p_employee, role_row."id", role_row."code", assignment, p_approval_ref,
      p_founder_approver, btrim(p_operator_note), '', 0, false, now())
    RETURNING "id" INTO log_id;
    UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = p_founder_approver, "revokeReason" = btrim(p_reason)
    WHERE "id" = assignment;
  END IF;
  PERFORM pg_catalog.set_config('awfishub.role_admin_procedure', 'off', true);

  -- Also visible in the existing RBAC audit trail. userId is NULL: the Founder approved; the owner session executed.
  INSERT INTO public."AuditLog" ("id", "userId", "action", "entity", "entityId", "details", "ipAddress")
  VALUES (gen_random_uuid(), NULL, CASE WHEN p_action = 'ASSIGN' THEN 'RBAC_SYSTEM_ASSIGN' ELSE 'RBAC_SYSTEM_REVOKE' END,
    'EmployeeRole', assignment::text,
    pg_catalog.jsonb_build_object('employeeId', p_employee, 'role', role_row."code", 'approvalRef', p_approval_ref,
      'founderApproverId', p_founder_approver, 'logId', log_id, 'sessionUser', session_user::text, 'reason', btrim(p_reason))::text,
    NULL);
  RETURN log_id;
END $$;

-- ===== 7. Baseline: record every existing assignment of a system-assigned role (unchanged) =====
INSERT INTO public."RoleAdministrationLog" ("id", "rowHash", "action", "stateAtLog", "txid", "employeeId", "roleId", "roleCode",
  "assignmentId", "approvalRef", "founderApproverId", "operatorNote", "sessionUser", "backendPid", "viaProcedure", "occurredAt")
SELECT 0, repeat('0', 64), 'BASELINE', CASE WHEN er."revokedAt" IS NULL THEN 'ACTIVE' ELSE 'REVOKED' END, 0, er."employeeId", r."id", r."code",
       er."id", 'BASELINE-WAVE-A', NULL, 'Wave A migration baseline (20261212100000): pre-existing assignment, unchanged', '', 0, false, now()
FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
WHERE r."systemAssignOnly"
ORDER BY er."createdAt", er."id";

-- ===== 8. Reconciliation (read-only; run monthly as the owner; any row is an incident) =====
-- Created by dynamic SQL so the expected md5 of each guard function body is embedded at migration time. The owner can still
-- replace this function too: compare its output with the externally held approval records and the values in RBAC.md.
DO $outer$
DECLARE
  h_guard text := (SELECT pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p WHERE p.oid = 'public.awfishub_system_role_guard()'::regprocedure);
  h_chain text := (SELECT pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p WHERE p.oid = 'public.awfishub_role_admin_log_chain()'::regprocedure);
  h_hash  text := (SELECT pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p WHERE p.oid = 'public.awfishub_role_admin_log_hash(public."RoleAdministrationLog")'::regprocedure);
  h_proc  text := (SELECT pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p WHERE p.oid = 'public.awfishub_system_role_change(text,uuid,text,text,uuid,text,text)'::regprocedure);
BEGIN
  EXECUTE pg_catalog.format($fn$
CREATE FUNCTION public.awfishub_role_admin_reconcile() RETURNS TABLE (issue text, detail text)
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $body$
  WITH flagged AS (
    SELECT r."id", r."code" FROM public."Role" r WHERE r."systemAssignOnly" OR r."code" IN ('ADMIN', 'MEDIA')
  ), rows_ AS (
    SELECT er."id", er."employeeId", er."roleId", er."revokedAt" FROM public."EmployeeRole" er WHERE er."roleId" IN (SELECT "id" FROM flagged)
  ), latest AS (
    SELECT DISTINCT ON (l."assignmentId") l."assignmentId", l."action", l."stateAtLog", l."employeeId", l."roleId"
    FROM public."RoleAdministrationLog" l ORDER BY l."assignmentId", l."id" DESC
  ), chain AS (
    SELECT l.*, pg_catalog.lag(l."rowHash") OVER (ORDER BY l."id") AS expected_prev,
           pg_catalog.lag(l."id") OVER (ORDER BY l."id") AS prev_id
    FROM public."RoleAdministrationLog" l
  )
  SELECT 'UNLOGGED_ASSIGNMENT', x."id"::text FROM rows_ x WHERE x."revokedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM latest l WHERE l."assignmentId" = x."id")
  UNION ALL
  SELECT 'UNLOGGED_REVOCATION', x."id"::text FROM rows_ x JOIN latest l ON l."assignmentId" = x."id" WHERE x."revokedAt" IS NOT NULL AND l."stateAtLog" <> 'REVOKED'
  UNION ALL
  SELECT 'UNLOGGED_REVOCATION', x."id"::text FROM rows_ x WHERE x."revokedAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM latest l WHERE l."assignmentId" = x."id")
  UNION ALL
  SELECT 'STATE_MISMATCH', x."id"::text FROM rows_ x JOIN latest l ON l."assignmentId" = x."id" WHERE x."revokedAt" IS NULL AND l."stateAtLog" = 'REVOKED'
  UNION ALL
  SELECT 'SUBJECT_MISMATCH', x."id"::text FROM rows_ x JOIN latest l ON l."assignmentId" = x."id" WHERE l."employeeId" <> x."employeeId" OR l."roleId" <> x."roleId"
  UNION ALL
  SELECT 'UNLOGGED_DELETION', l."assignmentId"::text FROM latest l WHERE NOT EXISTS (SELECT 1 FROM public."EmployeeRole" er WHERE er."id" = l."assignmentId")
  UNION ALL
  SELECT 'CHAIN_BROKEN', c."id"::text FROM chain c WHERE c."prevHash" IS DISTINCT FROM c.expected_prev
  UNION ALL
  SELECT 'CHAIN_ORDER', c."id"::text FROM chain c WHERE c.prev_id IS NOT NULL AND c."occurredAt" < (SELECT p."occurredAt" FROM public."RoleAdministrationLog" p WHERE p."id" = c.prev_id)
  UNION ALL
  SELECT 'ROW_ALTERED', c."id"::text FROM chain c WHERE c."rowHash" <> public.awfishub_role_admin_log_hash(ROW(c."id", c."prevHash", c."rowHash", c."action", c."stateAtLog", c."txid", c."employeeId", c."roleId", c."roleCode", c."assignmentId", c."approvalRef", c."founderApproverId", c."operatorNote", c."sessionUser", c."clientAddr", c."applicationName", c."backendPid", c."viaProcedure", c."occurredAt")::public."RoleAdministrationLog")
  UNION ALL
  SELECT 'NOT_VIA_PROCEDURE', l."id"::text FROM public."RoleAdministrationLog" l WHERE l."action" <> 'BASELINE' AND NOT l."viaProcedure"
  UNION ALL
  SELECT 'ROLE_NOT_FLAGGED', r."code" FROM public."Role" r WHERE r."code" IN ('ADMIN', 'MEDIA') AND NOT r."systemAssignOnly"
  UNION ALL
  SELECT 'TRIGGER_MISSING_OR_DISABLED', t.name FROM (VALUES ('EmployeeRole', 'EmployeeRole_system_assign_only'), ('EmployeeRole', 'EmployeeRole_guard'),
      ('EmployeeRole', 'EmployeeRole_no_delete'), ('EmployeeRole', 'EmployeeRole_no_truncate'),
      ('RoleAdministrationLog', 'RoleAdministrationLog_chain'), ('RoleAdministrationLog', 'RoleAdministrationLog_no_update'),
      ('RoleAdministrationLog', 'RoleAdministrationLog_no_delete'), ('RoleAdministrationLog', 'RoleAdministrationLog_no_truncate')) AS t(tbl, name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger g WHERE g.tgrelid = pg_catalog.format('public.%%I', t.tbl)::regclass AND g.tgname = t.name AND g.tgenabled = 'O')
  UNION ALL
  SELECT 'FUNCTION_CHANGED', f.sig FROM (VALUES
      ('public.awfishub_system_role_guard()', %L),
      ('public.awfishub_role_admin_log_chain()', %L),
      ('public.awfishub_role_admin_log_hash(public."RoleAdministrationLog")', %L),
      ('public.awfishub_system_role_change(text,uuid,text,text,uuid,text,text)', %L)) AS f(sig, md5)
    WHERE pg_catalog.to_regprocedure(f.sig) IS NULL
       OR (SELECT pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p WHERE p.oid = pg_catalog.to_regprocedure(f.sig)) <> f.md5
  UNION ALL
  SELECT 'SECURITY_DEFINER_FUNCTION', p.oid::regprocedure::text FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
      AND p.proowner = (SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = 'public."EmployeeRole"'::regclass)
$body$
$fn$, h_guard, h_chain, h_hash, h_proc);
END $outer$;

-- ===== 9. Privileges: nothing for anyone but the owner =====
REVOKE ALL ON TABLE public."RoleAdministrationLog" FROM PUBLIC;
REVOKE ALL ON FUNCTION public.awfishub_role_admin_log_hash(public."RoleAdministrationLog"), public.awfishub_role_admin_log_chain(),
  public.awfishub_system_role_guard(), public.awfishub_system_role_change(text, uuid, text, text, uuid, text, text),
  public.awfishub_role_admin_reconcile() FROM PUBLIC;
DO $$
DECLARE
  g text;
BEGIN
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."RoleAdministrationLog" FROM %I', g);
    EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_role_admin_log_hash(public."RoleAdministrationLog"), public.awfishub_role_admin_log_chain(), public.awfishub_system_role_guard(), public.awfishub_system_role_change(text, uuid, text, text, uuid, text, text), public.awfishub_role_admin_reconcile() FROM %I', g);
  END LOOP;
END $$;

-- ===== 10. Self-check =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  fns regprocedure[] := ARRAY[
    'public.awfishub_role_admin_log_hash(public."RoleAdministrationLog")'::regprocedure,
    'public.awfishub_role_admin_log_chain()'::regprocedure,
    'public.awfishub_system_role_guard()'::regprocedure,
    'public.awfishub_system_role_change(text,uuid,text,text,uuid,text,text)'::regprocedure,
    'public.awfishub_role_admin_reconcile()'::regprocedure];
  f regprocedure;
  g text;
  n integer;
BEGIN
  FOREACH f IN ARRAY fns LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = f AND p.proowner = owner_oid AND NOT p.prosecdef
                   AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp']) THEN
      RAISE EXCEPTION 'a0 self-check: % owner, invoker or search_path differs', f;
    END IF;
    IF (SELECT p.proacl IS NULL FROM pg_catalog.pg_proc p WHERE p.oid = f)
       OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(p.proacl) a WHERE p.oid = f AND a.grantee <> owner_oid) THEN
      RAISE EXCEPTION 'a0 self-check: only the owner may hold EXECUTE on %', f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a
             WHERE c.oid = 'public."RoleAdministrationLog"'::regclass AND a.grantee <> owner_oid)
     OR NOT (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.oid = 'public."RoleAdministrationLog"'::regclass)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid = 'public."RoleAdministrationLog"'::regclass) THEN
    RAISE EXCEPTION 'a0 self-check: RoleAdministrationLog must be owner-only with RLS enabled, not forced, and no policy';
  END IF;
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
    IF pg_catalog.has_table_privilege(g, 'public."RoleAdministrationLog"', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR pg_catalog.has_function_privilege(g, 'public.awfishub_system_role_change(text,uuid,text,text,uuid,text,text)', 'EXECUTE')
       OR pg_catalog.has_function_privilege(g, 'public.awfishub_role_admin_reconcile()', 'EXECUTE')
       OR pg_catalog.pg_has_role(g, owner_oid, 'MEMBER') THEN
      RAISE EXCEPTION 'a0 self-check: % can reach the log, the procedure or the owner role', g;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid = 'public."EmployeeRole"'::regclass
                 AND t.tgname = 'EmployeeRole_system_assign_only' AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'a0 self-check: EmployeeRole guard missing or disabled';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.proowner = owner_oid) THEN
    RAISE EXCEPTION 'a0 self-check: a SECURITY DEFINER function owned by the migration owner exists in schema public';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%') <> 19 THEN
    RAISE EXCEPTION 'a0 self-check: the rbac_* function set changed';
  END IF;
  IF (SELECT string_agg("code", ',' ORDER BY "code") FROM public."Role" WHERE "systemAssignOnly") IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'a0 self-check: exactly ADMIN must be system-assigned at this point';
  END IF;
  SELECT count(*) INTO n FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId" WHERE r."code" = 'ADMIN';
  IF (SELECT count(*) FROM public."RoleAdministrationLog" WHERE "action" = 'BASELINE') <> n THEN
    RAISE EXCEPTION 'a0 self-check: every existing ADMIN assignment must have exactly one BASELINE row';
  END IF;
  IF EXISTS (SELECT 1 FROM public.awfishub_role_admin_reconcile()) THEN
    RAISE EXCEPTION 'a0 self-check: reconciliation must be clean after the baseline: %',
      (SELECT string_agg(issue || ':' || detail, ', ') FROM public.awfishub_role_admin_reconcile());
  END IF;
END $$;

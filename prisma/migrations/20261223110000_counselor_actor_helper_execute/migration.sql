BEGIN;

-- The Counselor row triggers run as the invoking runtime role and call this checked helper.
-- Keep it invoker-security and grant execution only through the existing application group.
DO $$
BEGIN
  IF to_regprocedure('public.counselor_inquiry_assert_actor()') IS NULL THEN
    RAISE EXCEPTION 'Counselor actor helper migration precondition failed: helper is missing';
  END IF;
  IF to_regrole('awfishub_app') IS NULL OR to_regrole('awfishub_t_app') IS NULL THEN
    RAISE EXCEPTION 'Counselor actor helper migration precondition failed: approved runtime roles are missing';
  END IF;
  IF NOT pg_has_role('awfishub_t_app', 'awfishub_app', 'MEMBER') THEN
    RAISE EXCEPTION 'Counselor actor helper migration precondition failed: restricted runtime is not a member of awfishub_app';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid='public.counselor_inquiry_assert_actor()'::regprocedure) THEN
    RAISE EXCEPTION 'Counselor actor helper must remain SECURITY INVOKER';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.counselor_inquiry_assert_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.counselor_inquiry_assert_actor() TO awfishub_app;

DO $$
BEGIN
  IF NOT has_function_privilege('awfishub_app', 'public.counselor_inquiry_assert_actor()', 'EXECUTE')
     OR NOT has_function_privilege('awfishub_t_app', 'public.counselor_inquiry_assert_actor()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Counselor actor helper migration self-check failed: application runtime cannot execute the invoker helper';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
    WHERE p.oid='public.counselor_inquiry_assert_actor()'::regprocedure
      AND a.grantee=0 AND a.privilege_type='EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Counselor actor helper migration self-check failed: PUBLIC still has EXECUTE';
  END IF;
END $$;

COMMIT;

-- Read-only assertions for the Trainer academic migration on the disposable local database.
DO $$
DECLARE trainer_permissions text[]; t text; actual_count integer;
BEGIN
  SELECT array_agg(p."code" || ':' || rp."scope" ORDER BY p."code") INTO trainer_permissions
    FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
    JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='TRAINER';
  IF trainer_permissions IS DISTINCT FROM ARRAY[
    'academic.attendance.record:ASSIGNED_BATCHES', 'academic.attendance.view:ASSIGNED_BATCHES',
    'academic.batches.view:ASSIGNED_BATCHES', 'academic.sessions.schedule:ASSIGNED_BATCHES',
    'academic.sessions.view:ASSIGNED_BATCHES', 'academic.students.view:ASSIGNED_BATCHES'
  ]::text[] THEN RAISE EXCEPTION 'Trainer permission contract did not match'; END IF;
  IF (SELECT count(*) FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" WHERE r."code"='ADMIN') <> 6 THEN
    RAISE EXCEPTION 'Administrator permission count changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
      JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='EMPLOYEE' AND p."code" LIKE 'academic.%') THEN
    RAISE EXCEPTION 'Protected Employee permission fingerprint was broadened';
  END IF;
  FOREACH t IN ARRAY ARRAY['Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid=format('public.%I',t)::regclass) THEN
      RAISE EXCEPTION 'RLS is disabled on %', t;
    END IF;
    IF NOT pg_catalog.has_table_privilege('awfishub_app',format('public.%I',t),'SELECT')
       OR NOT pg_catalog.has_table_privilege('awfishub_app',format('public.%I',t),'INSERT')
       OR NOT pg_catalog.has_table_privilege('awfishub_app',format('public.%I',t),'UPDATE')
       OR pg_catalog.has_table_privilege('awfishub_app',format('public.%I',t),'DELETE') THEN
      RAISE EXCEPTION 'Runtime privileges are not narrow on %', t;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl
        WHERE c.oid=format('public.%I',t)::regclass AND acl.grantee=0 AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')) THEN
      RAISE EXCEPTION 'PUBLIC retains Data API table access on %', t;
    END IF;
  END LOOP;
  IF pg_catalog.to_regrole('anon') IS NOT NULL THEN
    FOREACH t IN ARRAY ARRAY['Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance'] LOOP
      IF pg_catalog.has_table_privilege(pg_catalog.to_regrole('anon'),format('public.%I',t),'SELECT') THEN RAISE EXCEPTION 'anon can read %', t; END IF;
    END LOOP;
  END IF;
  IF pg_catalog.to_regrole('authenticated') IS NOT NULL THEN
    FOREACH t IN ARRAY ARRAY['Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance'] LOOP
      IF pg_catalog.has_table_privilege(pg_catalog.to_regrole('authenticated'),format('public.%I',t),'SELECT') THEN RAISE EXCEPTION 'authenticated can read %', t; END IF;
    END LOOP;
  END IF;
  IF pg_catalog.to_regrole('service_role') IS NOT NULL THEN
    FOREACH t IN ARRAY ARRAY['Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance'] LOOP
      IF pg_catalog.has_table_privilege(pg_catalog.to_regrole('service_role'),format('public.%I',t),'SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'service_role has table access to %', t; END IF;
    END LOOP;
  END IF;
  SELECT count(*) INTO actual_count FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance') AND policyname='awfishub_app_all';
  IF actual_count <> 9 THEN RAISE EXCEPTION 'Expected nine runtime RLS policies, found %', actual_count; END IF;
  IF (SELECT count(*) FROM public._prisma_migrations WHERE migration_name IN ('20261221100000_academic_rbac_contract','20261221110000_academic_foundation','20261221120000_academic_sessions_attendance') AND finished_at IS NOT NULL) <> 3 THEN
    RAISE EXCEPTION 'Local migration history is missing academic entries';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public."TrainingSession"'::regclass AND tgname='academic_session_integrity_guard' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Training session integrity trigger is missing';
  END IF;
  IF pg_catalog.pg_get_functiondef('public.academic_session_integrity_guard()'::regprocedure) NOT LIKE '%FOR UPDATE%'
     OR pg_catalog.pg_get_functiondef('public.academic_session_integrity_guard()'::regprocedure) NOT LIKE '%Training sessions in one batch cannot overlap%'
     OR pg_catalog.pg_get_functiondef('public.academic_session_integrity_guard()'::regprocedure) NOT LIKE '%within the batch date range%' THEN
    RAISE EXCEPTION 'Session concurrency, date-range or overlap guard differs';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations WHERE migration_name IN ('20261221100000_academic_rbac_contract','20261221110000_academic_foundation','20261221120000_academic_sessions_attendance','20261221130000_academic_session_integrity') AND finished_at IS NOT NULL) <> 4 THEN
    RAISE EXCEPTION 'Local migration history is missing academic integrity entry';
  END IF;
END $$;
SELECT 'academic migration assertions passed' AS result;
SELECT (SELECT count(*) FROM public."EmployeeRole" er JOIN public."Role" r ON r."id"=er."roleId" JOIN public."Employee" e ON e."id"=er."employeeId" WHERE r."code"='TRAINER' AND r."isActive" AND er."activeSlot" IS TRUE AND er."revokedAt" IS NULL AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL) AS active_verified_trainer_test_identities,
       (SELECT count(*) FROM public."Student") AS local_student_rows,
       (SELECT count(*) FROM public."TrainingBatch") AS local_training_batches;

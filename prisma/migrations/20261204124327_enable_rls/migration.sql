-- Enable Row Level Security and remove Supabase Data API access.
--
-- The application reaches the database only through server-side Prisma, connecting as the
-- table owner (awfishub_dev locally, postgres on Supabase). Table owners are not subject to
-- RLS unless FORCE is used, so ENABLE (never FORCE) keeps Prisma working while any other
-- role (e.g. Supabase anon/authenticated via the Data API) sees no rows: no policies exist.
-- Authentication and authorization remain server-side in the Next.js API routes.

-- 1. Enable RLS on all 28 application tables.
ALTER TABLE "Department" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Employee" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TdsCredential" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TdsSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TdsAccess" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TdsFiling" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TdsStatusHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TdsAssignmentHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReportingHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Task" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaskAttachment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaskComment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DailyReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Meeting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingParticipant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingActionItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "College" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CollegeContact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CollegeVisit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FDPSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CollegeAgreement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesLead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesFollowup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesTarget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LeaveRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;

-- 2. Supabase Data API roles: remove privileges, checked per role. Each role that exists is
--    handled independently; a missing role (e.g. on local PostgreSQL) is simply skipped.
--    Scope is limited to the AWfisHub tables listed here (all owned by the migration role),
--    so no Supabase-managed or third-party object in public is touched. No sequences or
--    functions exist in this baseline (UUID keys, no serial columns, no functions).
DO $$
DECLARE
  app_tables text[] := ARRAY[
    'Department', 'Employee', 'TdsCredential', 'TdsSession', 'TdsAccess', 'TdsFiling',
    'TdsStatusHistory', 'TdsAssignmentHistory', 'ReportingHistory', 'Task', 'TaskAttachment',
    'TaskComment', 'DailyReport', 'Meeting', 'MeetingParticipant', 'MeetingActionItem',
    'College', 'CollegeContact', 'CollegeVisit', 'FDPSession', 'CollegeAgreement', 'SalesLead',
    'SalesFollowup', 'SalesTarget', 'Attendance', 'LeaveRequest', 'Notification', 'AuditLog'
  ];
  api_role text;
  app_table text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      -- Existing AWfisHub tables.
      FOREACH app_table IN ARRAY app_tables LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', app_table, api_role);
      END LOOP;

      -- Future objects created in public by the role running migrations (current_user only;
      -- default privileges of other roles, such as Supabase's own, are not changed).
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

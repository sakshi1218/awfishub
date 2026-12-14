-- HR-003C: durable, encrypted delivery state for HR-issued employee invitations.
-- This outbox is committed in the same transaction as AccountLinkToken and LINK_TOKEN_ISSUE.
-- The application may retry the exact same bearer token after a provider timeout.
BEGIN;

CREATE TABLE public."EmployeeInvitationDelivery" (
  "tokenId" uuid PRIMARY KEY REFERENCES public."AccountLinkToken"("id") ON DELETE RESTRICT,
  "recipientEmail" text NOT NULL,
  "encryptedToken" text,
  "status" text NOT NULL DEFAULT 'PENDING',
  "attemptCount" integer NOT NULL DEFAULT 0,
  "lastAttemptAt" timestamptz(3),
  "acceptedAt" timestamptz(3),
  "lastFailureCode" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "EmployeeInvitationDelivery_status_check" CHECK ("status" IN ('PENDING','SENDING','ACCEPTED','UNKNOWN','FAILED')),
  CONSTRAINT "EmployeeInvitationDelivery_attempt_count_check" CHECK ("attemptCount" >= 0),
  CONSTRAINT "EmployeeInvitationDelivery_recipient_check" CHECK ("recipientEmail" <> '' AND "recipientEmail" = lower(btrim("recipientEmail"))),
  CONSTRAINT "EmployeeInvitationDelivery_encrypted_token_check" CHECK ("encryptedToken" IS NULL OR length("encryptedToken") >= 40),
  CONSTRAINT "EmployeeInvitationDelivery_acceptance_check" CHECK (("status"='ACCEPTED') = ("acceptedAt" IS NOT NULL))
);

CREATE INDEX "EmployeeInvitationDelivery_status_updatedAt_idx"
  ON public."EmployeeInvitationDelivery" ("status", "updatedAt");

CREATE FUNCTION public.awfishub_hr_invitation_delivery_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE t record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "purpose", "issuedById", "boundEmail", "expiresAt"
      INTO t FROM public."AccountLinkToken" WHERE "id"=NEW."tokenId";
    IF NOT FOUND OR t."purpose" <> 'INVITE' OR t."issuedById" IS NULL
       OR t."boundEmail" IS DISTINCT FROM NEW."recipientEmail"
       OR t."expiresAt" <= clock_timestamp()
       OR NEW."encryptedToken" IS NULL
       OR NEW."status" <> 'PENDING' OR NEW."attemptCount" <> 0
       OR NEW."lastAttemptAt" IS NOT NULL OR NEW."acceptedAt" IS NOT NULL
       OR NEW."lastFailureCode" IS NOT NULL THEN
      RAISE EXCEPTION 'HR invitation delivery row is not bound to a valid invitation' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'HR invitation delivery history cannot be deleted' USING ERRCODE='check_violation';
  END IF;

  IF OLD."tokenId" IS DISTINCT FROM NEW."tokenId"
     OR OLD."recipientEmail" IS DISTINCT FROM NEW."recipientEmail"
     OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt" THEN
    RAISE EXCEPTION 'HR invitation delivery binding fields are immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD."encryptedToken" IS DISTINCT FROM NEW."encryptedToken" THEN
    SELECT "usedAt", "revokedAt", "expiresAt" INTO t
      FROM public."AccountLinkToken" WHERE "id"=NEW."tokenId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invitation token disappeared before payload cleanup' USING ERRCODE='check_violation';
    END IF;
    IF NEW."encryptedToken" IS NOT NULL
       OR (t."usedAt" IS NULL AND t."revokedAt" IS NULL AND t."expiresAt">clock_timestamp())
       OR OLD."status" IS DISTINCT FROM NEW."status"
       OR OLD."attemptCount" IS DISTINCT FROM NEW."attemptCount"
       OR OLD."lastAttemptAt" IS DISTINCT FROM NEW."lastAttemptAt"
       OR OLD."acceptedAt" IS DISTINCT FROM NEW."acceptedAt"
       OR OLD."lastFailureCode" IS DISTINCT FROM NEW."lastFailureCode" THEN
      RAISE EXCEPTION 'Encrypted invitation payload may be cleared only after use, revocation or expiry' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD."status" IN ('PENDING','FAILED','UNKNOWN') AND NEW."status"='SENDING')
    OR (OLD."status"='SENDING' AND NEW."status"='SENDING' AND OLD."updatedAt" < clock_timestamp()-interval '2 minutes')
    OR (OLD."status"='SENDING' AND NEW."status" IN ('ACCEPTED','FAILED','UNKNOWN'))
  ) THEN
    RAISE EXCEPTION 'Invalid HR invitation delivery transition' USING ERRCODE='check_violation';
  END IF;
  IF NEW."status"='SENDING' AND NEW."attemptCount" <> OLD."attemptCount"+1 THEN
    RAISE EXCEPTION 'Invitation delivery attempt counter must increment once' USING ERRCODE='check_violation';
  END IF;
  IF NEW."status" <> 'SENDING' AND NEW."attemptCount" <> OLD."attemptCount" THEN
    RAISE EXCEPTION 'Invitation delivery attempt counter is immutable outside claim' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "EmployeeInvitationDelivery_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON public."EmployeeInvitationDelivery"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_hr_invitation_delivery_guard();

-- Redeeming or revoking an invitation erases its encrypted bearer token in the same transaction.
CREATE FUNCTION public.awfishub_hr_invitation_payload_cleanup_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF (OLD."usedAt" IS NULL AND NEW."usedAt" IS NOT NULL)
     OR (OLD."revokedAt" IS NULL AND NEW."revokedAt" IS NOT NULL) THEN
    UPDATE public."EmployeeInvitationDelivery" SET "encryptedToken"=NULL, "updatedAt"=clock_timestamp()
      WHERE "tokenId"=NEW."id" AND "encryptedToken" IS NOT NULL;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER "AccountLinkToken_hr_invitation_payload_cleanup"
  AFTER UPDATE OF "usedAt", "revokedAt" ON public."AccountLinkToken"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_hr_invitation_payload_cleanup_guard();

-- HR-issued account-link tokens cannot commit without their encrypted delivery envelope.
CREATE FUNCTION public.awfishub_hr_invitation_delivery_required_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW."purpose"='INVITE'
     AND public.awfishub_admin_holds_org_code(NEW."issuedById", 'employees.invite')
     AND NOT public.rbac_holds_code(NEW."issuedById", 'accounts.link.manage')
     AND NOT EXISTS (SELECT 1 FROM public."EmployeeInvitationDelivery" d WHERE d."tokenId"=NEW."id") THEN
    RAISE EXCEPTION 'HR invitation requires a transactional delivery record' USING ERRCODE='check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER "AccountLinkToken_hr_delivery_required"
  AFTER INSERT ON public."AccountLinkToken"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_hr_invitation_delivery_required_guard();

ALTER TABLE public."EmployeeInvitationDelivery" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EmployeeInvitationDelivery" FORCE ROW LEVEL SECURITY;
CREATE POLICY "EmployeeInvitationDelivery_runtime_policy"
  ON public."EmployeeInvitationDelivery"
  FOR ALL TO awfishub_app
  USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public."EmployeeInvitationDelivery" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public."EmployeeInvitationDelivery" TO awfishub_app;
REVOKE ALL ON FUNCTION public.awfishub_hr_invitation_delivery_guard(), public.awfishub_hr_invitation_delivery_required_guard(),
  public.awfishub_hr_invitation_payload_cleanup_guard() FROM PUBLIC;

DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."EmployeeInvitationDelivery" FROM %I', role_name);
      EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_hr_invitation_delivery_guard(), public.awfishub_hr_invitation_delivery_required_guard(), public.awfishub_hr_invitation_payload_cleanup_guard() FROM %I', role_name);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
    AND pg_catalog.has_table_privilege(r.oid, 'public."EmployeeInvitationDelivery"'::regclass, 'SELECT,INSERT,UPDATE,DELETE')) THEN
    RAISE EXCEPTION 'HR invitation delivery self-check: optional Supabase roles must have no outbox privileges';
  END IF;
  IF NOT pg_catalog.has_table_privilege('awfishub_app', 'public."EmployeeInvitationDelivery"', 'SELECT,INSERT,UPDATE')
     OR pg_catalog.has_table_privilege('awfishub_app', 'public."EmployeeInvitationDelivery"', 'DELETE') THEN
    RAISE EXCEPTION 'HR invitation delivery self-check: restricted runtime privileges are incorrect';
  END IF;
END $$;

COMMIT;

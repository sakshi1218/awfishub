-- CreateTable
CREATE TABLE "AccountLinkToken" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "purpose" TEXT NOT NULL,
    "expectedAuthUserId" UUID,
    "issuedById" UUID,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "usedByAuthUserId" UUID,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountLinkToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountLinkToken_tokenHash_key" ON "AccountLinkToken"("tokenHash");

-- CreateIndex
CREATE INDEX "AccountLinkToken_employeeId_usedAt_idx" ON "AccountLinkToken"("employeeId", "usedAt");

-- CreateIndex
CREATE INDEX "AccountLinkToken_issuedById_idx" ON "AccountLinkToken"("issuedById");

-- CreateIndex
CREATE INDEX "AccountLinkToken_expiresAt_idx" ON "AccountLinkToken"("expiresAt");

-- AddForeignKey
ALTER TABLE "AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row Level Security for the new table (same pattern as 20261204124327_enable_rls).
-- ENABLE only (never FORCE): the table owner (migration role, used by server-side Prisma)
-- bypasses RLS. No policies, so any other role sees no rows.
ALTER TABLE "AccountLinkToken" ENABLE ROW LEVEL SECURITY;

-- Supabase Data API roles: remove privileges on this table only, per role, when the role exists
-- (absent on local PostgreSQL). No other table, privilege or RLS setting is changed.
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', 'AccountLinkToken', api_role);
    END IF;
  END LOOP;
END $$;

-- CHECK constraints (database-level backstop for rules also enforced in src/lib/account-linking.ts).
ALTER TABLE "AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_purpose_check"
  CHECK ("purpose" IN ('INVITE', 'BOOTSTRAP'));
ALTER TABLE "AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_bootstrap_check"
  CHECK ("purpose" <> 'BOOTSTRAP' OR ("expectedAuthUserId" IS NOT NULL AND "issuedById" IS NULL));
ALTER TABLE "AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_used_pair_check"
  CHECK (("usedAt" IS NULL) = ("usedByAuthUserId" IS NULL));

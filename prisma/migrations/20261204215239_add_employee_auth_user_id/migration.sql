-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "authUserId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Employee_authUserId_key" ON "Employee"("authUserId");


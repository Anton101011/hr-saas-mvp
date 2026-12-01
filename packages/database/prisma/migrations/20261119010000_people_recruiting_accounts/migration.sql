-- DropForeignKey
ALTER TABLE "Employee" DROP CONSTRAINT "Employee_userId_fkey";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "profileVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "Employee_tenantId_userId_key" ON "Employee"("tenantId", "userId");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "User" ADD CONSTRAINT "user_session_version_positive" CHECK ("sessionVersion" > 0);
ALTER TABLE "Employee" ADD CONSTRAINT "employee_profile_version_positive" CHECK ("profileVersion" > 0);
ALTER TABLE "Candidate" ADD CONSTRAINT "candidate_version_positive" CHECK (version > 0);
ALTER TABLE "Offer" ADD CONSTRAINT "offer_version_positive" CHECK (version > 0);

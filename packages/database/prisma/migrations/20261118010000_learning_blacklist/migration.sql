-- AlterEnum
ALTER TYPE "LearningStatus" ADD VALUE 'CANCELLED';

-- DropForeignKey
ALTER TABLE "LearningAssignment" DROP CONSTRAINT "LearningAssignment_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "LearningAssignment" DROP CONSTRAINT "LearningAssignment_assignedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "BlacklistEntry" DROP CONSTRAINT "BlacklistEntry_createdById_fkey";

-- AlterTable
ALTER TABLE "LearningAssignment" ADD COLUMN     "assignedAt" TIMESTAMP(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "BlacklistEntry" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AddForeignKey
ALTER TABLE "LearningAssignment" ADD CONSTRAINT "LearningAssignment_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignment" ADD CONSTRAINT "LearningAssignment_tenantId_assignedByUserId_fkey" FOREIGN KEY ("tenantId", "assignedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlacklistEntry" ADD CONSTRAINT "BlacklistEntry_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LearningAssignment" ADD CONSTRAINT "learning_version_positive" CHECK (version > 0);
ALTER TABLE "LearningAssignment" ADD CONSTRAINT "learning_duration_positive" CHECK ("estimatedMinutes" IS NULL OR "estimatedMinutes" > 0);
-- Preserve unknown historical timestamps while requiring complete facts for new assignments.
ALTER TABLE "LearningAssignment" ADD CONSTRAINT "learning_completion_fact" CHECK (
  "assignedAt" IS NULL OR ((status = 'COMPLETED') = ("completedAt" IS NOT NULL))
);
ALTER TABLE "BlacklistEntry" ADD CONSTRAINT "blacklist_version_positive" CHECK (version > 0);

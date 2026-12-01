-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accessVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "WorkflowTemplateStep" ADD COLUMN     "name" TEXT NOT NULL DEFAULT '审批';

ALTER TABLE "User" ADD CONSTRAINT "user_access_version_positive" CHECK ("accessVersion" >= 1);
ALTER TABLE "Role" ADD CONSTRAINT "role_version_positive" CHECK ("version" >= 1);

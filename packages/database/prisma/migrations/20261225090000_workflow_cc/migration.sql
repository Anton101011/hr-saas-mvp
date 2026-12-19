-- AlterTable
ALTER TABLE "WorkflowTemplate" ADD COLUMN "ccUserIds" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateTable
CREATE TABLE "WorkflowCc" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "instanceId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "WorkflowCc_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowCc_instanceId_userId_key" ON "WorkflowCc"("instanceId", "userId");

-- CreateIndex
CREATE INDEX "WorkflowCc_tenantId_userId_createdAt_idx" ON "WorkflowCc"("tenantId", "userId", "createdAt");

-- AddForeignKey
ALTER TABLE "WorkflowCc" ADD CONSTRAINT "WorkflowCc_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowCc" ADD CONSTRAINT "WorkflowCc_tenantId_instanceId_fkey" FOREIGN KEY ("tenantId", "instanceId") REFERENCES "WorkflowInstance"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowCc" ADD CONSTRAINT "WorkflowCc_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

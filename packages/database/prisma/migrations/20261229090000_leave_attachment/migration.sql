-- Leave types can require a supporting document (atestado médico); requests keep it alongside.
ALTER TABLE "LeaveType" ADD COLUMN "requiresAttachment" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "LeaveAttachment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "leaveRequestId" UUID NOT NULL,
    "content" BYTEA NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeaveAttachment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LeaveAttachment_tenantId_leaveRequestId_key" ON "LeaveAttachment"("tenantId", "leaveRequestId");

ALTER TABLE "LeaveAttachment" ADD CONSTRAINT "LeaveAttachment_tenantId_leaveRequestId_fkey" FOREIGN KEY ("tenantId", "leaveRequestId") REFERENCES "LeaveRequest"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
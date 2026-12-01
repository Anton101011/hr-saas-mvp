-- DropForeignKey
ALTER TABLE "ServiceRequest" DROP CONSTRAINT "ServiceRequest_requesterUserId_fkey";

-- DropForeignKey
ALTER TABLE "ServiceRequest" DROP CONSTRAINT "ServiceRequest_assigneeUserId_fkey";

-- DropForeignKey
ALTER TABLE "ServiceRequestMessage" DROP CONSTRAINT "ServiceRequestMessage_requestId_fkey";

-- DropForeignKey
ALTER TABLE "ServiceRequestMessage" DROP CONSTRAINT "ServiceRequestMessage_senderId_fkey";

-- DropForeignKey
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_actorUserId_fkey";

-- AlterTable
ALTER TABLE "ServiceRequest" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "ServiceRequest_tenantId_id_key" ON "ServiceRequest"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_tenantId_requesterUserId_fkey" FOREIGN KEY ("tenantId", "requesterUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_tenantId_assigneeUserId_fkey" FOREIGN KEY ("tenantId", "assigneeUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequestMessage" ADD CONSTRAINT "ServiceRequestMessage_tenantId_requestId_fkey" FOREIGN KEY ("tenantId", "requestId") REFERENCES "ServiceRequest"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequestMessage" ADD CONSTRAINT "ServiceRequestMessage_tenantId_senderId_fkey" FOREIGN KEY ("tenantId", "senderId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_actorUserId_fkey" FOREIGN KEY ("tenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ServiceRequest" ADD CONSTRAINT "service_request_version_positive" CHECK (version > 0);
CREATE FUNCTION service_message_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Service messages are immutable; append a reply instead' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER service_message_immutable_trigger BEFORE UPDATE ON "ServiceRequestMessage"
FOR EACH ROW EXECUTE FUNCTION service_message_immutable();

-- AlterTable
ALTER TABLE "EmployeeTimeProfile" ADD COLUMN     "kioskPinFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "kioskPinHash" TEXT,
ADD COLUMN     "kioskPinLockedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "TimeKiosk" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timeClockId" UUID NOT NULL,
    "siteId" UUID,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "failureWindowStart" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "TimeKiosk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TimeKiosk_tokenHash_key" ON "TimeKiosk"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "TimeKiosk_tenantId_id_key" ON "TimeKiosk"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TimeKiosk_tenantId_code_key" ON "TimeKiosk"("tenantId", "code");

-- AddForeignKey
ALTER TABLE "TimeKiosk" ADD CONSTRAINT "TimeKiosk_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeKiosk" ADD CONSTRAINT "TimeKiosk_tenantId_timeClockId_fkey" FOREIGN KEY ("tenantId", "timeClockId") REFERENCES "TimeClock"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeKiosk" ADD CONSTRAINT "TimeKiosk_tenantId_siteId_fkey" FOREIGN KEY ("tenantId", "siteId") REFERENCES "AttendanceSite"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Counters never go negative; the registering user belongs to the kiosk's tenant.
ALTER TABLE "TimeKiosk" ADD CONSTRAINT "TimeKiosk_failureCount_nonnegative" CHECK ("failureCount" >= 0);
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_kioskPinFailures_nonnegative" CHECK ("kioskPinFailures" >= 0);
ALTER TABLE "TimeKiosk" ADD CONSTRAINT "TimeKiosk_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

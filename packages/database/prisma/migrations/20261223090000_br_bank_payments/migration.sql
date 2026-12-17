-- CreateEnum
CREATE TYPE "PayeePaymentMethod" AS ENUM ('ACCOUNT', 'PIX');

-- CreateEnum
CREATE TYPE "PayeeAccountType" AS ENUM ('CHECKING', 'SAVINGS', 'PAYMENT');

-- CreateEnum
CREATE TYPE "PixKeyType" AS ENUM ('PHONE', 'EMAIL', 'CPF_CNPJ', 'RANDOM');

-- CreateEnum
CREATE TYPE "BankFileStatus" AS ENUM ('GENERATED', 'PROCESSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BankPaymentStatus" AS ENUM ('GENERATED', 'SCHEDULED', 'PAID', 'REJECTED', 'RETURNED', 'CANCELLED');

-- CreateTable
CREATE TABLE "EmployeeBankAccount" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "method" "PayeePaymentMethod" NOT NULL DEFAULT 'ACCOUNT',
    "bankCode" CHAR(3),
    "ispb" CHAR(8),
    "branch" VARCHAR(5),
    "account" VARCHAR(20),
    "accountDigit" VARCHAR(2),
    "accountType" "PayeeAccountType",
    "pixKeyType" "PixKeyType",
    "pixKey" VARCHAR(77),
    "version" INTEGER NOT NULL DEFAULT 1,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedByUserId" UUID NOT NULL,

    CONSTRAINT "EmployeeBankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollBankConfig" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "bankCode" CHAR(3) NOT NULL DEFAULT '341',
    "companyDocument" VARCHAR(14) NOT NULL,
    "companyName" VARCHAR(100) NOT NULL,
    "branch" VARCHAR(4) NOT NULL,
    "account" VARCHAR(5) NOT NULL,
    "accountDigit" CHAR(1) NOT NULL,
    "street" VARCHAR(100),
    "addressNumber" VARCHAR(5),
    "complement" VARCHAR(50),
    "city" VARCHAR(50),
    "zip" CHAR(8),
    "state" CHAR(2),
    "itauPaymentType" CHAR(2) NOT NULL DEFAULT '30',
    "tedPaymentType" CHAR(2) NOT NULL DEFAULT '30',
    "pixPaymentType" CHAR(2) NOT NULL DEFAULT '98',
    "otherBanksVia" VARCHAR(3) NOT NULL DEFAULT 'TED',
    "statementHistory" BOOLEAN NOT NULL DEFAULT false,
    "lastSequence" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollBankConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollBankFile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "bankCode" CHAR(3) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "channel" VARCHAR(7) NOT NULL,
    "paymentDate" DATE NOT NULL,
    "status" "BankFileStatus" NOT NULL DEFAULT 'GENERATED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "fileName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "payments" INTEGER NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "warnings" TEXT[],
    "returnImportedAt" TIMESTAMP(3),
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollBankFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollBankPayment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "payslipId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "ref" VARCHAR(20) NOT NULL,
    "form" CHAR(2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payee" JSONB NOT NULL,
    "status" "BankPaymentStatus" NOT NULL DEFAULT 'GENERATED',
    "live" BOOLEAN NOT NULL DEFAULT true,
    "occurrences" TEXT[],
    "bankRef" TEXT,
    "effectiveDate" DATE,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollBankPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeBankAccount_tenantId_id_key" ON "EmployeeBankAccount"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeBankAccount_tenantId_employeeId_key" ON "EmployeeBankAccount"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBankConfig_tenantId_id_key" ON "PayrollBankConfig"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBankConfig_tenantId_bankCode_key" ON "PayrollBankConfig"("tenantId", "bankCode");

-- CreateIndex
CREATE INDEX "PayrollBankFile_tenantId_createdAt_idx" ON "PayrollBankFile"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBankFile_tenantId_id_key" ON "PayrollBankFile"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBankFile_tenantId_bankCode_sequence_key" ON "PayrollBankFile"("tenantId", "bankCode", "sequence");

-- CreateIndex
CREATE INDEX "PayrollBankPayment_tenantId_fileId_idx" ON "PayrollBankPayment"("tenantId", "fileId");

-- CreateIndex
CREATE INDEX "PayrollBankPayment_tenantId_payslipId_idx" ON "PayrollBankPayment"("tenantId", "payslipId");

-- CreateIndex
CREATE INDEX "PayrollBankPayment_tenantId_batchId_idx" ON "PayrollBankPayment"("tenantId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBankPayment_tenantId_id_key" ON "PayrollBankPayment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBankPayment_tenantId_ref_key" ON "PayrollBankPayment"("tenantId", "ref");

-- AddForeignKey
ALTER TABLE "EmployeeBankAccount" ADD CONSTRAINT "EmployeeBankAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeBankAccount" ADD CONSTRAINT "EmployeeBankAccount_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankConfig" ADD CONSTRAINT "PayrollBankConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankFile" ADD CONSTRAINT "PayrollBankFile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_tenantId_fileId_fkey" FOREIGN KEY ("tenantId", "fileId") REFERENCES "PayrollBankFile"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_tenantId_payslipId_fkey" FOREIGN KEY ("tenantId", "payslipId") REFERENCES "Payslip"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_tenantId_batchId_fkey" FOREIGN KEY ("tenantId", "batchId") REFERENCES "PayrollBatch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity rules the application relies on.
ALTER TABLE "EmployeeBankAccount" ADD CONSTRAINT "EmployeeBankAccount_account_check" CHECK (
  "method" <> 'ACCOUNT' OR ("bankCode" ~ '^\d{3}$' AND "branch" ~ '^\d{1,5}$' AND "account" ~ '^\d{1,20}$' AND "accountType" IS NOT NULL
    AND ("accountDigit" ~ '^[0-9A-Z]{1,2}$' OR ("accountDigit" IS NULL AND "accountType" = 'PAYMENT'))));
ALTER TABLE "EmployeeBankAccount" ADD CONSTRAINT "EmployeeBankAccount_pix_check" CHECK ("method" <> 'PIX' OR ("pixKeyType" IS NOT NULL AND "pixKey" IS NOT NULL AND length("pixKey") > 0));
ALTER TABLE "EmployeeBankAccount" ADD CONSTRAINT "EmployeeBankAccount_ispb_check" CHECK ("ispb" IS NULL OR "ispb" ~ '^\d{8}$');
ALTER TABLE "PayrollBankConfig" ADD CONSTRAINT "PayrollBankConfig_account_check" CHECK ("companyDocument" ~ '^(\d{11}|\d{14})$' AND "branch" ~ '^\d{4}$' AND "account" ~ '^\d{1,5}$' AND "accountDigit" ~ '^\d$' AND "lastSequence" >= 0);
ALTER TABLE "PayrollBankConfig" ADD CONSTRAINT "PayrollBankConfig_options_check" CHECK ("itauPaymentType" ~ '^\d{2}$' AND "tedPaymentType" ~ '^\d{2}$' AND "pixPaymentType" ~ '^\d{2}$' AND "otherBanksVia" IN ('TED', 'PIX'));
ALTER TABLE "PayrollBankFile" ADD CONSTRAINT "PayrollBankFile_values_check" CHECK ("sequence" > 0 AND "channel" IN ('ACCOUNT', 'PIX') AND "payments" > 0 AND "total" > 0);
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_values_check" CHECK ("amount" > 0 AND "form" IN ('01', '05', '41', '45'));
-- A payment blocks its payslip while it can still be (or has been) paid; rejected, returned and cancelled ones release it.
ALTER TABLE "PayrollBankPayment" ADD CONSTRAINT "PayrollBankPayment_live_check" CHECK ("live" = ("status" IN ('GENERATED', 'SCHEDULED', 'PAID')));
CREATE UNIQUE INDEX "PayrollBankPayment_one_live_per_payslip" ON "PayrollBankPayment"("tenantId", "payslipId") WHERE "live";

ALTER TABLE "EmployeeBankAccount" ADD CONSTRAINT "EmployeeBankAccount_changedBy_fkey" FOREIGN KEY ("tenantId", "changedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollBankFile" ADD CONSTRAINT "PayrollBankFile_createdBy_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
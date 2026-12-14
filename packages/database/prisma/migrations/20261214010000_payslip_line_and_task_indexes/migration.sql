CREATE INDEX "PayslipLine_tenantId_payslipId_idx" ON "PayslipLine"("tenantId", "payslipId");
CREATE INDEX "WorkflowTask_instanceId_idx" ON "WorkflowTask"("instanceId");

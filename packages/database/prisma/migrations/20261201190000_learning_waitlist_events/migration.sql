CREATE TABLE "LearningEnrollmentEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "enrollmentId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "actorUserId" UUID,
  "eventType" VARCHAR(30) NOT NULL,
  "waitlistEventId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningEnrollmentEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LearningEnrollmentEvent_tenantId_id_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LearningEnrollmentEvent_eventType_check" CHECK ("eventType" IN ('WAITLISTED', 'PROMOTED', 'WITHDRAWN')),
  CONSTRAINT "LearningEnrollmentEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningEnrollmentEvent_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "LearningSession"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningEnrollmentEvent_tenantId_enrollmentId_fkey" FOREIGN KEY ("tenantId", "enrollmentId") REFERENCES "LearningEnrollment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningEnrollmentEvent_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningEnrollmentEvent_tenantId_actorUserId_fkey" FOREIGN KEY ("tenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningEnrollmentEvent_tenantId_waitlistEventId_fkey" FOREIGN KEY ("tenantId", "waitlistEventId") REFERENCES "LearningEnrollmentEvent"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "LearningEnrollmentEvent_tenantId_sessionId_eventType_createdAt_idx" ON "LearningEnrollmentEvent"("tenantId", "sessionId", "eventType", "createdAt");
CREATE INDEX "LearningEnrollmentEvent_tenantId_enrollmentId_eventType_createdAt_idx" ON "LearningEnrollmentEvent"("tenantId", "enrollmentId", "eventType", "createdAt");
CREATE INDEX "LearningEnrollmentEvent_waitlistEventId_eventType_idx" ON "LearningEnrollmentEvent"("waitlistEventId", "eventType");

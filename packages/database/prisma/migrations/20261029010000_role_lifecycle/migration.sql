-- Existing roles remain enabled. Lifecycle operations retain assignments and history.
ALTER TABLE "Role" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;

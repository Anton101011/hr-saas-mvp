-- Carbon copy by relation: roles covering the organization, and the requester's direct supervisor.
ALTER TABLE "WorkflowTemplate" ADD COLUMN "ccRoleIds" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN "ccSupervisor" BOOLEAN NOT NULL DEFAULT false;

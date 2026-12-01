-- CreateTable
CREATE TABLE "RoleFieldPolicy" (
    "tenantId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "resource" TEXT NOT NULL DEFAULT 'employee',
    "field" TEXT NOT NULL,
    "readMode" TEXT NOT NULL DEFAULT 'HIDDEN',
    "editable" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RoleFieldPolicy_pkey" PRIMARY KEY ("tenantId","roleId","resource","field")
);

-- AddForeignKey
ALTER TABLE "RoleFieldPolicy" ADD CONSTRAINT "RoleFieldPolicy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleFieldPolicy" ADD CONSTRAINT "RoleFieldPolicy_tenantId_roleId_fkey" FOREIGN KEY ("tenantId", "roleId") REFERENCES "Role"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "RoleFieldPolicy" ADD CONSTRAINT "employee_field_policy_catalog"
  CHECK (resource = 'employee' AND field IN ('email', 'phone'));
ALTER TABLE "RoleFieldPolicy" ADD CONSTRAINT "employee_field_policy_mode"
  CHECK ("readMode" IN ('HIDDEN', 'MASKED', 'FULL'));

-- Preserve the existing role semantics as explicit local policy rows. No human
-- actor is invented for this migration; _prisma_migrations retains its identity.
INSERT INTO "RoleFieldPolicy" ("tenantId", "roleId", resource, field, "readMode", editable)
SELECT r."tenantId", r.id, 'employee', f.field,
  CASE WHEN EXISTS (SELECT 1 FROM "RolePermission" p WHERE p."tenantId"=r."tenantId" AND p."roleId"=r.id AND p."permissionCode"='employees.read_private') THEN 'FULL' ELSE 'HIDDEN' END,
  EXISTS (SELECT 1 FROM "RolePermission" p WHERE p."tenantId"=r."tenantId" AND p."roleId"=r.id AND p."permissionCode" IN ('employees.create','employees.update'))
FROM "Role" r CROSS JOIN (VALUES ('email'), ('phone')) AS f(field);

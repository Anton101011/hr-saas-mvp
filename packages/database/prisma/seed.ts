import { randomBytes, scryptSync } from 'node:crypto';
import { config } from 'dotenv';
import { DataScope, PrismaClient } from '@prisma/client';
import { resolve } from 'node:path';

config({ path: resolve(__dirname, '../../../.env') });

const prisma = new PrismaClient();
const modules: Record<string, string[]> = {
  dashboard: ['view'],
  organization: ['read', 'create', 'update', 'changes.approve'],
  directory: ['read'],
  employees: ['read', 'read_private', 'create', 'update', 'transfer', 'separate'],
  hc: ['read', 'create', 'submit', 'approve'],
  recruiting: ['read', 'create', 'update', 'offer'],
  attendance: ['read', 'punch', 'correct', 'approve_correction', 'manage', 'adjust', 'close_period', 'export', 'approve_overtime'],
  leave: ['read', 'create', 'read_self', 'approve'],
  learning: ['read', 'assign', 'update_self', 'courseware_manage', 'course_manage', 'course_review', 'assessment_manage', 'survey_manage', 'trainer_notes.read', 'trainer_notes.write', 'analytics.read'],
  training: ['read', 'manage', 'enroll_self', 'attendance_manage', 'feedback_self'],
  performance: ['manage', 'read', 'read_self', 'review', 'self_assess', 'respond_self'],
  talent: ['read_self', 'manage', 'nominate', 'review'],
  warning: ['read_self', 'read', 'manage'],
  report: ['submit', 'handle', 'identity'],
  payroll: ['read_self', 'import', 'publish', 'salary_change'],
  certificates: ['read_self', 'request_self', 'manage'],
  notifications: ['read_self'],
  services: ['read_self', 'create_self', 'manage'],
  blacklist: ['read', 'manage'],
  audit: ['read'],
  rbac: ['roles.read', 'roles.create', 'roles.update', 'roles.delete', 'users.read', 'permissions.read', 'users.assign_roles', 'position_templates.manage'],
  workflows: ['instances.read', 'templates.read', 'templates.manage', 'tasks.read_self', 'tasks.decide'],
};

async function main() {
  for (const [module, actions] of Object.entries(modules)) {
    for (const action of actions) {
      const code = `${module}.${action}`;
      await prisma.permission.upsert({
        where: { code },
        create: { code, module, description: `${module}: ${action}` },
        update: { module, description: `${module}: ${action}` },
      });
    }
  }

  const slug = process.env.BOOTSTRAP_TENANT_SLUG?.trim().toLowerCase();
  const tenantName = process.env.BOOTSTRAP_TENANT_NAME?.trim();
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!slug || !tenantName || !email || !name || !password || password.length < 9 || password.startsWith('replace-with')) {
    throw new Error('Set bootstrap tenant/admin values in .env; replace the sample password with a unique value of at least 9 characters');
  }

  const tenant = await prisma.tenant.upsert({ where: { slug }, create: { slug, name: tenantName }, update: { name: tenantName } });
  const salt = randomBytes(16).toString('hex');
  const passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const admin = await prisma.user.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email } },
    create: { tenantId: tenant.id, email, displayName: name, passwordHash },
    update: { displayName: name },
  });
  const role = await prisma.role.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'workspace_admin' } },
    create: { tenantId: tenant.id, code: 'workspace_admin', name: 'Workspace Admin', isSystem: true, dataScope: DataScope.TENANT },
    update: { name: 'Workspace Admin', isSystem: true, dataScope: DataScope.TENANT },
  });
  const permissions = await prisma.permission.findMany({ select: { code: true } });
  await prisma.rolePermission.createMany({
    data: permissions.map(({ code }) => ({ tenantId: tenant.id, roleId: role.id, permissionCode: code })),
    skipDuplicates: true,
  });
  await prisma.userRole.upsert({
    where: { tenantId_userId_roleId: { tenantId: tenant.id, userId: admin.id, roleId: role.id } },
    create: { tenantId: tenant.id, userId: admin.id, roleId: role.id },
    update: {},
  });
}

main().finally(() => prisma.$disconnect());

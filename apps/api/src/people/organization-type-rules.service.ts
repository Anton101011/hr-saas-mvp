import { ForbiddenException, Injectable } from '@nestjs/common';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { organizationTypeIssues, organizationTypeRules } from '../platform/organization-type-policy';
import { parseSnapshotTime } from '../platform/position-ledger.service';

@Injectable()
export class OrganizationTypeRulesService {
  constructor(private readonly prisma: PrismaService) {}
  list(actor: ActorContext) {
    if (!actor.roles.some(role => role.permissionCodes.includes('organization.read'))) throw new ForbiddenException('Organization read permission is required');
    return organizationTypeRules();
  }
  async audit(actor: ActorContext, asOf?: string) {
    if (!actor.roles.some(role => role.dataScope === 'TENANT' && role.permissionCodes.includes('organization.read'))) throw new ForbiddenException('Tenant-wide organization read permission is required');
    const at = parseSnapshotTime(asOf);
    const versions = await this.prisma.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, recordedTo: null, validFrom: { lte: at }, OR: [{ validTo: null }, { validTo: { gt: at } }] }, select: { orgUnitId: true, parentOrgUnitId: true, name: true, type: true, active: true, validFrom: true, validTo: true }, orderBy: { orgUnitId: 'asc' } });
    const names = new Map(versions.map(row => [row.orgUnitId, row.name]));
    const issues = organizationTypeIssues(versions, at).map(issue => ({ ...issue, orgUnitName: names.get(issue.orgUnitId), parentOrgUnitName: names.get(issue.parentOrgUnitId) }));
    return { asOf: at.toISOString(), total: issues.length, issues };
  }
}

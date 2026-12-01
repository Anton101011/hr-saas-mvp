import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { effectiveAt, parseSnapshotTime } from '../platform/position-ledger.service';
import { identityKnowledgeAt } from '../platform/organization-identity-policy';
import { CreateOrganizationIdentityDto, OrganizationIdentityQuery } from './organization-identity.dto';
const versionView = (row: { id: string; versionNo: number; name: string; active: boolean; validFrom: Date; validTo: Date | null; recordedFrom: Date; recordedTo: Date | null; reason: string }) => ({ id: row.id, versionNo: row.versionNo, name: row.name, active: row.active, validFrom: row.validFrom, validTo: row.validTo, recordedFrom: row.recordedFrom, recordedTo: row.recordedTo, reason: row.reason });
@Injectable()
export class OrganizationIdentityService {
  constructor(private readonly prisma: PrismaService) {}
  private authorize(actor: ActorContext, action: string) {
    if (!actor.roles.some(role => role.dataScope === 'TENANT' && role.permissionCodes.includes(action))) throw new ForbiddenException(`Tenant-wide ${action} is required`);
  }
  async list(actor: ActorContext, query: OrganizationIdentityQuery) {
    this.authorize(actor, 'organization.read');
    const at = parseSnapshotTime(query.asOf), knownAt = query.knownAt ? parseSnapshotTime(query.knownAt) : undefined;
    const rows = await this.prisma.organizationIdentity.findMany({ where: { tenantId: actor.tenantId, ...(query.kind ? { kind: query.kind } : {}) }, include: { versions: { where: { AND: [effectiveAt(at), identityKnowledgeAt(knownAt)] }, orderBy: { recordedFrom: 'desc' } } }, orderBy: [{ kind: 'asc' }, { code: 'asc' }] });
    return { asOf: at.toISOString(), knownAt: knownAt?.toISOString() ?? null, items: rows.map(row => ({ id: row.id, kind: row.kind, code: row.code, masterVersion: row.version, effectiveVersion: row.versions[0] ? versionView(row.versions[0]) : null })) };
  }
  async versions(actor: ActorContext, id: string) {
    this.authorize(actor, 'organization.read');
    const row = await this.prisma.organizationIdentity.findFirst({ where: { tenantId: actor.tenantId, id }, include: { versions: { orderBy: [{ recordedFrom: 'asc' }, { validFrom: 'asc' }] } } });
    if (!row) throw new NotFoundException('Organization identity not found');
    return { id: row.id, kind: row.kind, code: row.code, masterVersion: row.version, versions: row.versions.map(versionView) };
  }
  async create(actor: ActorContext, input: CreateOrganizationIdentityDto) {
    this.authorize(actor, 'organization.create');
    return this.prisma.$transaction(async tx => {
      if (await tx.organizationIdentity.findFirst({ where: { tenantId: actor.tenantId, kind: input.kind, code: input.code.trim() } })) throw new ConflictException('Identity code already exists for this kind');
      const now = new Date();
      const row = await tx.organizationIdentity.create({ data: { tenantId: actor.tenantId, kind: input.kind, code: input.code.trim() } });
      const version = await tx.organizationIdentityVersion.create({ data: { tenantId: actor.tenantId, identityId: row.id, versionNo: 1, name: input.name.trim(), active: true, validFrom: now, recordedFrom: now, reason: input.reason.trim() } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'organization.identity.create', resourceType: 'organization_identity', resourceId: row.id, summary: JSON.stringify({ kind: row.kind, code: row.code, version: 1 }) } });
      return { id: row.id, kind: row.kind, code: row.code, masterVersion: row.version, effectiveVersion: versionView(version) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

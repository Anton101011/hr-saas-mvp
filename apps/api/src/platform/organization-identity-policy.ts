import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '@northstar/database';
import { effectiveAt } from './effective-period';

type Tx = Prisma.TransactionClient;
export const identityKnowledgeAt = (knownAt?: Date) => knownAt ? { recordedFrom: { lte: knownAt }, OR: [{ recordedTo: null }, { recordedTo: { gt: knownAt } }] } : { recordedTo: null };
export async function assertOrganizationIdentityRange(tx: Tx, tenantId: string, id: string | null | undefined, kind: 'LEGAL_ENTITY' | 'OPERATING_UNIT', from: Date, to: Date | null) {
  if (id == null) return;
  if (!isUUID(id)) throw new BadRequestException('Identity identifier must be a UUID');
  const identity = await tx.organizationIdentity.findFirst({ where: { tenantId, id }, select: { id: true, kind: true } });
  if (!identity || identity.kind !== kind) throw new BadRequestException('Identity must belong to this tenant and match the requested kind');
  const versions = await tx.organizationIdentityVersion.findMany({ where: { tenantId, identityId: id, recordedTo: null, ...(to ? { validFrom: { lt: to } } : {}), OR: [{ validTo: null }, { validTo: { gt: from } }] }, orderBy: { validFrom: 'asc' } });
  let covered = from.getTime();
  const until = to?.getTime() ?? Infinity;
  for (const version of versions) {
    if (covered >= until) break;
    if (!version.active || version.validFrom.getTime() > covered) break;
    covered = version.validTo?.getTime() ?? Infinity;
  }
  if (covered < until) throw new ConflictException('Active identity versions must continuously cover the complete organization period');
}
export async function organizationIdentityMetadata(tx: Tx, tenantId: string, ids: string[], at: Date, knownAt?: Date) {
  if (!ids.length) return new Map<string, { id: string; code: string; name: string; versionId: string; versionNo: number; active: boolean }>();
  const rows = await tx.organizationIdentityVersion.findMany({ where: { tenantId, identityId: { in: [...new Set(ids)] }, AND: [effectiveAt(at), identityKnowledgeAt(knownAt)] }, include: { identity: { select: { id: true, code: true } } } });
  return new Map(rows.map(row => [row.identityId, { id: row.identity.id, code: row.identity.code, name: row.name, versionId: row.id, versionNo: row.versionNo, active: row.active }]));
}
export async function publishOrganizationIdentity(tx: Tx, tenantId: string, id: string, payload: Record<string, unknown>, at: Date, reason: string) {
  const identity = await tx.organizationIdentity.findFirst({ where: { tenantId, id } });
  if (!identity) throw new NotFoundException('Organization identity not found');
  const old = await tx.organizationIdentityVersion.findFirst({ where: { tenantId, identityId: id, recordedTo: null }, orderBy: { validFrom: 'desc' } });
  if (!old) throw new ConflictException('Identity has no version baseline');
  if (at <= old.validFrom) throw new ConflictException('Identity publication must follow the latest scheduled version');
  const active = payload.active === undefined ? old.active : payload.active as boolean;
  if (!active && await tx.orgUnitVersion.count({ where: { tenantId, recordedTo: null, active: true, [identity.kind === 'LEGAL_ENTITY' ? 'legalEntityId' : 'operatingUnitId']: id, OR: [{ validTo: null }, { validTo: { gt: at } }] } })) throw new ConflictException('Unlink effective and scheduled organization references before disabling this identity');
  const nextVersion = identity.version + 1;
  const claimed = await tx.organizationIdentity.updateMany({ where: { tenantId, id, version: identity.version }, data: { version: { increment: 1 } } });
  if (!claimed.count) throw new ConflictException('Identity changed during publication');
  const now = new Date();
  await tx.organizationIdentityVersion.update({ where: { id: old.id }, data: { recordedTo: now } });
  await tx.organizationIdentityVersion.create({ data: { tenantId, identityId: id, versionNo: old.versionNo, name: old.name, active: old.active, validFrom: old.validFrom, validTo: at, recordedFrom: now, reason: old.reason } });
  return tx.organizationIdentityVersion.create({ data: { tenantId, identityId: id, versionNo: nextVersion, name: payload.name === undefined ? old.name : String(payload.name).trim(), active, validFrom: at, recordedFrom: now, reason } });
}

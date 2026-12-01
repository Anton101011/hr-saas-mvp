import { effectiveAt } from './position-ledger.service';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { allowedOrganizationIds } from './organization-policy';
@Injectable()
export class HCScopeService {
  async ids(tx: Prisma.TransactionClient, actor: ActorContext, action: string) {
    const units = await tx.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, recordedTo: null, active: true, ...effectiveAt(new Date()) }, select: { orgUnitId: true, parentOrgUnitId: true } }).then(rows => rows.map(row => ({ id: row.orgUnitId, parentId: row.parentOrgUnitId })));
    return [...allowedOrganizationIds(actor, action, units)];
  }
  async assert(tx: Prisma.TransactionClient, actor: ActorContext, action: string, orgUnitId: string) {
    if (!(await this.ids(tx, actor, action)).includes(orgUnitId)) throw new ForbiddenException('Organization is outside the scope of this HC action');
  }
}

import type { Prisma } from '@northstar/database';
import { endCostAllocations } from '../people/cost-allocation.service';

/** Close current periods and cancel future affiliations when employment ends. */
export async function endEmployeeAffiliations(tx: Prisma.TransactionClient, tenantId: string, employeeId: string, at: Date): Promise<void> {
  await tx.virtualOrgMembership.updateMany({
    where: { tenantId, employeeId, cancelledAt: null, validFrom: { gte: at } },
    data: { cancelledAt: at, version: { increment: 1 } },
  });
  await tx.virtualOrgMembership.updateMany({
    where: { tenantId, employeeId, cancelledAt: null, validFrom: { lt: at }, OR: [{ validTo: null }, { validTo: { gt: at } }] },
    data: { validTo: at, version: { increment: 1 } },
  });
  await endCostAllocations(tx, tenantId, employeeId, at);
}

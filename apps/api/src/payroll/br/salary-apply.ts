import { Prisma } from '@northstar/database';

type Tx = Prisma.TransactionClient;
/** Records an approved salary change as the employee's contractual salary from its effective date. */
export async function applyApprovedSalaryChange(tx: Tx, tenantId: string, actorUserId: string, salaryChangeId: string): Promise<void> {
  const change = await tx.salaryChange.findFirst({ where: { tenantId, id: salaryChangeId }, select: { id: true, employeeId: true, newAmount: true, currency: true, effectiveOn: true } });
  if (!change) return;
  const previous = await tx.employeeCompensation.findFirst({ where: { tenantId, employeeId: change.employeeId, effectiveFrom: { lte: change.effectiveOn } }, orderBy: { effectiveFrom: 'desc' }, select: { salaryType: true, monthlyHours: true } });
  const data = { amount: change.newAmount, currency: change.currency, salaryType: previous?.salaryType ?? 'MONTHLY' as const, monthlyHours: previous?.monthlyHours ?? 220, reason: 'Alteração salarial aprovada', salaryChangeId: change.id };
  await tx.employeeCompensation.upsert({ where: { tenantId_employeeId_effectiveFrom: { tenantId, employeeId: change.employeeId, effectiveFrom: change.effectiveOn } }, create: { tenantId, employeeId: change.employeeId, effectiveFrom: change.effectiveOn, createdByUserId: actorUserId, ...data }, update: data });
}

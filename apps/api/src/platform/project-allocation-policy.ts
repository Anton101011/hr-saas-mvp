import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@northstar/database';
import { effectiveAt } from './effective-period';
import { overlaps } from './position-ledger.service';
import { atTime } from './organization-temporal-policy';

type Period = { validFrom: Date; validTo: Date | null; cancelledAt?: Date | null };
type Fte = Prisma.Decimal | number | { toString(): string };
type ProjectAllocation = Period & { plannedFte: Fte | null };
type PrimaryAssignment = Period & { workloadFte: Fte; kind: string };
const units = (value: Fte) => Math.round(Number(value) * 1000);

export function projectAllocationViolation(projects: ProjectAllocation[], assignments: PrimaryAssignment[], from: Date, to: Date | null): Date | null {
  const end = to?.getTime() ?? Infinity;
  const positive = projects.filter(project => !project.cancelledAt && project.plannedFte !== null && units(project.plannedFte) > 0);
  const primary = assignments.filter(assignment => !assignment.cancelledAt && assignment.kind === 'PRIMARY');
  const boundaries = new Set<number>([from.getTime()]);
  for (const period of [...positive, ...primary]) {
    for (const boundary of [period.validFrom.getTime(), period.validTo?.getTime() ?? Infinity]) {
      if (boundary >= from.getTime() && boundary < end) boundaries.add(boundary);
    }
  }
  for (const time of [...boundaries].sort((a, b) => a - b)) {
    if (time >= end) continue;
    const at = new Date(time);
    const load = positive.filter(project => atTime(project, at)).reduce((sum, project) => sum + units(project.plannedFte!), 0);
    if (!load) continue;
    const active = primary.filter(assignment => atTime(assignment, at));
    if (active.length !== 1 || load > units(active[0].workloadFte)) return at;
  }
  return null;
}

export async function assertProjectAllocationCapacity(tx: Prisma.TransactionClient, tenantId: string, employeeId: string, from: Date, to: Date | null, primaryFteOverride?: number): Promise<void> {
  const projects = await tx.virtualOrgMembership.findMany({
    where: { tenantId, employeeId, cancelledAt: null, virtualOrg: { tenantId, type: 'PROJECT', active: true }, ...overlaps(from, to) },
    select: { validFrom: true, validTo: true, plannedFte: true },
  });
  if (!projects.some(project => project.plannedFte !== null && units(project.plannedFte) > 0)) return;
  const primary = primaryFteOverride === undefined ? await tx.employmentAssignment.findMany({
    where: { tenantId, employeeId, cancelledAt: null, kind: 'PRIMARY', ...overlaps(from, to) },
    select: { validFrom: true, validTo: true, workloadFte: true, kind: true },
  }) : [{ validFrom: from, validTo: to, workloadFte: primaryFteOverride, kind: 'PRIMARY' }];
  const violation = projectAllocationViolation(projects, primary, from, to);
  if (violation) throw new ConflictException(`Project allocation exceeds PRIMARY FTE capacity at ${violation.toISOString()}`);
}

export type ProjectAllocationSummary = {
  primaryFte: number | null;
  knownProjectFte: number;
  unknownProjectCount: number;
  availableFte: number | null;
  status: 'UNKNOWN' | 'AVAILABLE' | 'FULL' | 'OVERALLOCATED';
};

export async function projectAllocationSummary(tx: Prisma.TransactionClient, tenantId: string, employeeId: string, at: Date): Promise<ProjectAllocationSummary> {
  const [projects, assignments] = await Promise.all([
    tx.virtualOrgMembership.findMany({
      where: { tenantId, employeeId, cancelledAt: null, virtualOrg: { tenantId, type: 'PROJECT', active: true }, ...effectiveAt(at) },
      select: { validFrom: true, validTo: true, plannedFte: true },
    }),
    tx.employmentAssignment.findMany({
      where: { tenantId, employeeId, cancelledAt: null, kind: 'PRIMARY', ...effectiveAt(at) },
      select: { validFrom: true, validTo: true, workloadFte: true, kind: true },
    }),
  ]);
  const activeProjects = projects.filter(project => atTime(project, at));
  const primary = assignments.filter(assignment => assignment.kind === 'PRIMARY' && atTime(assignment, at));
  const primaryUnits = primary.length === 1 ? units(primary[0].workloadFte) : null;
  const knownUnits = activeProjects.reduce((sum, project) => sum + (project.plannedFte === null ? 0 : units(project.plannedFte)), 0);
  const unknownProjectCount = activeProjects.filter(project => project.plannedFte === null).length;
  const complete = primaryUnits !== null && unknownProjectCount === 0;
  const status = primaryUnits !== null && knownUnits > primaryUnits ? 'OVERALLOCATED'
    : !complete ? 'UNKNOWN' : knownUnits === primaryUnits ? 'FULL' : 'AVAILABLE';
  return {
    primaryFte: primaryUnits === null ? null : primaryUnits / 1000,
    knownProjectFte: knownUnits / 1000,
    unknownProjectCount,
    availableFte: complete ? Math.max(0, primaryUnits - knownUnits) / 1000 : null,
    status,
  };
}

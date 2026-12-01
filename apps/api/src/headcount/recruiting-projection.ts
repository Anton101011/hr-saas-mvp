import type { Prisma } from '@northstar/database';
export const recruitingCandidateSelect = { id: true, hcRequestId: true, fullName: true, email: true, phone: true, status: true, version: true } as const;
export const recruitingOfferSelect = { id: true, candidateId: true, hcRequestId: true, plannedHireDate: true, employmentType: true, workLocation: true, workloadFte: true, status: true, employeeId: true, sentAt: true, acceptedAt: true, version: true, candidate: { select: { id: true, fullName: true } } } as const;
export function recruitingCandidate(row: Prisma.CandidateGetPayload<{ select: typeof recruitingCandidateSelect }>) {
  return { id: row.id, hcRequestId: row.hcRequestId, fullName: row.fullName, email: row.email, phone: row.phone, status: row.status, version: row.version };
}
export function recruitingOffer(row: Prisma.OfferGetPayload<{ select: typeof recruitingOfferSelect }>) {
  return { id: row.id, candidateId: row.candidateId, hcRequestId: row.hcRequestId, plannedHireDate: row.plannedHireDate.toISOString().slice(0, 10), employmentType: row.employmentType, workLocation: row.workLocation, workloadFte: Number(row.workloadFte), status: row.status, employeeId: row.employeeId, sentAt: row.sentAt?.toISOString() ?? null, acceptedAt: row.acceptedAt?.toISOString() ?? null, version: row.version, candidate: { id: row.candidate.id, fullName: row.candidate.fullName } };
}

export type OrganizationHcEvent = { type:string;resourceId:string;payload:unknown };

/** Events must be effective at the snapshot date, ordered by effectiveAt then createdAt. */
export function organizationPendingHc(events:OrganizationHcEvent[],at:Date) {
  const latest = new Map<string, Record<string, unknown>>();
  for (const e of events) latest.set(`${e.type}:${e.resourceId}`, e.payload as Record<string, unknown>);
  const accepted = new Map<string, number>();
  for (const [key, value] of latest) if (key.startsWith('OFFER_STATE:') && value.status === 'ACCEPTED') accepted.set(String(value.hcRequestId), (accepted.get(String(value.hcRequestId)) ?? 0) + 1);
  const pending = new Map<string, number>();
  const pendingRequestHc: Record<string, number> = {};
  for (const [key, value] of latest) {
    if (!key.startsWith('HC_REQUEST_STATE:') || !['PENDING', 'APPROVED'].includes(String(value.status))) continue;
    const neededBy = new Date(String(value.neededBy));
    if (Number.isFinite(neededBy.getTime()) && at.getTime() >= Date.UTC(neededBy.getUTCFullYear() + 1, 0, 1)) continue;
    const remaining = Math.max(0, Number(value.requestedCount) - (accepted.get(key.slice('HC_REQUEST_STATE:'.length)) ?? 0));
    pendingRequestHc[key.slice('HC_REQUEST_STATE:'.length)] = remaining;
    pending.set(String(value.positionId), (pending.get(String(value.positionId)) ?? 0) + remaining);
  }
  return {pending,pendingRequestHc};
}

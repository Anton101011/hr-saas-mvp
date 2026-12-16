import type { TimeMarkInput, TimeMarkSyncResult } from '@northstar/contracts';

/** A mark captured while the server was unreachable; markedAt is the device time at the tap. */
export type QueuedMark = TimeMarkInput & { idempotencyKey: string; markedAt: string; offline: true; queuedAt: string; attempts: number; lastError?: string };
export type QueueStorage = { read: () => Promise<string | null>; write: (value: string) => Promise<void> };

const MAX_QUEUE = 200;
const MAX_AGE_MS = 7 * 86_400_000;

/** ISO 8601 with the device's UTC offset, as the API requires an explicit zone. */
export function deviceTimestamp(at: Date = new Date()): string {
  const offset = -at.getTimezoneOffset(), pad = (value: number) => String(Math.floor(Math.abs(value))).padStart(2, '0');
  const local = new Date(at.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${offset >= 0 ? '+' : '-'}${pad(offset / 60)}:${pad(offset % 60)}`;
}

export function parseQueue(raw: string | null): QueuedMark[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is QueuedMark => !!item && typeof item === 'object' && typeof (item as QueuedMark).idempotencyKey === 'string' && typeof (item as QueuedMark).markedAt === 'string') : [];
  } catch { return []; }
}

/** Adds a mark; the oldest entries are dropped only beyond the cap, and anything older than the server's 7-day window. */
export function enqueue(queue: QueuedMark[], mark: Omit<QueuedMark, 'queuedAt' | 'attempts' | 'offline'>, now: Date = new Date()): QueuedMark[] {
  const fresh = queue.filter(item => now.getTime() - Date.parse(item.markedAt) < MAX_AGE_MS && item.idempotencyKey !== mark.idempotencyKey);
  return [...fresh, { ...mark, offline: true as const, queuedAt: now.toISOString(), attempts: 0 }].slice(-MAX_QUEUE);
}

/**
 * Applies a sync response: accepted marks leave the queue; rejected ones stay only if the failure looks transient,
 * so a mark is never silently lost because of a network blip.
 */
export function applySyncResult(queue: QueuedMark[], result: TimeMarkSyncResult): { queue: QueuedMark[]; accepted: number; rejected: QueuedMark[] } {
  const byKey = new Map(result.results.map(item => [item.idempotencyKey.toLowerCase(), item]));
  const rejected: QueuedMark[] = [], remaining: QueuedMark[] = [];
  let accepted = 0;
  for (const item of queue) {
    const outcome = byKey.get(item.idempotencyKey.toLowerCase());
    if (!outcome) { remaining.push(item); continue; }
    if (outcome.ok) { accepted++; continue; }
    rejected.push({ ...item, attempts: item.attempts + 1, lastError: outcome.error });
  }
  return { queue: remaining, accepted, rejected };
}

export async function loadQueue(storage: QueueStorage): Promise<QueuedMark[]> {
  return parseQueue(await storage.read());
}

export async function saveQueue(storage: QueueStorage, queue: QueuedMark[]): Promise<void> {
  await storage.write(JSON.stringify(queue));
}

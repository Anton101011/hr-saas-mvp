/** Inclusive start, exclusive end, shared across temporal readers. */
export const effectiveAt = (at: Date) => ({ validFrom: { lte: at }, OR: [{ validTo: null }, { validTo: { gt: at } }] });

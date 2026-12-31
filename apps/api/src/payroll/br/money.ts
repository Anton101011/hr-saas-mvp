import type { Prisma } from '@northstar/database';

/** Reais (Decimal, string or number) to integer centavos. */
export const toCents = (value: Prisma.Decimal | string | number): number => Math.round(Number(value) * 100);
/** Integer centavos to a two-decimal string. */
export const money = (centavos: number): string => (centavos / 100).toFixed(2);

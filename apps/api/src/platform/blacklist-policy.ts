import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@northstar/database';
import { isEmail } from 'class-validator';
import { businessDate } from '../attendance/attendance-time';

export function normalizeEmail(value?: string | null): string | null {
  if (value === undefined || value === null || value.trim() === '') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !isEmail(email)) throw new BadRequestException('Invalid email address');
  return email;
}
export function normalizePhone(value?: string | null): string | null {
  if (value === undefined || value === null || value.trim() === '') return null;
  const phone = value.replace(/[\s().-]/g, '');
  if (!/^\+?\d{3,20}$/.test(phone)) throw new BadRequestException('Phone must contain 3 to 20 digits with an optional leading +');
  return phone;
}
export function parseBlacklistExpiry(value?: string | null): Date | null {
  if (value === undefined || value === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Expiry must be YYYY-MM-DD');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException('Invalid expiry date');
  return date;
}
export function blacklistEffective(entry: { status: string; expiresOn: Date | null }, zone: string, at = new Date()): boolean {
  return entry.status === 'ACTIVE' && (entry.expiresOn === null || entry.expiresOn.toISOString().slice(0, 10) >= businessDate(at, zone));
}
export async function assertNotBlacklisted(tx: Prisma.TransactionClient, tenantId: string, email?: string | null, phone?: string | null, at = new Date()): Promise<void> {
  const normalizedEmail = normalizeEmail(email), normalizedPhone = normalizePhone(phone);
  if (!normalizedEmail && !normalizedPhone) return;
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { businessTimeZone: true } });
  if (!tenant) throw new NotFoundException('Tenant not found');
  const today = new Date(`${businessDate(at, tenant.businessTimeZone)}T00:00:00.000Z`);
  const entry = await tx.blacklistEntry.findFirst({ where: { tenantId, status: 'ACTIVE', AND: [
    { OR: [{ expiresOn: null }, { expiresOn: { gte: today } }] },
    { OR: [...(normalizedEmail ? [{ email: normalizedEmail }] : []), ...(normalizedPhone ? [{ phone: normalizedPhone }] : [])] },
  ] }, select: { id: true } });
  if (entry) throw new ConflictException('Contact is unavailable for this action');
}

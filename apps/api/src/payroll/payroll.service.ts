import { pagination } from '../platform/list-query';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt } from '../platform/effective-period';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { PayrollBatchQuery, PayrollImportInput, PayrollPageQuery, PayrollPublishInput } from './payroll.dto';
import { LINE_LABELS } from './br/payroll-br.service';

type Tx = Prisma.TransactionClient;
const batchSelect = { id: true, period: true, currency: true, status: true, version: true, publishedAt: true, createdAt: true } as const;
const slipSelect = { id: true, employeeId: true, currency: true, netAmount: true, status: true, publishedAt: true, createdAt: true, snapshotTakenAt: true, employeeNoSnapshot: true, fullNameSnapshot: true, organizationNameSnapshot: true, positionTitleSnapshot: true, batch: { select: { period: true, sourceFileKey: true } }, lines: { select: { id: true, itemName: true, amount: true, sortOrder: true, createdAt: true }, orderBy: [{ sortOrder: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }] } } satisfies Prisma.PayslipSelect;
type Batch = Prisma.PayrollBatchGetPayload<{ select: typeof batchSelect }>;
type Slip = Prisma.PayslipGetPayload<{ select: typeof slipSelect }>;
type HoleriteLine = { code: string; label: string; reference: string | null; amount: string };
/** The Brazilian payslip (holerite) behind a published slip of a payroll run: columns, totals and the INSS/IRRF/FGTS bases. */
export type Holerite = { kind: string; competence: string; earnings: HoleriteLine[]; deductions: HoleriteLine[]; info: HoleriteLine[]; gross: string; totalDeductions: string; net: string; inssBase: string; inss: string; irrfBase: string; irrf: string; fgtsBase: string; fgts: string };
const RUN_KEY = 'payroll-run:';
async function brazilHolerite(tx: Tx, tenantId: string, slip: Slip): Promise<Holerite | null> {
  const key = slip.batch.sourceFileKey;
  if (!key?.startsWith(RUN_KEY)) return null;
  const item = await tx.payrollRunItem.findFirst({ where: { tenantId, runId: key.slice(RUN_KEY.length), employeeId: slip.employeeId }, select: { gross: true, deductions: true, net: true, inss: true, irrf: true, fgts: true, lines: true, inputs: true, run: { select: { kind: true, period: true } } } });
  if (!item) return null;
  // Only the bases leave the stored inputs; attendance, profile and salary details stay with HR.
  const inputs = (item.inputs ?? {}) as { inssBase?: string; irrfBase?: string; fgtsBase?: string };
  const lines = (item.lines as unknown as { code: string; kind: 'EARNING' | 'DEDUCTION' | 'INFO'; reference: string | null; amount: string | number }[]).map(line => ({ kind: line.kind, code: line.code, label: LINE_LABELS[line.code] ?? line.code, reference: line.reference, amount: Number(line.amount).toFixed(2) }));
  const of = (kind: string): HoleriteLine[] => lines.filter(line => line.kind === kind).map(({ kind: _kind, ...line }) => line);
  return { kind: item.run.kind, competence: item.run.period, earnings: of('EARNING'), deductions: of('DEDUCTION'), info: of('INFO'), gross: item.gross.toFixed(2), totalDeductions: item.deductions.toFixed(2), net: item.net.toFixed(2), inssBase: inputs.inssBase ?? '0.00', inss: item.inss.toFixed(2), irrfBase: inputs.irrfBase ?? '0.00', irrf: item.irrf.toFixed(2), fgtsBase: inputs.fgtsBase ?? '0.00', fgts: item.fgts.toFixed(2) };
}type ValidationError = { row: number; field: string; code: string; message: string };
const publicBatch = (row: Batch) => ({ id: row.id, period: row.period, currency: row.currency, status: row.status, version: row.version, publishedAt: row.publishedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() });
const publicSlip = (row: Slip) => ({ id: row.id, employeeId: row.employeeId, period: row.batch.period, currency: row.currency, netAmount: row.netAmount.toFixed(2), status: row.status, publishedAt: row.publishedAt?.toISOString() ?? null, createdAt: row.createdAt?.toISOString() ?? null, snapshotTakenAt: row.snapshotTakenAt?.toISOString() ?? null, employeeNoSnapshot: row.employeeNoSnapshot, fullNameSnapshot: row.fullNameSnapshot, organizationNameSnapshot: row.organizationNameSnapshot, positionTitleSnapshot: row.positionTitleSnapshot, lines: row.lines.map(line => ({ id: line.id, itemName: line.itemName, amount: line.amount.toFixed(2), sortOrder: line.sortOrder, createdAt: line.createdAt?.toISOString() ?? null })) });
const validAmount = (value: unknown) => typeof value === 'string' && /^-?\d{1,12}(?:\.\d{1,2})?$/.test(value);

@Injectable()
export class PayrollService {
  constructor(private readonly prisma: PrismaService) {}
  private hq(actor: ActorContext, permission: 'payroll.import' | 'payroll.publish') {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private readHQ(actor: ActorContext) {
    if (!['payroll.import', 'payroll.publish'].some(permission => rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT'))) throw new ForbiddenException('Tenant-wide payroll import or publish permission is required');
  }
  private selfPermission(actor: ActorContext) {
    if (!actor.permissionCodes.includes('payroll.read_self')) throw new ForbiddenException('payroll.read_self is required');
  }
  private audit(tx: Tx, actor: ActorContext, action: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'payroll', resourceId: id, summary: JSON.stringify(summary) } });
  }
  private async validate(tx: Tx, tenantId: string, input: PayrollImportInput) {
    if (!input || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period) || !/^[A-Z]{3}$/.test(input.currency) || !Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 500) throw new BadRequestException('Invalid payroll period, currency or row count');
    const errors: ValidationError[] = [], seen = new Set<string>();
    const employees = await tx.employee.findMany({ where: { tenantId, employeeNo: { in: input.rows.map(row => row.employeeNo) } }, select: { id: true, employeeNo: true, fullName: true } });
    const byNumber = new Map(employees.map(employee => [employee.employeeNo, employee]));
    const error = (row: number, field: string, code: string, message: string) => errors.push({ row, field, code, message });
    input.rows.forEach((row, index) => {
      const n = index + 1;
      if (typeof row.employeeNo !== 'string' || !row.employeeNo.trim() || row.employeeNo.length > 100) error(n, 'employeeNo', 'INVALID_EMPLOYEE_NO', 'Employee number is required');
      if (seen.has(row.employeeNo)) error(n, 'employeeNo', 'DUPLICATE_EMPLOYEE', 'Employee number is duplicated');
      seen.add(row.employeeNo);
      if (!byNumber.has(row.employeeNo)) error(n, 'employeeNo', 'UNKNOWN_EMPLOYEE', 'Employee number is not available in this tenant');
      if (!validAmount(row.netAmount)) error(n, 'netAmount', 'INVALID_AMOUNT', 'Amount must be a decimal string with up to 12 integer and 2 fractional digits');
      if (!Array.isArray(row.lines) || row.lines.length > 30) { error(n, 'lines', 'INVALID_LINES', 'Provide at most 30 payroll lines'); return; }
      const names = new Set<string>();
      row.lines.forEach((line, lineIndex) => {
        const field = `lines.${lineIndex}`;
        if (typeof line.itemName !== 'string' || !line.itemName.trim() || line.itemName.length > 120) error(n, `${field}.itemName`, 'INVALID_ITEM_NAME', 'Item name is required and must be at most 120 characters');
        else if (names.has(line.itemName.trim())) error(n, `${field}.itemName`, 'DUPLICATE_ITEM', 'Item name is duplicated');
        names.add(line.itemName?.trim());
        if (!validAmount(line.amount)) error(n, `${field}.amount`, 'INVALID_AMOUNT', 'Amount must be a decimal string with up to 12 integer and 2 fractional digits');
      });
    });
    return { errors, byNumber };
  }
  async preview(actor: ActorContext, input: PayrollImportInput) {
    this.hq(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => { const { errors } = await this.validate(tx, actor.tenantId, input); return { valid: errors.length === 0, rowCount: input.rows.length, errors }; }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async import(actor: ActorContext, input: PayrollImportInput) {
    this.hq(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => {
      const { errors, byNumber } = await this.validate(tx, actor.tenantId, input);
      if (errors.length) throw new BadRequestException({ message: 'Payroll validation failed; no rows were imported', errors });
      if (await tx.payrollBatch.findFirst({ where: { tenantId: actor.tenantId, period: input.period, currency: input.currency }, select: { id: true } })) throw new ConflictException('A batch already exists for this period and currency');
      const at = new Date(), batch = await tx.payrollBatch.create({ data: { tenantId: actor.tenantId, period: input.period, currency: input.currency, status: 'IMPORTED', uploadedByUserId: actor.userId }, select: batchSelect });
      for (const row of input.rows) {
        const employee = byNumber.get(row.employeeNo)!;
        const assignment = await tx.employmentAssignment.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(at) }, select: { positionId: true } });
        const position = assignment ? await tx.positionVersion.findFirst({ where: { tenantId: actor.tenantId, positionId: assignment.positionId, active: true, ...effectiveAt(at) }, select: { title: true, orgUnitId: true } }) : null;
        const organization = position ? await tx.orgUnitVersion.findFirst({ where: { tenantId: actor.tenantId, orgUnitId: position.orgUnitId, recordedTo: null, active: true, ...effectiveAt(at) }, select: { name: true } }) : null;
        await tx.payslip.create({ data: { tenantId: actor.tenantId, batchId: batch.id, employeeId: employee.id, netAmount: new Prisma.Decimal(row.netAmount), currency: input.currency, createdAt: at, snapshotTakenAt: at, employeeNoSnapshot: employee.employeeNo, fullNameSnapshot: employee.fullName, organizationNameSnapshot: organization?.name ?? null, positionTitleSnapshot: position?.title ?? null, lines: { create: row.lines.map((line, sortOrder): Prisma.PayslipLineUncheckedCreateWithoutPayslipInput => ({ itemName: line.itemName.trim(), amount: new Prisma.Decimal(line.amount), sortOrder, createdAt: at })) } } });
      }
      await this.audit(tx, actor, 'payroll.batch.import', batch.id, { period: input.period, currency: input.currency, rowCount: input.rows.length });
      return { batch: publicBatch(batch), importedRows: input.rows.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async list(actor: ActorContext, query: PayrollBatchQuery = {}) {
    this.readHQ(actor); const { page, pageSize, skip } = pagination(query);
    if (query.status !== undefined && !['DRAFT', 'IMPORTED', 'PUBLISHED', 'CANCELLED'].includes(query.status)) throw new BadRequestException('Unknown payroll batch status');
    return this.prisma.$transaction(async tx => {
      const where = { tenantId: actor.tenantId, ...(query.status ? { status: query.status } : {}) };
      const [items, total] = await Promise.all([tx.payrollBatch.findMany({ where, select: batchSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }), tx.payrollBatch.count({ where })]);
      return { items: items.map(publicBatch), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  /** One page of payslips: calculated batches cover the whole workforce (10k+), so they are never loaded at once. */
  async detail(actor: ActorContext, id: string, query: PayrollPageQuery = {}) {
    this.readHQ(actor); const { page, pageSize, skip } = pagination(query);
    return this.prisma.$transaction(async tx => {
      const batch = await tx.payrollBatch.findFirst({ where: { tenantId: actor.tenantId, id }, select: batchSelect });
      if (!batch) throw new NotFoundException('Payroll batch not found');
      const where = { tenantId: actor.tenantId, batchId: id };
      const [payslips, total] = await Promise.all([tx.payslip.findMany({ where, select: slipSelect, orderBy: [{ employeeNoSnapshot: 'asc' }, { id: 'asc' }], skip, take: pageSize }), tx.payslip.count({ where })]);
      return { batch: publicBatch(batch), payslips: payslips.map(publicSlip), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async publish(actor: ActorContext, id: string, input: PayrollPublishInput) {
    this.hq(actor, 'payroll.publish');
    return this.prisma.$transaction(async tx => {
      const batch = await tx.payrollBatch.findFirst({ where: { tenantId: actor.tenantId, id }, select: batchSelect });
      if (!batch) throw new NotFoundException('Payroll batch not found');
      if (batch.status !== 'IMPORTED' || batch.version !== input.expectedVersion) throw new ConflictException('Batch status or version changed; refresh and retry');
      const claimed = await tx.payrollBatch.updateMany({ where: { tenantId: actor.tenantId, id, status: 'IMPORTED', version: input.expectedVersion }, data: { version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Batch changed concurrently; refresh and retry');
      const at = new Date();
      await tx.payslip.updateMany({ where: { tenantId: actor.tenantId, batchId: id }, data: { status: 'PUBLISHED', publishedAt: at } });
      const published = await tx.payrollBatch.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: at }, select: batchSelect });
      const slips = await tx.payslip.findMany({ where: { tenantId: actor.tenantId, batchId: id }, select: { employeeId: true } });
      const users = await tx.user.findMany({ where: { tenantId: actor.tenantId, status: 'ACTIVE', employee: { id: { in: slips.map(slip => slip.employeeId) }, status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }, select: { id: true } });
      await writeLocalizedNotifications(tx, users.map(user => ({ tenantId: actor.tenantId, recipientUserId: user.id, eventType: 'PAYSLIP_PUBLISHED', businessType: 'PAYROLL_BATCH', businessId: id })));
      await this.audit(tx, actor, 'payroll.batch.publish', id, { version: input.expectedVersion + 1, period: batch.period, currency: batch.currency, rowCount: slips.length });
      return publicBatch(published);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async linked(tx: Tx, actor: ActorContext) {
    if (!actor.employeeId) return null;
    return tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } });
  }
  async mine(actor: ActorContext, query: PayrollPageQuery = {}) {
    this.selfPermission(actor); const { page, pageSize, skip } = pagination(query);
    if (!actor.employeeId) return { linked: false, items: [], page, pageSize, total: 0 };
    return this.prisma.$transaction(async tx => {
      const employee = await this.linked(tx, actor);
      if (!employee) return { linked: false, items: [], page, pageSize, total: 0 };
      const where = { tenantId: actor.tenantId, employeeId: employee.id, status: 'PUBLISHED', batch: { status: 'PUBLISHED' as const } };
      const [items, total] = await Promise.all([tx.payslip.findMany({ where, select: slipSelect, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }), tx.payslip.count({ where })]);
      return { linked: true, items: items.map(publicSlip), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  private async ownSlip(tx: Tx, actor: ActorContext, id: string) {
    const employee = await this.linked(tx, actor);
    if (!employee) throw new NotFoundException('Payslip not found');
    const slip = await tx.payslip.findFirst({ where: { tenantId: actor.tenantId, id, employeeId: employee.id, status: 'PUBLISHED', batch: { status: 'PUBLISHED' } }, select: slipSelect });
    if (!slip) throw new NotFoundException('Payslip not found');
    return slip;
  }
  async myDetail(actor: ActorContext, id: string) {
    this.selfPermission(actor);
    return this.prisma.$transaction(async tx => { const slip = await this.ownSlip(tx, actor, id); return { ...publicSlip(slip), br: await brazilHolerite(tx, actor.tenantId, slip) }; }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async download(actor: ActorContext, id: string) {
    this.selfPermission(actor);
    return this.prisma.$transaction(async tx => {
      const slip = await this.ownSlip(tx, actor, id);
      await this.audit(tx, actor, 'payroll.payslip.export', id, { period: slip.batch.period });
      return { ...publicSlip(slip), br: await brazilHolerite(tx, actor.tenantId, slip) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@northstar/database';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { WorkflowService } from '../workflows/workflow.service';
import { businessDate, dateRange, parseTimestamp, validateBusinessTimeZone, validateRequestedCorrection } from './attendance-time';
import { countRequestedLeaveUnits, resolveLeavePolicy } from './leave-policy-rules';
import { AttendanceListQuery, AttendanceSettingsInput, CorrectionInput, LeaveBalanceAdjustmentInput, LeaveBalanceEmployeesQuery, LeaveBalanceEntriesQuery, LeaveBalanceImportPreviewInput, LeaveBalanceImportInput, LeaveInput, LeaveTypeInput, LeaveTypeUpdateInput, LeaveTypesQuery, PunchInput, PunchListQuery } from './attendance.dto';

type Tx = Prisma.TransactionClient;
const employeeSelect = { id: true, employeeNo: true, fullName: true, orgUnitId: true, positionId: true } as const;
const typeSelect = { id: true, code: true, name: true, unit: true, active: true, version: true } as const;
const punchSelect = { id: true, type: true, occurredAt: true, source: true, workDate: true, businessTimeZone: true, recordedAt: true, employee: { select: employeeSelect } } as const;
const leaveSelect = { id: true, employeeId: true, leaveTypeId: true, leaveTypeNameSnapshot: true, policyVersionId: true, calendarVersionId: true, leaveUnit: true, leaveUnits: true, leaveType: { select: { name: true } }, startAt: true, endAt: true, reason: true, status: true, workflowId: true, createdAt: true, employee: { select: employeeSelect } } as const;
const correctionSelect = { id: true, employeeId: true, workDate: true, punchType: true, requestedAt: true, businessTimeZone: true, reason: true, status: true, workflowId: true, createdAt: true, employee: { select: employeeSelect } } as const;
type PunchRow = Prisma.AttendancePunchGetPayload<{ select: typeof punchSelect }>;
type LeaveRow = Prisma.LeaveRequestGetPayload<{ select: typeof leaveSelect }>;
type CorrectionRow = Prisma.AttendanceCorrectionGetPayload<{ select: typeof correctionSelect }>;
const publicEmployee = (row: { id: string; employeeNo: string; fullName: string }) => ({ id: row.id, employeeNo: row.employeeNo, fullName: row.fullName });
const publicPunch = (row: PunchRow) => ({ id: row.id, type: row.type, occurredAt: row.occurredAt.toISOString(), recordedAt: row.recordedAt?.toISOString() ?? null, workDate: row.workDate?.toISOString().slice(0, 10) ?? null, businessTimeZone: row.businessTimeZone, source: row.source, employee: publicEmployee(row.employee) });
const publicLeave = (row: LeaveRow) => ({ id: row.id, leaveTypeId: row.leaveTypeId, leaveTypeName: row.leaveTypeNameSnapshot ?? row.leaveType.name, leaveTypeNameSnapshot: row.leaveTypeNameSnapshot, leaveUnit: row.leaveUnit, leaveUnits: row.leaveUnits?.toString() ?? null, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString(), reason: row.reason, status: row.status, workflowId: row.workflowId, createdAt: row.createdAt.toISOString(), employee: publicEmployee(row.employee) });
const publicCorrection = (row: CorrectionRow) => ({ id: row.id, workDate: row.workDate.toISOString().slice(0, 10), punchType: row.punchType, requestedAt: row.requestedAt.toISOString(), businessTimeZone: row.businessTimeZone, reason: row.reason, status: row.status, workflowId: row.workflowId, createdAt: row.createdAt.toISOString(), employee: publicEmployee(row.employee) });
function booleanQuery(value: unknown, name: string): boolean {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new BadRequestException(`${name} must be true or false`);
}
function pagination(query: AttendanceListQuery) {
  const parse = (value: unknown, fallback: number) => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  const page = parse(query.page, 1), pageSize = parse(query.pageSize, 20), skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
  return { page, pageSize, skip };
}

@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService, private readonly workflows: WorkflowService) {}
  private hq(actor: ActorContext) {
    if (!rolesForPermission(actor.roles, 'organization.update').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide organization.update is required');
  }
  private async readSettings(client: Tx | PrismaService, tenantId: string) {
    const tenant = await client.tenant.findUnique({ where: { id: tenantId }, select: { businessTimeZone: true, attendanceSettingsVersion: true } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return { timeZone: tenant.businessTimeZone, version: tenant.attendanceSettingsVersion };
  }
  private audit(tx: Tx, actor: ActorContext, action: string, resourceType: string, resourceId: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId, summary: JSON.stringify(summary) } });
  }
  private async selfEmployee(tx: Tx, actor: ActorContext) {
    if (!actor.employeeId) throw new ForbiddenException('An active linked employee is required');
    const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: employeeSelect });
    if (!employee) throw new ForbiddenException('Only active or pending-exit employees can use this action');
    return employee;
  }
  settings(actor: ActorContext) { return this.readSettings(this.prisma, actor.tenantId); }
  async updateSettings(actor: ActorContext, input: AttendanceSettingsInput) {
    this.hq(actor); const timeZone = validateBusinessTimeZone(input.timeZone);
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.tenant.updateMany({ where: { id: actor.tenantId, attendanceSettingsVersion: input.expectedVersion }, data: { businessTimeZone: timeZone, attendanceSettingsVersion: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Attendance settings changed; refresh and retry');
      await this.audit(tx, actor, 'attendance.settings.update', 'tenant', actor.tenantId, { timeZone, version: input.expectedVersion + 1 });
      return { timeZone, version: input.expectedVersion + 1 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async leaveTypes(actor: ActorContext, query: LeaveTypesQuery = {}) {
    const includeInactive = booleanQuery(query.includeInactive, 'includeInactive');
    const hq = rolesForPermission(actor.roles, 'organization.update').some(role => role.dataScope === 'TENANT');
    if (!hq && !['leave.read', 'leave.create', 'leave.read_self', 'attendance.read', 'attendance.correct'].some(permission => actor.permissionCodes.includes(permission))) throw new ForbiddenException('Attendance or leave access is required');
    if (includeInactive && !hq) throw new ForbiddenException('Only headquarters may list inactive leave types');
    return this.prisma.$transaction(tx => tx.leaveType.findMany({ where: { tenantId: actor.tenantId, ...(includeInactive ? {} : { active: true }) }, select: typeSelect, orderBy: [{ code: 'asc' }, { id: 'asc' }] }), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async createLeaveType(actor: ActorContext, input: LeaveTypeInput) {
    this.hq(actor);
    return this.prisma.$transaction(async tx => {
      const row = await tx.leaveType.create({ data: { tenantId: actor.tenantId, code: input.code.trim(), name: input.name.trim(), unit: input.unit ?? 'WORKDAY' }, select: typeSelect });
      await this.audit(tx, actor, 'leave-type.create', 'leave_type', row.id, row); return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async updateLeaveType(actor: ActorContext, id: string, input: LeaveTypeUpdateInput) {
    this.hq(actor);
    if (input.name === undefined && input.active === undefined) throw new BadRequestException('Provide a name or active state');
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.leaveType.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion }, data: { ...(input.name !== undefined ? { name: input.name.trim() } : {}), ...(input.active !== undefined ? { active: input.active } : {}), version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Leave type changed or is unavailable; refresh and retry');
      const row = await tx.leaveType.findFirstOrThrow({ where: { tenantId: actor.tenantId, id }, select: typeSelect });
      await this.audit(tx, actor, 'leave-type.update', 'leave_type', id, row); return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async leaveBalances(actor: ActorContext, employeeId: string, query: LeaveBalanceEntriesQuery = {}) {
    this.hq(actor);
    const { page, pageSize, skip } = pagination({ ...query, pageSize: query.pageSize ?? '100' });
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId }, select: { id: true, employeeNo: true, fullName: true } });
      if (!employee) throw new NotFoundException('Employee not found');
      const where = { tenantId: actor.tenantId, employeeId };
      const [rows, entries, entriesTotal] = await Promise.all([
        tx.leaveBalanceEntry.groupBy({ by: ['leaveTypeId', 'unit'], where, _sum: { delta: true } }),
        tx.leaveBalanceEntry.findMany({ where, include: { leaveType: { select: { code: true, name: true, unit: true } }, actor: { select: { displayName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
        tx.leaveBalanceEntry.count({ where }),
      ]);
      return { employee, balances: rows.map(row => ({ leaveTypeId: row.leaveTypeId, unit: row.unit, balance: Number(row._sum.delta ?? 0) })), entries, entriesTotal, entriesPage: page, entriesPageSize: pageSize };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async myLeaveBalances(actor: ActorContext, query: LeaveBalanceEntriesQuery = {}) {
    if (!actor.permissionCodes.includes('leave.read_self')) throw new ForbiddenException('leave.read_self is required');
    const { page, pageSize, skip } = pagination({ ...query, pageSize: query.pageSize ?? '100' });
    if (!actor.employeeId) return { linked: false, balances: [], entries: [], entriesTotal: 0, entriesPage: page, entriesPageSize: pageSize };
    const employeeId = actor.employeeId;
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true, employeeNo: true, fullName: true } });
      if (!employee) return { linked: false, balances: [], entries: [], entriesTotal: 0, entriesPage: page, entriesPageSize: pageSize };
      const where = { tenantId: actor.tenantId, employeeId: employee.id };
      const [totals, entries, entriesTotal] = await Promise.all([
        tx.leaveBalanceEntry.groupBy({ by: ['leaveTypeId', 'unit'], where, _sum: { delta: true } }),
        tx.leaveBalanceEntry.findMany({ where, include: { leaveType: { select: { code: true, name: true, unit: true } }, actor: { select: { displayName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
        tx.leaveBalanceEntry.count({ where }),
      ]);
      return { linked: true, employee, balances: totals.map(row => ({ leaveTypeId: row.leaveTypeId, unit: row.unit, balance: Number(row._sum.delta ?? 0) })), entries, entriesTotal, entriesPage: page, entriesPageSize: pageSize };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async leaveBalanceEmployees(actor: ActorContext, query: LeaveBalanceEmployeesQuery = {}) {
    this.hq(actor);
    const { page, pageSize, skip } = pagination(query), search = query.search?.trim();
    const where: Prisma.EmployeeWhereInput = { tenantId: actor.tenantId, status: { in: ['ACTIVE', 'PENDING_EXIT'] }, ...(search ? { OR: [{ employeeNo: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.employee.findMany({ where, select: { id: true, employeeNo: true, fullName: true }, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], skip, take: pageSize }),
      this.prisma.employee.count({ where }),
    ]);
    return { items, page, pageSize, total };
  }
  private async validateOpeningBalanceRows(tx: Tx, tenantId: string, input: LeaveBalanceImportPreviewInput) {
    if (!Array.isArray(input?.rows) || input.rows.length < 1 || input.rows.length > 500) throw new BadRequestException('Balance import must contain 1 to 500 rows');
    const normalized = input.rows.map(row => {
      const employeeNo = typeof row.employeeNo === 'string' ? row.employeeNo.trim() : '';
      const leaveTypeCode = typeof row.leaveTypeCode === 'string' ? row.leaveTypeCode.trim().toUpperCase() : '';
      const rawAmount = typeof row.amount === 'string' ? row.amount.trim() : '';
      const amount = /^(0|[1-9]\d{0,7})(?:\.\d{1,4})?$/.test(rawAmount) ? new Prisma.Decimal(rawAmount).toFixed(4) : rawAmount;
      return { employeeNo, leaveTypeCode, unit: row.unit, amount, rawAmount };
    });
    const errors: { row: number; field: string; code: string; message: string }[] = [];
    const error = (row: number, field: string, code: string, message: string) => errors.push({ row, field, code, message });
    const seen = new Set<string>();
    normalized.forEach((row, index) => {
      const rowNumber = index + 1, key = `${row.employeeNo}\u0000${row.leaveTypeCode}\u0000${row.unit}`;
      if (!row.employeeNo || row.employeeNo.length > 100) error(rowNumber, 'employeeNo', 'INVALID_EMPLOYEE', 'Employee number is required and must be at most 100 characters');
      if (!row.leaveTypeCode || row.leaveTypeCode.length > 40) error(rowNumber, 'leaveTypeCode', 'INVALID_LEAVE_TYPE', 'Leave type code is required and must be at most 40 characters');
      if (!['WORKDAY', 'HALF_DAY', 'HOUR'].includes(row.unit)) error(rowNumber, 'unit', 'INVALID_UNIT', 'Unit must be WORKDAY, HALF_DAY or HOUR');
      if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,4})?$/.test(row.rawAmount) || Number(row.rawAmount) <= 0) error(rowNumber, 'amount', 'INVALID_AMOUNT', 'Amount must be positive with up to 8 integer and 4 fractional digits');
      if (seen.has(key)) error(rowNumber, 'employeeNo', 'DUPLICATE_ROW', 'Employee, leave type and unit are duplicated');
      seen.add(key);
    });
    const employeeNumbers = [...new Set(normalized.map(row => row.employeeNo).filter(Boolean))];
    const typeCodes = [...new Set(normalized.map(row => row.leaveTypeCode).filter(Boolean))];
    const employees = employeeNumbers.length ? await tx.employee.findMany({ where: { tenantId, employeeNo: { in: employeeNumbers } }, select: { id: true, employeeNo: true, fullName: true, status: true } }) : [];
    const types = typeCodes.length ? await tx.leaveType.findMany({ where: { tenantId, code: { in: typeCodes }, active: true }, select: { id: true, code: true, name: true } }) : [];
    const byEmployeeNo = new Map(employees.map(employee => [employee.employeeNo, employee] as const));
    const byTypeCode = new Map(types.map(type => [type.code.toUpperCase(), type] as const));
    normalized.forEach((row, index) => {
      const rowNumber = index + 1, employee = byEmployeeNo.get(row.employeeNo), type = byTypeCode.get(row.leaveTypeCode);
      if (!employee) error(rowNumber, 'employeeNo', 'UNKNOWN_EMPLOYEE', 'Employee number was not found in this tenant');
      else if (!['ACTIVE', 'PENDING_EXIT'].includes(employee.status)) error(rowNumber, 'employeeNo', 'INACTIVE_EMPLOYEE', 'Only active or pending-exit employees can receive an opening balance');
      if (!type) error(rowNumber, 'leaveTypeCode', 'UNKNOWN_LEAVE_TYPE', 'Active leave type code was not found in this tenant');
    });
    const fingerprintRows = normalized.map(({ employeeNo, leaveTypeCode, unit, amount }) => ({ employeeNo, leaveTypeCode, unit, amount }));
    const fingerprint = createHash('sha256').update(JSON.stringify(fingerprintRows)).digest('hex');
    const resolved = normalized.flatMap((row, index) => {
      const employee = byEmployeeNo.get(row.employeeNo), type = byTypeCode.get(row.leaveTypeCode);
      return employee && type ? [{ rowNumber: index + 1, employee, type, unit: row.unit, amount: row.amount }] : [];
    });
    return { errors, fingerprint, resolved };
  }
  async previewOpeningLeaveBalances(actor: ActorContext, input: LeaveBalanceImportPreviewInput) {
    this.hq(actor);
    return this.prisma.$transaction(async tx => {
      const result = await this.validateOpeningBalanceRows(tx, actor.tenantId, input);
      return { valid: result.errors.length === 0, rowCount: input.rows.length, fingerprint: result.fingerprint, errors: result.errors, rows: result.errors.length ? [] : result.resolved.map(row => ({ row: row.rowNumber, employeeNo: row.employee.employeeNo, employeeName: row.employee.fullName, leaveTypeCode: row.type.code, leaveTypeName: row.type.name, unit: row.unit, amount: row.amount })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async importOpeningLeaveBalances(actor: ActorContext, input: LeaveBalanceImportInput) {
    this.hq(actor);
    return this.prisma.$transaction(async tx => {
      const validation = await this.validateOpeningBalanceRows(tx, actor.tenantId, input);
      if (validation.errors.length) throw new BadRequestException({ message: 'Opening balance validation failed; no rows were imported', errors: validation.errors });
      if (validation.fingerprint !== input.fingerprint) throw new ConflictException('Import preview no longer matches the submitted rows; preview again');
      const keys = validation.resolved.map(row => `opening-import:${validation.fingerprint}:${row.rowNumber}`);
      const prior = await tx.leaveBalanceEntry.findMany({ where: { tenantId: actor.tenantId, idempotencyKey: { in: keys } }, select: { idempotencyKey: true, kind: true, unit: true, delta: true, sourceType: true } });
      if (prior.length) {
        const byKey = new Map(prior.map(row => [row.idempotencyKey, row]));
        const sameBatch = validation.resolved.every(row => {
          const entry = byKey.get(`opening-import:${validation.fingerprint}:${row.rowNumber}`);
          return entry?.kind === 'OPENING' && entry.unit === row.unit && entry.sourceType === 'INITIAL_BALANCE_IMPORT' && entry.delta.equals(row.amount);
        });
        if (!sameBatch) throw new ConflictException('Import batch was partially recorded or conflicts with existing ledger rows');
        return { importedRows: 0, alreadyImported: true, fingerprint: validation.fingerprint };
      }
      const employeeIds = [...new Set(validation.resolved.map(row => row.employee.id))].sort();
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Employee" WHERE "tenantId" = ${actor.tenantId}::uuid AND "id" IN (${Prisma.join(employeeIds.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY "id" FOR UPDATE`);
      const priorBalances = await tx.leaveBalanceEntry.findMany({ where: { tenantId: actor.tenantId, OR: validation.resolved.map(row => ({ employeeId: row.employee.id, leaveTypeId: row.type.id, unit: row.unit })) }, select: { id: true } });
      if (priorBalances.length) throw new ConflictException('Opening balance import only applies to employee/type/unit combinations with no existing ledger history');
      const batchId = randomUUID();
      await tx.leaveBalanceEntry.createMany({ data: validation.resolved.map(row => ({ tenantId: actor.tenantId, employeeId: row.employee.id, leaveTypeId: row.type.id, unit: row.unit, kind: 'OPENING' as const, delta: new Prisma.Decimal(row.amount), idempotencyKey: `opening-import:${validation.fingerprint}:${row.rowNumber}`, reason: `Initial balance import ${validation.fingerprint.slice(0, 12)}`, sourceType: 'INITIAL_BALANCE_IMPORT', sourceId: batchId, actorUserId: actor.userId })) });
      await this.audit(tx, actor, 'attendance.leave-balance.import', 'leave_balance_import', batchId, { rowCount: validation.resolved.length, fingerprint: validation.fingerprint });
      return { importedRows: validation.resolved.length, alreadyImported: false, fingerprint: validation.fingerprint };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async adjustLeaveBalance(actor: ActorContext, input: LeaveBalanceAdjustmentInput) {
    this.hq(actor);
    if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 99_999_999.9999 || Math.round(input.amount * 10_000) !== input.amount * 10_000) throw new BadRequestException('Balance adjustment must be between 0.0001 and 99999999.9999, in increments of 0.0001');
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: input.employeeId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } });
      if (!employee) throw new NotFoundException('Active employee not found');
      const type = await tx.leaveType.findFirst({ where: { tenantId: actor.tenantId, id: input.leaveTypeId }, select: { id: true } });
      if (!type) throw new NotFoundException('Leave type not found');
      await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${employee.id}::uuid AND "tenantId" = ${actor.tenantId}::uuid FOR UPDATE`;
      const prior = await tx.leaveBalanceEntry.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, idempotencyKey: input.idempotencyKey.toLowerCase() } });
      const delta = new Prisma.Decimal(input.direction === 'CREDIT' ? input.amount : -input.amount);
      if (prior) {
        if (prior.kind !== (input.direction === 'CREDIT' ? 'MANUAL_CREDIT' : 'MANUAL_DEBIT') || prior.unit !== input.unit || !prior.delta.equals(delta) || prior.reason !== input.reason.trim()) throw new ConflictException('Idempotency key has already been used for another balance adjustment');
        const balance = await tx.leaveBalanceEntry.aggregate({ where: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, unit: input.unit }, _sum: { delta: true } });
        return { entry: prior, balance: Number(balance._sum.delta ?? 0) };
      }
      if (input.direction === 'DEBIT') {
        const current = await tx.leaveBalanceEntry.aggregate({ where: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, unit: input.unit }, _sum: { delta: true } });
        if (Number(current._sum.delta ?? 0) < input.amount) throw new ConflictException('Manual debit cannot reduce the available balance below zero');
      }
      const entry = await tx.leaveBalanceEntry.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, unit: input.unit, kind: input.direction === 'CREDIT' ? 'MANUAL_CREDIT' : 'MANUAL_DEBIT', delta, idempotencyKey: input.idempotencyKey.toLowerCase(), reason: input.reason.trim(), sourceType: 'MANUAL_ADMIN', sourceId: employee.id, actorUserId: actor.userId } });
      await this.audit(tx, actor, 'attendance.leave-balance.adjust', 'leave_balance_entry', entry.id, { employeeId: employee.id, leaveTypeId: type.id, unit: input.unit, direction: input.direction, amount: input.amount, reason: input.reason.trim() });
      const balance = await tx.leaveBalanceEntry.aggregate({ where: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, unit: input.unit }, _sum: { delta: true } });
      return { entry, balance: Number(balance._sum.delta ?? 0) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async listContext(tx: Tx, actor: ActorContext, query: AttendanceListQuery, permission: string) {
    const paging = pagination(query), mine = booleanQuery(query.mine, 'mine');
    if (query.employeeId !== undefined && !isUUID(query.employeeId, '4')) throw new BadRequestException('employeeId must be a UUID');
    if (mine && query.employeeId && query.employeeId.toLowerCase() !== actor.employeeId?.toLowerCase()) throw new BadRequestException('mine cannot select another employee');
    const settings = await this.readSettings(tx, actor.tenantId);
    const employeeId = mine ? actor.employeeId : query.employeeId;
    const scope = await this.scopes.where(actor, permission);
    return { ...paging, timeZone: settings.timeZone, linked: !!actor.employeeId, empty: mine && !actor.employeeId, employee: { AND: [scope, ...(employeeId ? [{ id: employeeId }] : [])] } };
  }
  async punches(actor: ActorContext, query: PunchListQuery = {}) {
    return this.prisma.$transaction(async tx => {
      const context = await this.listContext(tx, actor, query, 'attendance.read');
      const { from, to } = dateRange(query.from, query.to, context.timeZone);
      const { page, pageSize, timeZone, linked } = context;
      if (context.empty) return { items: [], page, pageSize, total: 0, linked, timeZone };
      const where = { tenantId: actor.tenantId, employee: context.employee, occurredAt: { gte: from, lt: to } };
      const [items, total] = await Promise.all([tx.attendancePunch.findMany({ where, select: punchSelect, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], skip: context.skip, take: pageSize }), tx.attendancePunch.count({ where })]);
      return { items: items.map(publicPunch), page, pageSize, total, linked, timeZone };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async leaves(actor: ActorContext, query: AttendanceListQuery = {}) {
    return this.prisma.$transaction(async tx => {
      const context = await this.listContext(tx, actor, query, 'leave.read'), { page, pageSize, timeZone, linked } = context;
      if (context.empty) return { items: [], page, pageSize, total: 0, linked, timeZone };
      const where = { tenantId: actor.tenantId, employee: context.employee };
      const [items, total] = await Promise.all([tx.leaveRequest.findMany({ where, select: leaveSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: context.skip, take: pageSize }), tx.leaveRequest.count({ where })]);
      return { items: items.map(publicLeave), page, pageSize, total, linked, timeZone };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async corrections(actor: ActorContext, query: AttendanceListQuery = {}) {
    return this.prisma.$transaction(async tx => {
      const context = await this.listContext(tx, actor, query, 'attendance.read'), { page, pageSize, timeZone, linked } = context;
      if (context.empty) return { items: [], page, pageSize, total: 0, linked, timeZone };
      const where = { tenantId: actor.tenantId, employee: context.employee };
      const [items, total] = await Promise.all([tx.attendanceCorrection.findMany({ where, select: correctionSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: context.skip, take: pageSize }), tx.attendanceCorrection.count({ where })]);
      return { items: items.map(publicCorrection), page, pageSize, total, linked, timeZone };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async punch(actor: ActorContext, input: PunchInput) {
    const idempotencyKey = input.idempotencyKey.toLowerCase();
    const work = () => this.prisma.$transaction(async tx => {
      const employee = await this.selfEmployee(tx, actor);
      const prior = await tx.attendancePunch.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, idempotencyKey }, select: punchSelect });
      if (prior) { if (prior.type !== input.type) throw new ConflictException('Idempotency key was used for another punch type'); return publicPunch(prior); }
      const settings = await this.readSettings(tx, actor.tenantId), now = new Date();
      const day = businessDate(now, settings.timeZone), workDate = new Date(`${day}T00:00:00.000Z`);
      const range = dateRange(day, day, settings.timeZone);
      if (await tx.attendancePunch.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, type: input.type, OR: [{ workDate }, { workDate: null, occurredAt: { gte: range.from, lt: range.to } }] }, select: { id: true } })) throw new ConflictException('A punch already exists for this business date and type');
      const row = await tx.attendancePunch.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, type: input.type, idempotencyKey, occurredAt: now, recordedAt: now, workDate, businessTimeZone: settings.timeZone, source: 'SELF_SERVICE' }, select: punchSelect });
      await this.audit(tx, actor, 'attendance.punch', 'attendance_punch', row.id, { type: input.type, workDate, source: 'SELF_SERVICE' }); return publicPunch(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    try { return await work(); } catch (error) {
      if (['P2002', 'P2034'].includes((error as { code?: string }).code ?? '')) return work();
      throw error;
    }
  }
  async createLeave(actor: ActorContext, input: LeaveInput) {
    const startAt = parseTimestamp(input.startAt), endAt = parseTimestamp(input.endAt);
    if (endAt <= startAt) throw new BadRequestException('Leave end must follow its start');
    return this.prisma.$transaction(async tx => {
      const employee = await this.selfEmployee(tx, actor);
      const type = await tx.leaveType.findFirst({ where: { tenantId: actor.tenantId, id: input.leaveTypeId, active: true }, select: typeSelect });
      if (!type) throw new BadRequestException('An active tenant leave type is required');
      const policies = await tx.leavePolicyVersion.findMany({ where: { tenantId: actor.tenantId, leaveTypeId: type.id, status: 'PUBLISHED' }, include: { calendarVersion: { include: { holidays: { select: { date: true } } } } } });
      const companyZone = (await this.readSettings(tx, actor.tenantId)).timeZone;
      const leaveEndInclusive = new Date(endAt.getTime() - 1);
      let requestedStartDate = businessDate(startAt, companyZone), requestedEndDate = businessDate(leaveEndInclusive, companyZone);
      const policyRows = policies.map(row => ({ ...row, scopeId: row.scopeType === 'ORG_UNIT' ? row.orgUnitId : row.scopeType === 'POSITION' ? row.positionId : null, effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10), effectiveTo: row.effectiveTo?.toISOString().slice(0, 10) ?? null }));
      let policy = resolveLeavePolicy(policyRows, { orgUnitId: employee.orgUnitId, positionId: employee.positionId, date: requestedStartDate });
      for (let attempt = 0; attempt < 3; attempt++) {
        const startInCalendar = businessDate(startAt, policy.calendarVersion.timeZone), endInCalendar = businessDate(leaveEndInclusive, policy.calendarVersion.timeZone);
        const next = resolveLeavePolicy(policyRows, { orgUnitId: employee.orgUnitId, positionId: employee.positionId, date: startInCalendar });
        requestedStartDate = startInCalendar; requestedEndDate = endInCalendar;
        if (next.id === policy.id) break;
        policy = next;
        if (attempt === 2) throw new ConflictException('Leave policy changes around the requested local date; contact HR to review the policy dates');
      }
      if (policy.effectiveTo && requestedEndDate > policy.effectiveTo) throw new BadRequestException('Leave request crosses the end of its policy version; submit separate requests');
      const calendar = policy.calendarVersion;
      if (requestedStartDate < calendar.effectiveFrom.toISOString().slice(0, 10) || (calendar.effectiveTo && requestedEndDate > calendar.effectiveTo.toISOString().slice(0, 10))) throw new BadRequestException('Leave request is outside the selected calendar version');
      const now = new Date();
      if (startAt.getTime() - now.getTime() < policy.minimumNoticeMinutes * 60_000) throw new BadRequestException('Leave request does not meet the minimum notice period');
      const units = countRequestedLeaveUnits(startAt, endAt, requestedStartDate, requestedEndDate, calendar.timeZone, { unit: policy.unit, workWeekDays: calendar.workWeekDays, holidays: calendar.holidays.map(holiday => holiday.date.toISOString().slice(0, 10)), dayStart: calendar.dayStart, dayEnd: calendar.dayEnd, breakStart: calendar.breakStart, breakEnd: calendar.breakEnd });
      if (units <= 0) throw new BadRequestException('The selected period contains no working leave units');
      if (policy.maximumConsecutiveUnits && units > Number(policy.maximumConsecutiveUnits)) throw new BadRequestException('Leave request exceeds the maximum consecutive units');
      const overlapping = await tx.leaveRequest.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, status: { in: ['PENDING', 'APPROVED'] }, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { id: true, policyVersion: { select: { allowOverlap: true } } } });
      if (overlapping && (!policy.allowOverlap || !overlapping.policyVersion?.allowOverlap)) throw new ConflictException('Leave request overlaps another pending or approved request');
      const row = await tx.leaveRequest.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, leaveTypeNameSnapshot: type.name, policyVersionId: policy.id, calendarVersionId: calendar.id, leaveUnit: policy.unit, leaveUnits: new Prisma.Decimal(units), startAt, endAt, reason: input.reason.trim() }, select: leaveSelect });
      if (policy.requireSufficientBalance) {
        await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${employee.id}::uuid AND "tenantId" = ${actor.tenantId}::uuid FOR UPDATE`;
        const balance = await tx.leaveBalanceEntry.aggregate({ where: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, unit: policy.unit }, _sum: { delta: true } });
        if (Number(balance._sum.delta ?? 0) < units) throw new ConflictException('Insufficient leave balance');
        await tx.leaveBalanceEntry.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, leaveTypeId: type.id, unit: policy.unit, requestId: row.id, policyVersionId: policy.id, kind: 'RESERVATION', delta: new Prisma.Decimal(-units), idempotencyKey: `leave:${row.id}:reserve`, sourceType: 'LEAVE_REQUEST', sourceId: row.id, actorUserId: actor.userId } });
      }
      const workflow = await this.workflows.startInTransaction(tx, actor, 'LEAVE_REQUEST', row.id);
      const result = await tx.leaveRequest.update({ where: { id: row.id }, data: { workflowId: workflow.id }, select: leaveSelect });
      await this.audit(tx, actor, 'leave.create', 'leave_request', row.id, { workflowId: workflow.id }); return publicLeave(result);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async createCorrection(actor: ActorContext, input: CorrectionInput) {
    const requestedAt = parseTimestamp(input.requestedAt);
    return this.prisma.$transaction(async tx => {
      const employee = await this.selfEmployee(tx, actor), settings = await this.readSettings(tx, actor.tenantId);
      validateRequestedCorrection(input.workDate, requestedAt, settings.timeZone);
      const workDate = new Date(`${input.workDate}T00:00:00.000Z`);
      const range = dateRange(input.workDate, input.workDate, settings.timeZone);
      if (await tx.attendancePunch.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, type: input.punchType, OR: [{ workDate }, { workDate: null, occurredAt: { gte: range.from, lt: range.to } }] }, select: { id: true } })) throw new ConflictException('A punch already exists for this date and type');
      if (await tx.attendanceCorrection.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, workDate, punchType: input.punchType, status: 'PENDING' }, select: { id: true } })) throw new ConflictException('A correction is already pending for this date and type');
      const row = await tx.attendanceCorrection.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, workDate, punchType: input.punchType, requestedAt, businessTimeZone: settings.timeZone, reason: input.reason.trim() }, select: correctionSelect });
      const workflow = await this.workflows.startInTransaction(tx, actor, 'ATTENDANCE_CORRECTION', row.id);
      const result = await tx.attendanceCorrection.update({ where: { id: row.id }, data: { workflowId: workflow.id }, select: correctionSelect });
      await this.audit(tx, actor, 'attendance.correction.create', 'attendance_correction', row.id, { workflowId: workflow.id }); return publicCorrection(result);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async withdrawLeave(actor: ActorContext, id: string) {
    return this.prisma.$transaction(async tx => {
      const employee = await this.selfEmployee(tx, actor);
      const row = await tx.leaveRequest.findFirst({ where: { tenantId: actor.tenantId, id, employeeId: employee.id }, select: leaveSelect });
      if (!row) throw new NotFoundException('Leave request not found');
      if (row.status !== 'PENDING' || !row.workflowId) throw new ConflictException('Leave request is not awaiting approval');
      await this.workflows.withdrawInTransaction(tx, actor, 'LEAVE_REQUEST', id, row.workflowId);
      const claimed = await tx.leaveRequest.updateMany({ where: { tenantId: actor.tenantId, id, employeeId: employee.id, status: 'PENDING', workflowId: row.workflowId }, data: { status: 'WITHDRAWN' } });
      if (!claimed.count) throw new ConflictException('Leave request changed concurrently');
      const reservation = await tx.leaveBalanceEntry.findFirst({ where: { tenantId: actor.tenantId, requestId: id, kind: 'RESERVATION' }, select: { delta: true } });
      if (reservation) await tx.leaveBalanceEntry.create({ data: { tenantId: actor.tenantId, employeeId: row.employeeId, leaveTypeId: row.leaveTypeId, unit: row.leaveUnit ?? 'WORKDAY', requestId: id, policyVersionId: row.policyVersionId, kind: 'RELEASE', delta: reservation.delta.abs(), idempotencyKey: `leave:${id}:withdraw-release`, sourceType: 'LEAVE_WITHDRAWAL', sourceId: id, actorUserId: actor.userId } });
      return publicLeave({ ...row, status: 'WITHDRAWN' });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async withdrawCorrection(actor: ActorContext, id: string) {
    return this.prisma.$transaction(async tx => {
      const employee = await this.selfEmployee(tx, actor);
      const row = await tx.attendanceCorrection.findFirst({ where: { tenantId: actor.tenantId, id, employeeId: employee.id }, select: correctionSelect });
      if (!row) throw new NotFoundException('Correction request not found');
      if (row.status !== 'PENDING' || !row.workflowId) throw new ConflictException('Correction is not awaiting approval');
      await this.workflows.withdrawInTransaction(tx, actor, 'ATTENDANCE_CORRECTION', id, row.workflowId);
      const claimed = await tx.attendanceCorrection.updateMany({ where: { tenantId: actor.tenantId, id, employeeId: employee.id, status: 'PENDING', workflowId: row.workflowId }, data: { status: 'WITHDRAWN' } });
      if (!claimed.count) throw new ConflictException('Correction changed concurrently');
      return publicCorrection({ ...row, status: 'WITHDRAWN' });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

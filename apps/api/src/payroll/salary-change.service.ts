import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EmployeeStatus, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { WorkflowService } from '../workflows/workflow.service';
import type { components } from '@northstar/contracts';
import type { SalaryChangeEmployeeQuery, SalaryChangeInput, SalaryChangeQuery, SalaryChangeWithdrawInput } from './salary-change.dto';

const permission = 'payroll.salary_change';
const currentEmployment = [EmployeeStatus.ACTIVE, EmployeeStatus.PENDING_EXIT];
const employeeSelect = { id: true, employeeNo: true, fullName: true } as const;
const requestSelect = {
  id: true, employee: { select: employeeSelect }, requesterUserId: true, oldAmount: true,
  newAmount: true, currency: true, effectiveOn: true, reason: true, status: true,
  workflowId: true, version: true, createdAt: true,
} as const;
type EmployeeOption = Prisma.EmployeeGetPayload<{ select: typeof employeeSelect }>;
type SalaryRequest = Prisma.SalaryChangeGetPayload<{ select: typeof requestSelect }>;
type PublicSalaryChange = components['schemas']['SalaryChange'];
type PublicSalaryChangePage = components['schemas']['SalaryChangePage'];

const employeeOption = ({ id, employeeNo, fullName }: EmployeeOption) => ({ id, employeeNo, fullName });
function publicRequest(row: SalaryRequest): PublicSalaryChange {
  return {
    id: row.id, employee: employeeOption(row.employee), requesterUserId: row.requesterUserId,
    oldAmount: row.oldAmount.toFixed(2), newAmount: row.newAmount.toFixed(2), currency: row.currency,
    effectiveOn: row.effectiveOn.toISOString().slice(0, 10), reason: row.reason, status: row.status,
    workflowId: row.workflowId, version: row.version, createdAt: row.createdAt.toISOString(),
  };
}

function pagination(query: SalaryChangeQuery) {
  const integer = (value: unknown, fallback: number) => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  const page = integer(query.page, 1), pageSize = integer(query.pageSize, 20), skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
  return { page, pageSize, skip };
}

function amount(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value) || value.trim() !== value) {
    throw new BadRequestException('Salary amounts must be nonnegative decimal strings with up to 12 whole and 2 fractional digits');
  }
  return new Prisma.Decimal(value);
}

@Injectable()
export class SalaryChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopes: EmployeeScopeService,
    private readonly workflows: WorkflowService,
  ) {}

  private employeeScope(actor: ActorContext) {
    if (!rolesForPermission(actor.roles, permission).length) throw new ForbiddenException(`${permission} is required`);
    return this.scopes.where(actor, permission);
  }

  async list(actor: ActorContext, query: SalaryChangeQuery): Promise<PublicSalaryChangePage> {
    const employee = await this.employeeScope(actor);
    const { page, pageSize, skip } = pagination(query);
    const where = { tenantId: actor.tenantId, employee, employeeId: query.employeeId, status: query.status };
    return this.prisma.$transaction(async tx => {
      const [items, total] = await Promise.all([
        tx.salaryChange.findMany({ where, select: requestSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
        tx.salaryChange.count({ where }),
      ]);
      return { items: items.map(publicRequest), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async employeeOptions(actor: ActorContext, query: SalaryChangeEmployeeQuery): Promise<components['schemas']['SalaryChangeEmployee'][]> {
    const scope = await this.employeeScope(actor);
    const search = query.search?.trim();
    const rows = await this.prisma.$transaction(tx => tx.employee.findMany({
      where: {
        AND: [scope, { status: { in: currentEmployment }, ...(search ? { OR: [
          { employeeNo: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } },
        ] } : {}) }],
      },
      select: employeeSelect, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: 20,
    }));
    return rows.map(employeeOption);
  }

  async create(actor: ActorContext, input: SalaryChangeInput): Promise<PublicSalaryChange> {
    const scope = await this.employeeScope(actor);
    const oldAmount = amount(input.oldAmount), newAmount = amount(input.newAmount);
    const { currency } = input;
    if (typeof currency !== 'string' || currency.length !== 3 || !/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Currency must be a three-letter uppercase code');
    const effectiveOn = new Date(`${input.effectiveOn}T00:00:00.000Z`);
    if (typeof input.effectiveOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveOn) || !Number.isFinite(effectiveOn.getTime()) || effectiveOn.toISOString().slice(0, 10) !== input.effectiveOn || input.effectiveOn.startsWith('0000')) throw new BadRequestException('Invalid effective date');
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (!reason) throw new BadRequestException('Reason is required');

    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { AND: [scope, { id: input.employeeId, status: { in: currentEmployment } }] }, select: { id: true } });
      if (!employee) throw new NotFoundException('Employee not found');
      const request = await tx.salaryChange.create({
        data: { tenantId: actor.tenantId, employeeId: employee.id, requesterUserId: actor.userId, oldAmount, newAmount, currency, effectiveOn, reason },
        select: { id: true },
      });
      const workflow = await this.workflows.startInTransaction(tx, actor, 'SALARY_CHANGE', request.id);
      const linked = await tx.salaryChange.update({
        where: { tenantId_id: { id: request.id, tenantId: actor.tenantId } }, data: { workflowId: workflow.id }, select: requestSelect,
      });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'salary_change.create', resourceType: 'salary_change', resourceId: request.id, summary: 'Submitted salary change request' } });
      return publicRequest(linked);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw new ConflictException('Salary change request changed concurrently');
      throw error;
    });
  }

  async withdraw(actor: ActorContext, id: string, input: SalaryChangeWithdrawInput): Promise<PublicSalaryChange> {
    const employee = await this.employeeScope(actor);
    return this.prisma.$transaction(async tx => {
      const where = { id, tenantId: actor.tenantId, requesterUserId: actor.userId, employee };
      const row = await tx.salaryChange.findFirst({ where, select: requestSelect });
      if (!row) throw new NotFoundException('Salary change request not found');
      if (row.status !== 'PENDING' || !row.workflowId || row.version !== input.expectedVersion) throw new ConflictException('Salary change request is no longer pending at this version');
      await this.workflows.withdrawInTransaction(tx, actor, 'SALARY_CHANGE', id, row.workflowId);
      const claimed = await tx.salaryChange.updateMany({
        where: { ...where, status: 'PENDING', workflowId: row.workflowId, version: input.expectedVersion },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
      if (!claimed.count) throw new ConflictException('Salary change request changed concurrently');
      return publicRequest({ ...row, status: 'CANCELLED', version: row.version + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw new ConflictException('Salary change request changed concurrently');
      throw error;
    });
  }
}

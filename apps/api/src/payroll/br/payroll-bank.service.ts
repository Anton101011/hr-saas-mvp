import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../../auth/auth.types';
import { rolesForPermission } from '../../platform/authorization-policy';
import { pagination } from '../../platform/list-query';
import { PrismaService } from '../../prisma.service';
import { isValidCnpj, isValidCpf, normalizeDocument } from '../../attendance/br-documents';
import { ITAU_BANK, ITAU_OCCURRENCES, buildItauRemittance, parseItauReturn, type ItauForm, type ItauLot, type ItauPayment, type ItauReturnStatus, type ItauStatementHistory, type PayeeAccountType, type PixKeyType } from './cnab-itau';
import { BankAccountImportInput, BankAccountInput, BankConfigInput, BankFileInput, BankFileListQuery, BankFileVersionInput, BankPaymentListQuery, BankReturnInput } from './payroll-bank.dto';

type Tx = Prisma.TransactionClient;
type BankPaymentStatus = 'GENERATED' | 'SCHEDULED' | 'PAID' | 'REJECTED' | 'RETURNED' | 'CANCELLED';
type Permission = 'payroll.import' | 'payroll.publish';
/** Payslip batches created by the Brazilian payroll (monthly/13th runs, vacation receipts, terminations). */
const BR_SOURCES = ['payroll-run:', 'vacation:', 'termination:'];
const BANK_TIME_ZONE = 'America/Sao_Paulo';
/** A bank account changed this recently is flagged when a payment file uses it (account-takeover fraud check). */
const RECENT_CHANGE_DAYS = 7;
const CHUNK = 1000;

export interface CleanAccount {
  method: 'ACCOUNT' | 'PIX';
  bankCode: string | null; ispb: string | null; branch: string | null; account: string | null; accountDigit: string | null;
  accountType: PayeeAccountType | null; pixKeyType: PixKeyType | null; pixKey: string | null;
}

const dayOf = (value: Date): string => value.toISOString().slice(0, 10);
const dateOnly = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
const toCents = (value: Prisma.Decimal | string | number): number => Math.round(Number(value) * 100);
const money = (centavos: number): string => (centavos / 100).toFixed(2);
const plusDays = (day: string, count: number): string => dayOf(new Date(dateOnly(day).getTime() + count * 86_400_000));
const pad = (value: number, length: number): string => String(value).padStart(length, '0');

/** Local date and time at the bank (Brasília time). */
export function bankClock(at: Date): { day: string; ddmmyyyy: string; hhmmss: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: BANK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, ddmmyyyy: `${parts.day}${parts.month}${parts.year}`, hhmmss: `${parts.hour}${parts.minute}${parts.second}` };
}

/**
 * The n-th business day (Monday to Saturday, art. 459 §1 CLT as read by IN SRT 1/1989) of the month after period.
 * Holidays are not skipped, so the date can only come out earlier than the legal one: the warning errs on the safe side.
 */
export function fifthBusinessDay(period: string, n = 5): string {
  const [year, month] = period.split('-').map(Number);
  let day = dayOf(new Date(Date.UTC(year, month, 1))), count = 0;
  for (;;) {
    if (dateOnly(day).getUTCDay() !== 0 && ++count === n) return day;
    day = plusDays(day, 1);
  }
}

/** Masks an account or key for lists and audit: only the last characters stay readable. */
export function maskTail(value: string | null, keep = 3): string | null {
  if (!value) return null;
  return value.length <= keep ? '*'.repeat(value.length) : `${'*'.repeat(Math.min(6, value.length - keep))}${value.slice(-keep)}`;
}

/**
 * Validates and normalizes where the salary goes. The salary must reach an account of the employee (art. 464 CLT),
 * so a CPF PIX key must be the employee's own CPF; the bank checks the account holder against the CPF in the file.
 */
export function cleanBankAccount(input: BankAccountInput, employeeCpf: string | null): CleanAccount {
  const none = { bankCode: null, ispb: null, branch: null, account: null, accountDigit: null, accountType: null, pixKeyType: null, pixKey: null };
  if (input.method === 'PIX') {
    const type = input.pixKeyType, key = (input.pixKey ?? '').trim();
    if (!type || !key) throw new Error('PIX needs the key type and the key');
    let clean = key;
    if (type === 'PHONE') { clean = key.replace(/[\s()-]/g, ''); if (!/^\+55\d{11}$/.test(clean)) throw new Error('Phone key must be +55, area code and the 9-digit mobile number'); }
    if (type === 'EMAIL') { clean = key.toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 77) throw new Error('Invalid e-mail key'); }
    if (type === 'CPF_CNPJ') {
      clean = normalizeDocument(key);
      if (!isValidCpf(clean)) throw new Error(isValidCnpj(clean) ? 'Salary cannot go to a CNPJ key; use a key of the employee' : 'Invalid CPF key');
      if (employeeCpf && clean !== employeeCpf) throw new Error('The CPF key is not the employee\'s CPF');
    }
    if (type === 'RANDOM') { clean = key.toLowerCase(); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(clean)) throw new Error('Random key must be the 36-character UUID'); }
    return { method: 'PIX', ...none, pixKeyType: type, pixKey: clean };
  }
  const bankCode = input.bankCode ?? null, branch = input.branch ?? null, account = input.account ?? null, type = input.accountType ?? null;
  const digit = input.accountDigit ? input.accountDigit.toUpperCase() : null;
  if (!bankCode || !branch || !account || !type) throw new Error('Bank account needs bank, branch, account and account type');
  if (bankCode === '000') throw new Error('Invalid bank code');
  if (bankCode === ITAU_BANK) {
    if (!/^\d{4}$/.test(branch)) throw new Error('Itaú branch has 4 digits');
    if (!/^\d{1,5}$/.test(account)) throw new Error('Itaú account has up to 5 digits plus its check digit');
    if (!digit || !/^\d$/.test(digit)) throw new Error('Itaú account check digit is one digit');
    if (type === 'PAYMENT') throw new Error('An Itaú account is a checking or savings account');
  } else if (type === 'PAYMENT') {
    if (`${account}${digit ?? ''}`.length > 20) throw new Error('Payment account has at most 20 digits');
    if (digit && !/^\d+$/.test(digit)) throw new Error('Payment account check digit must be numeric');
    if (!input.ispb) throw new Error('A payment account (conta pagamento) needs the ISPB of its institution');
  } else {
    if (account.length > 12) throw new Error('Account has at most 12 digits');
    if (!digit) throw new Error('Account check digit is required');
  }
  return { method: 'ACCOUNT', ...none, bankCode, ispb: input.ispb ?? null, branch, account, accountDigit: digit, accountType: type };
}

const publicAccount = (row: { method: string; bankCode: string | null; ispb: string | null; branch: string | null; account: string | null; accountDigit: string | null; accountType: string | null; pixKeyType: string | null; pixKey: string | null; version: number; changedAt: Date }) => ({
  method: row.method, bankCode: row.bankCode, ispb: row.ispb, branch: row.branch, account: row.account, accountDigit: row.accountDigit, accountType: row.accountType,
  pixKeyType: row.pixKeyType, pixKey: row.pixKey, version: row.version, changedAt: row.changedAt.toISOString(),
});
/** What a payment row keeps about the payee: enough to recognize the account, not to reuse it. */
const payeeSnapshot = (row: CleanAccount) => row.method === 'PIX'
  ? { method: 'PIX', pixKeyType: row.pixKeyType, pixKey: row.pixKeyType === 'CPF_CNPJ' ? maskTail(row.pixKey, 2) : maskTail(row.pixKey, 4) }
  : { method: 'ACCOUNT', bankCode: row.bankCode, branch: row.branch, account: maskTail(row.account), accountType: row.accountType };

@Injectable()
export class PayrollBankService {
  constructor(private readonly prisma: PrismaService) {}

  private tenantWide(actor: ActorContext, permission: Permission): void {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private audit(tx: Tx, actor: ActorContext, action: string, resourceType: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId: id, summary: JSON.stringify(summary) } });
  }
  private async employeeWithCpf(tx: Tx | PrismaService, tenantId: string, employeeId: string) {
    const row = await tx.employee.findFirst({ where: { tenantId, id: employeeId }, select: { id: true, employeeNo: true, fullName: true, timeProfile: { select: { documentNumber: true } } } });
    if (!row) throw new NotFoundException('Employee not found');
    return { ...row, cpf: row.timeProfile?.documentNumber ? normalizeDocument(row.timeProfile.documentNumber) : null };
  }
  private clean(input: BankAccountInput, cpf: string | null): CleanAccount {
    try { return cleanBankAccount(input, cpf); } catch (error) { throw new BadRequestException((error as Error).message); }
  }
  /** Payments not yet settled that still carry the previous account (the bank already has the file, or may have). */
  private openPayments(tx: Tx | PrismaService, tenantId: string, employeeId: string): Promise<number> {
    return tx.payrollBankPayment.count({ where: { tenantId, employeeId, status: { in: ['GENERATED', 'SCHEDULED'] } } });
  }

  // ---------- employee bank accounts ----------
  async bankAccount(actor: ActorContext, employeeId: string) {
    this.tenantWide(actor, 'payroll.import');
    const employee = await this.employeeWithCpf(this.prisma, actor.tenantId, employeeId);
    const row = await this.prisma.employeeBankAccount.findFirst({ where: { tenantId: actor.tenantId, employeeId } });
    return { employeeId, cpf: maskTail(employee.cpf, 2), account: row ? publicAccount(row) : null, openPayments: await this.openPayments(this.prisma, actor.tenantId, employeeId) };
  }

  async saveBankAccount(actor: ActorContext, employeeId: string, input: BankAccountInput) {
    this.tenantWide(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => {
      const employee = await this.employeeWithCpf(tx, actor.tenantId, employeeId);
      const data = this.clean(input, employee.cpf);
      const existing = await tx.employeeBankAccount.findFirst({ where: { tenantId: actor.tenantId, employeeId } });
      if (existing && input.expectedVersion !== undefined && input.expectedVersion !== existing.version) throw new ConflictException('Bank account changed; refresh and retry');
      const row = existing
        ? await tx.employeeBankAccount.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 }, changedAt: new Date(), changedByUserId: actor.userId } })
        : await tx.employeeBankAccount.create({ data: { tenantId: actor.tenantId, employeeId, ...data, changedByUserId: actor.userId } });
      await this.audit(tx, actor, 'payroll.bank_account.save', 'employee_bank_account', row.id, { employeeId, before: existing ? payeeSnapshot(existing as CleanAccount) : null, after: payeeSnapshot(data) });
      return { employeeId, cpf: maskTail(employee.cpf, 2), account: publicAccount(row), openPayments: await this.openPayments(tx, actor.tenantId, employeeId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** Go-live load of bank accounts: every row is checked first, nothing is written if any row fails. */
  async importBankAccounts(actor: ActorContext, input: BankAccountImportInput) {
    this.tenantWide(actor, 'payroll.import');
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, employeeNo: { in: input.rows.map(row => row.employeeNo) } }, select: { id: true, employeeNo: true, timeProfile: { select: { documentNumber: true } } } });
    const byNo = new Map(employees.map(row => [row.employeeNo, { id: row.id, cpf: row.timeProfile?.documentNumber ? normalizeDocument(row.timeProfile.documentNumber) : null }]));
    const errors: { row: number; employeeNo: string; error: string }[] = [], seen = new Set<string>(), clean: { employeeId: string; data: CleanAccount }[] = [];
    input.rows.forEach((row, index) => {
      const n = index + 1, employee = byNo.get(row.employeeNo);
      if (!employee) { errors.push({ row: n, employeeNo: row.employeeNo, error: 'Unknown employee number' }); return; }
      if (seen.has(row.employeeNo)) errors.push({ row: n, employeeNo: row.employeeNo, error: 'Employee listed twice' });
      seen.add(row.employeeNo);
      try { clean.push({ employeeId: employee.id, data: cleanBankAccount(row, employee.cpf) }); } catch (error) { errors.push({ row: n, employeeNo: row.employeeNo, error: (error as Error).message }); }
    });
    if (errors.length || input.dryRun) return { valid: errors.length === 0, dryRun: !!input.dryRun, rows: input.rows.length, saved: 0, errors };
    await this.prisma.$transaction(async tx => {
      const existing = new Set((await tx.employeeBankAccount.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: clean.map(row => row.employeeId) } }, select: { employeeId: true } })).map(row => row.employeeId));
      const at = new Date();
      const fresh = clean.filter(row => !existing.has(row.employeeId));
      for (let i = 0; i < fresh.length; i += CHUNK) await tx.employeeBankAccount.createMany({ data: fresh.slice(i, i + CHUNK).map(row => ({ tenantId: actor.tenantId, employeeId: row.employeeId, ...row.data, changedAt: at, changedByUserId: actor.userId })) });
      for (const row of clean.filter(item => existing.has(item.employeeId))) {
        await tx.employeeBankAccount.update({ where: { tenantId_employeeId: { tenantId: actor.tenantId, employeeId: row.employeeId } }, data: { ...row.data, version: { increment: 1 }, changedAt: at, changedByUserId: actor.userId } });
      }
      await this.audit(tx, actor, 'payroll.bank_account.import', 'employee_bank_account', actor.tenantId, { rows: clean.length, created: fresh.length, updated: clean.length - fresh.length });
    }, { timeout: 300_000 });
    return { valid: true, dryRun: false, rows: input.rows.length, saved: clean.length, errors: [] };
  }

  // ---------- company debit account ----------
  private publicConfig(row: { companyDocument: string; companyName: string; branch: string; account: string; accountDigit: string; street: string | null; addressNumber: string | null; complement: string | null; city: string | null; zip: string | null; state: string | null; itauPaymentType: string; tedPaymentType: string; pixPaymentType: string; otherBanksVia: string; statementHistory: boolean; lastSequence: number; version: number }) {
    return { bankCode: ITAU_BANK, companyDocument: row.companyDocument, companyName: row.companyName, branch: row.branch, account: row.account, accountDigit: row.accountDigit, street: row.street, addressNumber: row.addressNumber, complement: row.complement, city: row.city, zip: row.zip, state: row.state, itauPaymentType: row.itauPaymentType, tedPaymentType: row.tedPaymentType, pixPaymentType: row.pixPaymentType, otherBanksVia: row.otherBanksVia, statementHistory: row.statementHistory, lastSequence: row.lastSequence, version: row.version };
  }
  async config(actor: ActorContext) {
    this.tenantWide(actor, 'payroll.publish');
    const row = await this.prisma.payrollBankConfig.findFirst({ where: { tenantId: actor.tenantId, bankCode: ITAU_BANK } });
    return row ? this.publicConfig(row) : null;
  }
  async saveConfig(actor: ActorContext, input: BankConfigInput) {
    this.tenantWide(actor, 'payroll.publish');
    const companyDocument = normalizeDocument(input.companyDocument);
    if (!(companyDocument.length === 14 ? isValidCnpj(companyDocument) && /^\d+$/.test(companyDocument) : isValidCpf(companyDocument))) throw new BadRequestException('Company CNPJ/CPF is invalid (the SISPAG field is numeric, so an alphanumeric CNPJ cannot be used)');
    const trim = (value: string | null | undefined): string | null => value?.trim() || null;
    const data = { companyDocument, companyName: input.companyName.trim(), branch: input.branch, account: input.account, accountDigit: input.accountDigit, street: trim(input.street), addressNumber: trim(input.addressNumber), complement: trim(input.complement), city: trim(input.city), zip: trim(input.zip), state: trim(input.state)?.toUpperCase() ?? null, itauPaymentType: input.itauPaymentType, tedPaymentType: input.tedPaymentType, pixPaymentType: input.pixPaymentType, otherBanksVia: input.otherBanksVia, statementHistory: input.statementHistory };
    if (!data.companyName) throw new BadRequestException('Company name is required');
    return this.prisma.$transaction(async tx => {
      const existing = await tx.payrollBankConfig.findFirst({ where: { tenantId: actor.tenantId, bankCode: ITAU_BANK } });
      if (existing && input.expectedVersion !== undefined && input.expectedVersion !== existing.version) throw new ConflictException('Bank settings changed; refresh and retry');
      const row = existing
        ? await tx.payrollBankConfig.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
        : await tx.payrollBankConfig.create({ data: { tenantId: actor.tenantId, bankCode: ITAU_BANK, ...data } });
      await this.audit(tx, actor, 'payroll.bank_config.save', 'payroll_bank_config', row.id, { branch: data.branch, account: maskTail(data.account), otherBanksVia: data.otherBanksVia, types: [data.itauPaymentType, data.tedPaymentType, data.pixPaymentType] });
      return this.publicConfig(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---------- payable batches ----------
  /** Approved Brazilian payslip batches with what is still to be sent to the bank. */
  async batches(actor: ActorContext) {
    this.tenantWide(actor, 'payroll.publish');
    const rows = await this.prisma.payrollBatch.findMany({ where: { tenantId: actor.tenantId, currency: 'BRL', status: { in: ['IMPORTED', 'PUBLISHED'] }, OR: BR_SOURCES.map(prefix => ({ sourceFileKey: { startsWith: prefix } })) }, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, period: true, status: true, createdAt: true } });
    const ids = rows.map(row => row.id);
    const [payslips, payments] = await Promise.all([
      this.prisma.payslip.groupBy({ by: ['batchId'], where: { tenantId: actor.tenantId, batchId: { in: ids }, netAmount: { gt: 0 } }, _count: { _all: true }, _sum: { netAmount: true } }),
      this.prisma.payrollBankPayment.groupBy({ by: ['batchId', 'status'], where: { tenantId: actor.tenantId, batchId: { in: ids }, live: true }, _count: { _all: true } }),
    ]);
    return rows.map(row => {
      const own = payslips.find(item => item.batchId === row.id), mine = payments.filter(item => item.batchId === row.id);
      const queued = mine.reduce((sum, item) => sum + item._count._all, 0), paid = mine.find(item => item.status === 'PAID')?._count._all ?? 0;
      return { id: row.id, period: row.period, status: row.status, createdAt: row.createdAt.toISOString(), payslips: own?._count._all ?? 0, total: (own?._sum.netAmount ?? new Prisma.Decimal(0)).toFixed(2), queued, paid, pending: (own?._count._all ?? 0) - queued };
    });
  }

  // ---------- remittance ----------
  /** Legal payment deadline per batch, for the warning: art. 459 (monthly), Lei 4.749 (13th), art. 145 (vacation), art. 477 §6 (termination). */
  private async deadlines(tx: Tx | PrismaService, tenantId: string, batches: { id: string; period: string; sourceFileKey: string | null }[]): Promise<Map<string, { deadline: string; history: ItauStatementHistory }>> {
    const key = (prefix: string) => batches.filter(row => row.sourceFileKey?.startsWith(prefix)).map(row => row.sourceFileKey!.slice(prefix.length));
    const [runs, vacations, terminations] = await Promise.all([
      tx.payrollRun.findMany({ where: { tenantId, id: { in: key('payroll-run:') } }, select: { id: true, kind: true, period: true } }),
      tx.vacationGrant.findMany({ where: { tenantId, id: { in: key('vacation:') } }, select: { id: true, paymentDate: true } }),
      tx.payrollTermination.findMany({ where: { tenantId, id: { in: key('termination:') } }, select: { id: true, paymentDeadline: true } }),
    ]);
    const result = new Map<string, { deadline: string; history: ItauStatementHistory }>();
    for (const batch of batches) {
      const [prefix, id] = [BR_SOURCES.find(item => batch.sourceFileKey?.startsWith(item))!, batch.sourceFileKey!.split(':')[1]];
      if (prefix === 'payroll-run:') {
        const run = runs.find(item => item.id === id);
        if (!run) continue;
        const year = run.period.slice(0, 4);
        result.set(batch.id, run.kind === 'MONTHLY' ? { deadline: fifthBusinessDay(run.period), history: 'HP01' } : { deadline: run.kind === 'THIRTEENTH_FIRST' ? `${year}-11-30` : `${year}-12-20`, history: 'HP03' });
      } else if (prefix === 'vacation:') {
        const grant = vacations.find(item => item.id === id);
        if (grant) result.set(batch.id, { deadline: dayOf(grant.paymentDate), history: 'HP02' });
      } else {
        const termination = terminations.find(item => item.id === id);
        if (termination) result.set(batch.id, { deadline: dayOf(termination.paymentDeadline), history: 'HP07' });
      }
    }
    return result;
  }

  /**
   * Builds the Itaú remittance for the net pay of the given batches. Itaú accounts are credited directly (forma 01/05),
   * other banks by TED (41) or by PIX with the account data; PIX keys go in a PIX file of their own (manual 2.2).
   * Payslips already in a live payment are left out, so a payslip is never sent twice.
   */
  async generate(actor: ActorContext, input: BankFileInput) {
    this.tenantWide(actor, 'payroll.publish');
    const config = await this.prisma.payrollBankConfig.findFirst({ where: { tenantId: actor.tenantId, bankCode: ITAU_BANK } });
    if (!config) throw new ConflictException('Set up the Itaú debit account first');
    const now = new Date(), clock = bankClock(now), paymentDate = input.paymentDate;
    if (dayOf(dateOnly(paymentDate)) !== paymentDate) throw new BadRequestException('paymentDate is not a valid date');
    if (paymentDate < clock.day) throw new BadRequestException('The payment date is in the past');
    if (paymentDate > plusDays(clock.day, 360)) throw new BadRequestException('The payment date is more than 360 days ahead');
    if ([0, 6].includes(dateOnly(paymentDate).getUTCDay())) throw new BadRequestException('Banks do not process payments on weekends; pick a business day');
    const ids = [...new Set(input.batchIds)];
    const batches = await this.prisma.payrollBatch.findMany({ where: { tenantId: actor.tenantId, id: { in: ids } }, select: { id: true, period: true, status: true, currency: true, sourceFileKey: true } });
    if (batches.length !== ids.length) throw new NotFoundException('Payslip batch not found');
    const unpayable = batches.find(row => row.currency !== 'BRL' || !['IMPORTED', 'PUBLISHED'].includes(row.status) || !BR_SOURCES.some(prefix => row.sourceFileKey?.startsWith(prefix)));
    if (unpayable) throw new ConflictException(`Batch ${unpayable.period} is not an approved Brazilian payroll batch`);
    const deadlines = await this.deadlines(this.prisma, actor.tenantId, batches);

    const payslips = await this.prisma.payslip.findMany({
      where: { tenantId: actor.tenantId, batchId: { in: ids } },
      select: { id: true, batchId: true, employeeId: true, netAmount: true, employee: { select: { employeeNo: true, fullName: true, bankAccount: true, timeProfile: { select: { documentNumber: true } } } } },
      orderBy: [{ employeeNoSnapshot: 'asc' }, { id: 'asc' }],
    });
    const queued = new Set((await this.prisma.payrollBankPayment.findMany({ where: { tenantId: actor.tenantId, live: true, payslipId: { in: payslips.map(row => row.id) } }, select: { payslipId: true } })).map(row => row.payslipId));
    type Planned = { payslipId: string; batchId: string; employeeId: string; employeeNo: string; payment: Omit<ItauPayment, 'ref'>; form: ItauForm; account: CleanAccount };
    const planned: Planned[] = [], noAccount: { employeeNo: string; fullName: string; amount: string }[] = [], invalid: { employeeNo: string; error: string }[] = [], recent: string[] = [];
    let zeroNet = 0, alreadyQueued = 0;
    const recentSince = new Date(now.getTime() - RECENT_CHANGE_DAYS * 86_400_000);
    for (const slip of payslips) {
      const amount = toCents(slip.netAmount), employee = slip.employee;
      if (amount <= 0) { zeroNet++; continue; }
      if (queued.has(slip.id)) { alreadyQueued++; continue; }
      const stored = employee.bankAccount;
      if (!stored) { noAccount.push({ employeeNo: employee.employeeNo, fullName: employee.fullName, amount: money(amount) }); continue; }
      const cpf = employee.timeProfile?.documentNumber ? normalizeDocument(employee.timeProfile.documentNumber) : null;
      if (!cpf || !isValidCpf(cpf)) { invalid.push({ employeeNo: employee.employeeNo, error: 'CPF missing or invalid on the employee profile' }); continue; }
      let account: CleanAccount;
      try { account = cleanBankAccount(stored as BankAccountInput, cpf); } catch (error) { invalid.push({ employeeNo: employee.employeeNo, error: (error as Error).message }); continue; }
      const form: ItauForm = account.method === 'PIX' ? '45' : account.bankCode === ITAU_BANK ? (account.accountType === 'SAVINGS' ? '05' : '01') : config.otherBanksVia === 'PIX' ? '45' : '41';
      if (stored.changedAt > recentSince && !recent.includes(employee.employeeNo)) recent.push(employee.employeeNo);
      planned.push({
        payslipId: slip.id, batchId: slip.batchId, employeeId: slip.employeeId, employeeNo: employee.employeeNo, form, account,
        payment: { name: employee.fullName, cpf, amount, bankCode: account.bankCode, branch: account.branch, account: account.account, accountDigit: account.accountDigit, accountType: account.accountType, ispb: account.ispb, pixKeyType: account.pixKeyType, pixKey: account.pixKey, history: deadlines.get(slip.batchId)?.history ?? null },
      });
    }
    const warnings: string[] = [];
    for (const batch of batches) {
      const deadline = deadlines.get(batch.id)?.deadline;
      if (deadline && paymentDate > deadline) warnings.push(`PAYMENT_AFTER_DEADLINE:${batch.period}:${deadline}`);
    }
    if (recent.length) warnings.push(`RECENT_BANK_CHANGE:${recent.length}`);
    const typeFor = (form: ItauForm): string => form === '01' || form === '05' ? config.itauPaymentType : form === '41' ? config.tedPaymentType : config.pixPaymentType;
    const channels = (['ACCOUNT', 'PIX'] as const).map(channel => {
      const forms: ItauForm[] = channel === 'PIX' ? ['45'] : ['01', '05', '41'];
      const lots = forms.map(form => ({ form, rows: planned.filter(row => row.form === form) })).filter(lot => lot.rows.length);
      return { channel, lots };
    }).filter(item => item.lots.length);
    const summary = {
      paymentDate, warnings, recentBankChange: recent, noAccount, invalid, zeroNet, alreadyQueued,
      files: channels.map(item => ({ channel: item.channel, payments: item.lots.reduce((sum, lot) => sum + lot.rows.length, 0), total: money(item.lots.reduce((sum, lot) => sum + lot.rows.reduce((s, row) => s + row.payment.amount, 0), 0)), lots: item.lots.map(lot => ({ form: lot.form, paymentType: typeFor(lot.form), payments: lot.rows.length, total: money(lot.rows.reduce((s, row) => s + row.payment.amount, 0)) })) })),
    };
    if (input.dryRun || !channels.length) return { dryRun: !!input.dryRun, ...summary, created: [] as { id: string; sequence: number; fileName: string; channel: string; payments: number; total: string }[] };

    try {
      return await this.prisma.$transaction(async tx => {
        const claimed = await tx.payrollBankConfig.updateMany({ where: { id: config.id, version: config.version }, data: { lastSequence: { increment: channels.length }, version: { increment: 1 } } });
        if (!claimed.count) throw new ConflictException('Bank settings changed while generating; retry');
        const created: { id: string; sequence: number; fileName: string; channel: string; payments: number; total: string }[] = [];
        let sequence = config.lastSequence;
        for (const item of channels) {
          sequence++;
          let line = 0;
          const lots: ItauLot[] = item.lots.map(lot => ({ paymentType: typeFor(lot.form), form: lot.form, payments: lot.rows.map(row => ({ ...row.payment, ref: `${pad(sequence, 6)}${pad(++line, 6)}` })) }));
          let built;
          try {
            built = buildItauRemittance({ company: { document: config.companyDocument, name: config.companyName, branch: config.branch, account: config.account, accountDigit: config.accountDigit, street: config.street, number: config.addressNumber, complement: config.complement, city: config.city, zip: config.zip, state: config.state }, paymentDate, generatedDate: clock.ddmmyyyy, generatedTime: clock.hhmmss, lots, statementHistory: config.statementHistory });
          } catch (error) { throw new BadRequestException((error as Error).message); }
          const fileName = `ITAU_SISPAG_${pad(sequence, 6)}_${paymentDate.replace(/-/g, '')}${item.channel === 'PIX' ? '_PIX' : ''}.txt`;
          const file = await tx.payrollBankFile.create({ data: { tenantId: actor.tenantId, bankCode: ITAU_BANK, sequence, channel: item.channel, paymentDate: dateOnly(paymentDate), fileName, content: built.content, sha256: createHash('sha256').update(built.content).digest('hex'), payments: built.payments, total: new Prisma.Decimal(money(built.total)), warnings, createdByUserId: actor.userId }, select: { id: true } });
          const rows = lots.flatMap((lot, index) => lot.payments.map((payment, at) => ({ payment, source: item.lots[index].rows[at], form: lot.form })));
          for (let i = 0; i < rows.length; i += CHUNK) {
            await tx.payrollBankPayment.createMany({ data: rows.slice(i, i + CHUNK).map(row => ({ tenantId: actor.tenantId, fileId: file.id, payslipId: row.source.payslipId, employeeId: row.source.employeeId, batchId: row.source.batchId, ref: row.payment.ref, form: row.form, amount: new Prisma.Decimal(money(row.payment.amount)), payee: payeeSnapshot(row.source.account) as Prisma.InputJsonValue, occurrences: [] })) });
          }
          await this.audit(tx, actor, 'payroll.bank_file.generate', 'payroll_bank_file', file.id, { sequence, channel: item.channel, paymentDate, payments: built.payments, total: money(built.total), batches: ids, recentBankChange: recent.length });
          created.push({ id: file.id, sequence, fileName, channel: item.channel, payments: built.payments, total: money(built.total) });
        }
        return { dryRun: false, ...summary, created };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 300_000 });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002' || (error as { code?: string }).code === 'P2034') throw new ConflictException('Another bank file took some of these payslips at the same time; refresh and retry');
      throw error;
    }
  }

  // ---------- files ----------
  private publicFile(row: { id: string; sequence: number; channel: string; paymentDate: Date; status: string; version: number; fileName: string; sha256: string; payments: number; total: Prisma.Decimal; warnings: string[]; returnImportedAt: Date | null; createdAt: Date }, counts: Record<string, number> = {}) {
    return { id: row.id, sequence: row.sequence, channel: row.channel, paymentDate: dayOf(row.paymentDate), status: row.status, version: row.version, fileName: row.fileName, sha256: row.sha256, payments: row.payments, total: row.total.toFixed(2), warnings: row.warnings, returnImportedAt: row.returnImportedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(), counts };
  }
  private readonly fileSelect = { id: true, sequence: true, channel: true, paymentDate: true, status: true, version: true, fileName: true, sha256: true, payments: true, total: true, warnings: true, returnImportedAt: true, createdAt: true } as const;

  async files(actor: ActorContext, query: BankFileListQuery) {
    this.tenantWide(actor, 'payroll.publish');
    const { page, pageSize, skip } = pagination(query);
    const where = { tenantId: actor.tenantId };
    const [rows, total] = await Promise.all([this.prisma.payrollBankFile.findMany({ where, select: this.fileSelect, orderBy: { sequence: 'desc' }, skip, take: pageSize }), this.prisma.payrollBankFile.count({ where })]);
    const counts = await this.prisma.payrollBankPayment.groupBy({ by: ['fileId', 'status'], where: { tenantId: actor.tenantId, fileId: { in: rows.map(row => row.id) } }, _count: { _all: true } });
    return { items: rows.map(row => this.publicFile(row, Object.fromEntries(counts.filter(item => item.fileId === row.id).map(item => [item.status, item._count._all])))), page, pageSize, total };
  }

  async filePayments(actor: ActorContext, id: string, query: BankPaymentListQuery) {
    this.tenantWide(actor, 'payroll.publish');
    const file = await this.prisma.payrollBankFile.findFirst({ where: { tenantId: actor.tenantId, id }, select: this.fileSelect });
    if (!file) throw new NotFoundException('Bank file not found');
    const { page, pageSize, skip } = pagination(query);
    const where: Prisma.PayrollBankPaymentWhereInput = { tenantId: actor.tenantId, fileId: id, ...(query.status ? { status: query.status as BankPaymentStatus } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.payrollBankPayment.findMany({ where, orderBy: { ref: 'asc' }, skip, take: pageSize, select: { id: true, ref: true, form: true, amount: true, payee: true, status: true, occurrences: true, bankRef: true, effectiveDate: true, employee: { select: { employeeNo: true, fullName: true } } } }),
      this.prisma.payrollBankPayment.count({ where }),
    ]);
    return {
      file: this.publicFile(file),
      items: rows.map(row => ({ id: row.id, ref: row.ref, form: row.form, amount: row.amount.toFixed(2), payee: row.payee, status: row.status, occurrences: row.occurrences.map(code => ({ code, text: ITAU_OCCURRENCES[code] ?? null })), bankRef: row.bankRef, effectiveDate: row.effectiveDate ? dayOf(row.effectiveDate) : null, employeeNo: row.employee.employeeNo, fullName: row.employee.fullName })),
      page, pageSize, total,
    };
  }

  /** The file exactly as generated (CRLF records), for upload to Itaú. */
  async download(actor: ActorContext, id: string) {
    this.tenantWide(actor, 'payroll.publish');
    const file = await this.prisma.payrollBankFile.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, fileName: true, content: true, sha256: true, status: true } });
    if (!file) throw new NotFoundException('Bank file not found');
    if (file.status === 'CANCELLED') throw new ConflictException('This file was cancelled; it must not be sent to the bank');
    await this.prisma.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'payroll.bank_file.download', resourceType: 'payroll_bank_file', resourceId: id, summary: JSON.stringify({ fileName: file.fileName }) } });
    return { fileName: file.fileName, content: file.content, sha256: file.sha256 };
  }

  /** Withdraws a file the bank has not answered yet; its payslips can then go in a new file. */
  async cancelFile(actor: ActorContext, id: string, input: BankFileVersionInput) {
    this.tenantWide(actor, 'payroll.publish');
    return this.prisma.$transaction(async tx => {
      const file = await tx.payrollBankFile.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true } });
      if (!file) throw new NotFoundException('Bank file not found');
      if (await tx.payrollBankPayment.count({ where: { tenantId: actor.tenantId, fileId: id, status: { not: 'GENERATED' } } })) throw new ConflictException('The bank already answered for this file; it cannot be cancelled here');
      const claimed = await tx.payrollBankFile.updateMany({ where: { id, version: input.expectedVersion, status: 'GENERATED' }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Bank file status or version changed; refresh and retry');
      const released = await tx.payrollBankPayment.updateMany({ where: { tenantId: actor.tenantId, fileId: id }, data: { status: 'CANCELLED', live: false } });
      await this.audit(tx, actor, 'payroll.bank_file.cancel', 'payroll_bank_file', id, { payments: released.count });
      return this.publicFile(await tx.payrollBankFile.findUniqueOrThrow({ where: { id }, select: this.fileSelect }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /**
   * Applies an Itaú return file: each segmento A is matched by "seu número". Paid is final except for a refund (DV);
   * rejected, refunded and cancelled payments release their payslip for a new file once the account is fixed.
   */
  async importReturn(actor: ActorContext, input: BankReturnInput) {
    this.tenantWide(actor, 'payroll.publish');
    const config = await this.prisma.payrollBankConfig.findFirst({ where: { tenantId: actor.tenantId, bankCode: ITAU_BANK }, select: { companyDocument: true } });
    if (!config) throw new ConflictException('Set up the Itaú debit account first');
    let parsed;
    try { parsed = parseItauReturn(input.content); } catch (error) { throw new BadRequestException((error as Error).message); }
    if (parsed.companyDocument.replace(/^0+/, '') !== config.companyDocument.replace(/^0+/, '')) throw new BadRequestException('This return file belongs to another company CNPJ');
    return this.prisma.$transaction(async tx => {
      const refs = parsed.payments.map(row => row.ref);
      const current = await tx.payrollBankPayment.findMany({ where: { tenantId: actor.tenantId, ref: { in: refs } }, select: { id: true, ref: true, fileId: true, payslipId: true, amount: true, status: true, live: true, employee: { select: { employeeNo: true, fullName: true } } } });
      const byRef = new Map(current.map(row => [row.ref, row]));
      const counts: Record<ItauReturnStatus, number> = { PAID: 0, SCHEDULED: 0, REJECTED: 0, RETURNED: 0, CANCELLED: 0 };
      const problems: { ref: string; employeeNo: string | null; fullName: string | null; status: string; occurrences: { code: string; text: string | null }[]; note?: string }[] = [];
      const unknown: string[] = [], files = new Set<string>();
      let unchanged = 0, amountMismatch = 0;
      for (const answer of parsed.payments) {
        const row = byRef.get(answer.ref);
        if (!row) { unknown.push(answer.ref); continue; }
        files.add(row.fileId);
        const occurrences = answer.occurrences.map(code => ({ code, text: ITAU_OCCURRENCES[code] ?? null }));
        if (answer.amount && answer.amount !== toCents(row.amount)) amountMismatch++;
        const live = ['SCHEDULED', 'PAID'].includes(answer.status);
        if (row.status === answer.status) { unchanged++; continue; }
        if (row.status === 'PAID' && answer.status !== 'RETURNED') { unchanged++; continue; }
        if (!row.live && live) {
          const other = await tx.payrollBankPayment.findFirst({ where: { tenantId: actor.tenantId, payslipId: row.payslipId, live: true, id: { not: row.id } }, select: { ref: true } });
          if (other) { problems.push({ ref: answer.ref, employeeNo: row.employee.employeeNo, fullName: row.employee.fullName, status: answer.status, occurrences, note: `DOUBLE_PAYMENT_RISK:${other.ref}` }); continue; }
        }
        await tx.payrollBankPayment.update({ where: { id: row.id }, data: { status: answer.status, live, occurrences: answer.occurrences, bankRef: answer.bankRef, effectiveDate: answer.effectiveDate ? dateOnly(answer.effectiveDate) : null } });
        counts[answer.status]++;
        if (!live) problems.push({ ref: answer.ref, employeeNo: row.employee.employeeNo, fullName: row.employee.fullName, status: answer.status, occurrences });
      }
      if (files.size) await tx.payrollBankFile.updateMany({ where: { tenantId: actor.tenantId, id: { in: [...files] } }, data: { status: 'PROCESSED', returnImportedAt: new Date(), version: { increment: 1 } } });
      const summary = { payments: parsed.payments.length, matched: parsed.payments.length - unknown.length, unchanged, ...counts, unknown: unknown.length, amountMismatch, lotErrors: parsed.lotErrors };
      await this.audit(tx, actor, 'payroll.bank_return.import', 'payroll_bank_file', [...files][0] ?? actor.tenantId, summary);
      return { ...summary, problems, unknownRefs: unknown.slice(0, 50), lotErrors: parsed.lotErrors.map(item => ({ lot: item.lot, occurrences: item.occurrences.map(code => ({ code, text: ITAU_OCCURRENCES[code] ?? null })) })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 300_000 });
  }
}

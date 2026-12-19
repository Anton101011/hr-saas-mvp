import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../../auth/auth.types';
import { rolesForPermission } from '../../platform/authorization-policy';
import { pagination } from '../../platform/list-query';
import { PrismaService } from '../../prisma.service';
import { isValidCnpj, isValidCpf, normalizeDocument } from '../../attendance/br-documents';
import { ESOCIAL_DEFAULT_RUBRICS, buildS1010, buildS1200, buildS1210, effectiveRubrics, eventId, remunItems, zipFiles, type EsocialContext, type EsocialEmployer, type PaymentInfo, type RemunDemonstrative, type RubricDef } from './esocial';
import { EsocialConfigInput, EsocialExportListQuery, EsocialPaymentExportInput, EsocialRemunExportInput, EsocialRubricExportInput } from './esocial.dto';
import { bankClock } from './payroll-bank.service';
import { readFileSync } from 'node:fs';
import { certificateProblem, readPfx, signEvent, type SigningCertificate } from './esocial-sign';
import { LINE_LABELS } from './payroll-br.service';

type Tx = Prisma.TransactionClient;
type ExportKind = 'RUBRICS' | 'REMUNERATION' | 'PAYMENTS';
type StoredLine = { code: string; kind: string; reference: string | null; amount: string };
type Skip = { employeeNo: string | null; reference: string; reason: string };
type PlannedEvent = { type: 'S-1010' | 'S-1200' | 'S-1210'; perApur: string | null; employeeId: string | null; reference: string; build: (id: string) => string };

const OVERRIDE_FIELDS = ['codRubr', 'dscRubr', 'natRubr', 'tpRubr', 'codIncCP', 'codIncIRRF', 'codIncFGTS'] as const;
const MAX_EVENTS = 99_999;
const CHUNK = 2000;
const SKIP_LIST_LIMIT = 500;

const dayOf = (value: Date): string => value.toISOString().slice(0, 10);
const toCents = (value: Prisma.Decimal | string | number): number => Math.round(Number(value) * 100);
const monthBounds = (period: string): { gte: Date; lte: Date } => {
  const [year, month] = period.split('-').map(Number);
  return { gte: new Date(Date.UTC(year, month - 1, 1)), lte: new Date(Date.UTC(year, month, 0)) };
};
/** An annual reference (AAAA) compares as its December. */
const asMonth = (period: string): string => period.length === 4 ? `${period}-12` : period;
const safeName = (value: string): string => value.replace(/[^A-Za-z0-9_-]/g, '_');

/** The demonstrative (ideDmDev) and reference period a payslip is declared under, shared by S-1200 and S-1210. */
type Source = { kind: 'MONTHLY' | 'THIRTEENTH_FIRST' | 'THIRTEENTH_SECOND'; period: string } | { kind: 'VACATION'; startDate: string; paymentDate: string };
export function demonstrativeOf(source: Source): { ideDmDev: string; perApur: string; context: EsocialContext } {
  if (source.kind === 'VACATION') return { ideDmDev: `FER${source.startDate.replace(/-/g, '')}`, perApur: source.paymentDate.slice(0, 7), context: 'VACATION' };
  const year = source.period.slice(0, 4);
  if (source.kind === 'MONTHLY') return { ideDmDev: `FOLHA${source.period.replace('-', '')}`, perApur: source.period, context: 'MONTHLY' };
  if (source.kind === 'THIRTEENTH_FIRST') return { ideDmDev: `ADT13${year}`, perApur: source.period, context: 'THIRTEENTH' };
  return { ideDmDev: `13SAL${year}`, perApur: year, context: 'THIRTEENTH' };
}

@Injectable()
export class EsocialService {
  constructor(private readonly prisma: PrismaService) {}

  private tenantWide(actor: ActorContext): void {
    if (!rolesForPermission(actor.roles, 'payroll.publish').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide payroll.publish is required');
  }
  private audit(tx: Tx | PrismaService, actor: ActorContext, action: string, resourceType: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId: id, summary: JSON.stringify(summary) } });
  }

  // ---------- signing certificate ----------
  /**
   * The employer's A1 certificate, from ESOCIAL_CERT_FILE (.pfx) and ESOCIAL_CERT_PASSWORD: it stays a server secret,
   * outside the database and the API. Read on each use, so a renewed file takes effect without a restart.
   */
  private signingCertificate(): { cert: SigningCertificate | null; problem: string | null } {
    const file = process.env.ESOCIAL_CERT_FILE;
    if (!file) return { cert: null, problem: 'CERT_NOT_CONFIGURED' };
    try { return { cert: readPfx(readFileSync(file), process.env.ESOCIAL_CERT_PASSWORD ?? ''), problem: null }; }
    catch { return { cert: null, problem: 'CERT_UNREADABLE' }; }
  }
  async certificate(actor: ActorContext) {
    this.tenantWide(actor);
    const { cert, problem } = this.signingCertificate();
    const row = await this.prisma.esocialConfig.findFirst({ where: { tenantId: actor.tenantId }, select: { employerDocument: true } });
    return { configured: !!cert, subject: cert?.subject.split('\n').find(part => part.startsWith('CN='))?.slice(3) ?? null, cnpj: cert?.cnpj ?? null, validTo: cert?.validTo.toISOString() ?? null, problem: problem ?? (cert && row ? certificateProblem(cert, row.employerDocument, new Date()) : null) };
  }

  // ---------- settings ----------
  private publicConfig(row: { employerDocument: string; establishmentDocument: string; lotacaoCode: string; rubricTable: string; environment: number; categoryCode: string; exposureGrade: number; rubricOverrides: Prisma.JsonValue; version: number }) {
    return { employerDocument: row.employerDocument, establishmentDocument: row.establishmentDocument, lotacaoCode: row.lotacaoCode, rubricTable: row.rubricTable, environment: row.environment as 1 | 2, categoryCode: row.categoryCode, exposureGrade: row.exposureGrade, rubricOverrides: row.rubricOverrides as Record<string, Partial<RubricDef>>, version: row.version };
  }
  async config(actor: ActorContext) {
    this.tenantWide(actor);
    const row = await this.prisma.esocialConfig.findFirst({ where: { tenantId: actor.tenantId } });
    return row ? this.publicConfig(row) : null;
  }

  /** Cleans the overrides: only known codes and fields, string values, empty fields dropped. */
  private overrides(input: Record<string, Record<string, string>> | undefined): Record<string, Partial<RubricDef>> {
    const result: Record<string, Partial<RubricDef>> = {};
    for (const [key, value] of Object.entries(input ?? {})) {
      if (!(key in ESOCIAL_DEFAULT_RUBRICS)) throw new BadRequestException(`Unknown payroll code in rubric overrides: ${key}`);
      if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BadRequestException(`Override of ${key} must be an object`);
      const clean: Record<string, string> = {};
      for (const [field, raw] of Object.entries(value)) {
        if (!(OVERRIDE_FIELDS as readonly string[]).includes(field)) throw new BadRequestException(`Unknown rubric field ${field} in ${key}`);
        if (typeof raw !== 'string') throw new BadRequestException(`${key}.${field} must be text`);
        const text = raw.trim();
        if (text && text !== (ESOCIAL_DEFAULT_RUBRICS[key] as unknown as Record<string, string>)[field]) clean[field] = text;
      }
      if (Object.keys(clean).length) result[key] = clean as Partial<RubricDef>;
    }
    return result;
  }

  async saveConfig(actor: ActorContext, input: EsocialConfigInput) {
    this.tenantWide(actor);
    const employerDocument = normalizeDocument(input.employerDocument), establishmentDocument = normalizeDocument(input.establishmentDocument);
    if (!isValidCnpj(employerDocument)) throw new BadRequestException('Employer CNPJ is invalid');
    if (!isValidCnpj(establishmentDocument)) throw new BadRequestException('Establishment CNPJ is invalid');
    if (employerDocument.slice(0, 8) !== establishmentDocument.slice(0, 8)) throw new BadRequestException('The establishment must belong to the employer (same CNPJ root)');
    const rubricOverrides = this.overrides(input.rubricOverrides);
    const { errors } = effectiveRubrics(rubricOverrides);
    if (errors.length) throw new BadRequestException(`Rubric overrides are invalid: ${errors.slice(0, 10).join('; ')}`);
    const data = { employerDocument, establishmentDocument, lotacaoCode: input.lotacaoCode.trim(), rubricTable: input.rubricTable ?? 'FOLHA', environment: input.environment, categoryCode: input.categoryCode ?? '101', exposureGrade: input.exposureGrade ?? 1, rubricOverrides: rubricOverrides as Prisma.InputJsonValue };
    return this.prisma.$transaction(async tx => {
      const existing = await tx.esocialConfig.findFirst({ where: { tenantId: actor.tenantId } });
      if (existing && input.expectedVersion !== undefined && input.expectedVersion !== existing.version) throw new ConflictException('eSocial settings changed; refresh and retry');
      const row = existing
        ? await tx.esocialConfig.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
        : await tx.esocialConfig.create({ data: { tenantId: actor.tenantId, ...data } });
      await this.audit(tx, actor, 'payroll.esocial_config.save', 'esocial_config', row.id, { environment: data.environment, lotacaoCode: data.lotacaoCode, overrides: Object.keys(rubricOverrides) });
      return this.publicConfig(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async requireConfig(tenantId: string) {
    const row = await this.prisma.esocialConfig.findFirst({ where: { tenantId } });
    if (!row) throw new BadRequestException('Save the eSocial settings (employer CNPJ, establishment, lotação) first');
    const { rubrics, errors } = effectiveRubrics(row.rubricOverrides as Record<string, Partial<RubricDef>>);
    if (errors.length) throw new BadRequestException(`Rubric settings are invalid: ${errors.slice(0, 10).join('; ')}`);
    return { row, rubrics, employer: { cnpj: row.employerDocument, environment: row.environment as 1 | 2 } satisfies EsocialEmployer };
  }

  /** The rubric table in force: each payroll code with its classification and whether the tenant changed it. */
  async rubrics(actor: ActorContext) {
    this.tenantWide(actor);
    const row = await this.prisma.esocialConfig.findFirst({ where: { tenantId: actor.tenantId }, select: { rubricOverrides: true } });
    const overrides = (row?.rubricOverrides ?? {}) as Record<string, Partial<RubricDef>>;
    const { rubrics, errors } = effectiveRubrics(overrides);
    return {
      items: Object.entries(rubrics).map(([key, def]) => {
        const [code, context] = key.split('@');
        return { key, code, context: (context ?? null) as EsocialContext | null, label: LINE_LABELS[code] ?? code, ...def, overridden: key in overrides };
      }),
      errors,
    };
  }

  // ---------- generation ----------
  private async previousExport(tenantId: string, kind: ExportKind, perApur: string | null): Promise<string | null> {
    const prior = await this.prisma.esocialExport.findFirst({ where: { tenantId, kind, perApur }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    return prior ? dayOf(prior.createdAt) : null;
  }

  /** Generation stamp (Brasília time) and the next free sequence for it: events of earlier exports in the same second keep theirs. */
  private async idStart(tenantId: string, employer: EsocialEmployer): Promise<{ stamp: string; offset: number }> {
    const clock = bankClock(new Date());
    const stamp = `${clock.day.replace(/-/g, '')}${clock.hhmmss}`;
    const prefix = eventId(employer, stamp, 1).slice(0, 31);
    const offset = await this.prisma.esocialEvent.count({ where: { tenantId, eventId: { startsWith: prefix } } });
    return { stamp, offset };
  }

  /** Assigns Ids, builds the XML and stores the export with its events, or only reports when dryRun. */
  private async finish(actor: ActorContext, kind: ExportKind, perApur: string | null, employer: EsocialEmployer, planned: PlannedEvent[], skippedRaw: Skip[], warnings: string[], dryRun: boolean) {
    if (planned.length > MAX_EVENTS) throw new BadRequestException(`More than ${MAX_EVENTS} events in one export`);
    // What someone can fix (a wrong CPF, an unclassified code) comes before the bulk of missing CPFs in the capped list.
    const skipped = [...skippedRaw].sort((a, b) => Number(a.reason === 'NO_CPF') - Number(b.reason === 'NO_CPF'));
    const summary = { kind, perApur, environment: employer.environment, events: planned.length, byType: planned.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.type]: (acc[row.type] ?? 0) + 1 }), {}), skippedCount: skipped.length, skipped: skipped.slice(0, SKIP_LIST_LIMIT), warnings };
    if (dryRun) return { ...summary, dryRun: true, id: null, sample: planned.length ? planned[0].build(eventId(employer, (await this.idStart(actor.tenantId, employer)).stamp, 1)) : null };
    if (!planned.length) throw new BadRequestException('Nothing to export for this period');
    for (let attempt = 1; ; attempt++) {
      const { stamp, offset } = await this.idStart(actor.tenantId, employer);
      if (offset + planned.length > MAX_EVENTS) throw new ConflictException('Too many events generated in this second; retry');
      const rows = planned.map((row, index) => {
        const id = eventId(employer, stamp, offset + index + 1);
        return { type: row.type, eventId: id, perApur: row.perApur, employeeId: row.employeeId, reference: row.reference.slice(0, 40), xml: row.build(id) };
      });
      try {
        const created = await this.prisma.$transaction(async tx => {
          const exp = await tx.esocialExport.create({ data: { tenantId: actor.tenantId, kind, perApur, environment: employer.environment, events: rows.length, skipped: skipped.slice(0, SKIP_LIST_LIMIT) as unknown as Prisma.InputJsonValue, warnings: [...warnings, ...(skipped.length > SKIP_LIST_LIMIT ? [`SKIPPED_LIST_TRUNCATED:${skipped.length}`] : [])], createdByUserId: actor.userId } });
          for (let i = 0; i < rows.length; i += CHUNK) await tx.esocialEvent.createMany({ data: rows.slice(i, i + CHUNK).map(row => ({ tenantId: actor.tenantId, exportId: exp.id, ...row })) });
          await this.audit(tx, actor, 'payroll.esocial.export', 'esocial_export', exp.id, { kind, perApur, events: rows.length, skipped: skipped.length, environment: employer.environment });
          return exp;
        }, { timeout: 300_000 });
        return { ...summary, dryRun: false, id: created.id, sample: null };
      } catch (error) {
        // A concurrent export took the same Ids: recount and try again.
        const collision = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (!collision) throw error;
        if (attempt >= 3) throw new ConflictException('Another export is being generated; retry');
      }
    }
  }
  /** S-1010: one inclusion per rubric of the table in force, valid from iniValid. */
  async exportRubrics(actor: ActorContext, input: EsocialRubricExportInput) {
    this.tenantWide(actor);
    const { row, rubrics, employer } = await this.requireConfig(actor.tenantId);
    const seen = new Set<string>(), planned: PlannedEvent[] = [];
    for (const def of Object.values(rubrics)) {
      if (seen.has(def.codRubr)) continue;
      seen.add(def.codRubr);
      planned.push({ type: 'S-1010', perApur: null, employeeId: null, reference: def.codRubr, build: id => buildS1010(employer, id, def, row.rubricTable, input.iniValid) });
    }
    const warnings: string[] = [];
    const prior = await this.previousExport(actor.tenantId, 'RUBRICS', null);
    if (prior) warnings.push(`ALREADY_EXPORTED:${prior}`);
    return this.finish(actor, 'RUBRICS', null, employer, planned, [], warnings, !!input.dryRun);
  }

  private async employees(tenantId: string, ids: string[]) {
    const map = new Map<string, { employeeNo: string; cpf: string | null; clockCnpj: string | null }>();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const rows = await this.prisma.employee.findMany({ where: { tenantId, id: { in: ids.slice(i, i + CHUNK) } }, select: { id: true, employeeNo: true, timeProfile: { select: { documentNumber: true, timeClock: { select: { employerDocument: true } } } } } });
      for (const row of rows) map.set(row.id, { employeeNo: row.employeeNo, cpf: row.timeProfile?.documentNumber ? normalizeDocument(row.timeProfile.documentNumber) : null, clockCnpj: row.timeProfile?.timeClock?.employerDocument ? normalizeDocument(row.timeProfile.timeClock.employerDocument) : null });
    }
    return map;
  }

  /** Worker's CPF, or the reason the worker cannot be declared. */
  private cpfOf(employee: { cpf: string | null } | undefined): { cpf: string } | { reason: string } {
    if (!employee?.cpf) return { reason: 'NO_CPF' };
    return isValidCpf(employee.cpf) ? { cpf: employee.cpf } : { reason: 'INVALID_CPF' };
  }

  /**
   * S-1200 per worker: monthly perApur gathers the monthly payroll, vacation receipts paid in that month and the 13th
   * advance paid in it; an annual perApur (AAAA) declares the 13th salary. Terminations go in S-2299 (not here).
   */
  async exportRemuneration(actor: ActorContext, input: EsocialRemunExportInput) {
    this.tenantWide(actor);
    const { row: config, rubrics, employer } = await this.requireConfig(actor.tenantId);
    const perApur = input.perApur, annual = perApur.length === 4;
    const runs = await this.prisma.payrollRun.findMany({
      where: { tenantId: actor.tenantId, status: 'APPROVED', ...(annual ? { kind: 'THIRTEENTH_SECOND', period: { startsWith: `${perApur}-` } } : { period: perApur, kind: { in: ['MONTHLY', 'THIRTEENTH_FIRST'] } }) },
      select: { id: true, kind: true, period: true },
    });
    type Part = { employeeId: string; source: Source; lines: StoredLine[] };
    const parts: Part[] = [];
    for (const run of runs) {
      let cursor: string | undefined;
      for (;;) {
        const items = await this.prisma.payrollRunItem.findMany({ where: { tenantId: actor.tenantId, runId: run.id }, select: { id: true, employeeId: true, lines: true }, orderBy: { id: 'asc' }, take: CHUNK, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
        for (const item of items) parts.push({ employeeId: item.employeeId, source: { kind: run.kind, period: run.period }, lines: item.lines as unknown as StoredLine[] });
        if (items.length < CHUNK) break;
        cursor = items[items.length - 1].id;
      }
    }
    const warnings: string[] = [];
    if (!annual) {
      const bounds = monthBounds(perApur);
      const grants = await this.prisma.vacationGrant.findMany({ where: { tenantId: actor.tenantId, status: 'APPROVED', imported: false, batchId: { not: null }, paymentDate: bounds }, select: { employeeId: true, startDate: true, paymentDate: true, lines: true } });
      for (const grant of grants) parts.push({ employeeId: grant.employeeId, source: { kind: 'VACATION', startDate: dayOf(grant.startDate), paymentDate: dayOf(grant.paymentDate) }, lines: grant.lines as unknown as StoredLine[] });
      const terminations = await this.prisma.payrollTermination.count({ where: { tenantId: actor.tenantId, status: 'APPROVED', lastDay: bounds } });
      if (terminations) warnings.push(`TERMINATIONS_NEED_S2299:${terminations}`);
      if (!runs.some(run => run.kind === 'MONTHLY')) warnings.push('NO_APPROVED_MONTHLY_PAYROLL');
    } else if (!runs.length) warnings.push('NO_APPROVED_13TH');

    const people = await this.employees(actor.tenantId, [...new Set(parts.map(part => part.employeeId))]);
    const byEmployee = new Map<string, Part[]>();
    for (const part of parts) byEmployee.set(part.employeeId, [...(byEmployee.get(part.employeeId) ?? []), part]);
    const skipped: Skip[] = [], planned: PlannedEvent[] = [];
    let otherEstablishment = 0;
    for (const [employeeId, own] of byEmployee) {
      const person = people.get(employeeId), employeeNo = person?.employeeNo ?? null;
      const doc = this.cpfOf(person);
      if ('reason' in doc) { skipped.push({ employeeNo, reference: perApur, reason: doc.reason }); continue; }
      // The establishment is the employee's REP clock employer when it is a branch of this employer; otherwise the default.
      let establishment = config.establishmentDocument;
      if (person?.clockCnpj && isValidCnpj(person.clockCnpj)) {
        if (person.clockCnpj.slice(0, 8) === employer.cnpj.slice(0, 8)) establishment = person.clockCnpj; else otherEstablishment++;
      }
      const demonstratives: RemunDemonstrative[] = [], used = new Set<string>();
      for (const part of own) {
        const dm = demonstrativeOf(part.source);
        const lines = part.lines.map(line => ({ code: line.code, kind: line.kind, amount: toCents(line.amount) }));
        const { items, unmapped, earnings, deductions } = remunItems(dm.context, lines, rubrics);
        if (unmapped.length) { skipped.push({ employeeNo, reference: dm.ideDmDev, reason: `UNMAPPED_CODE:${[...new Set(unmapped)].join(',')}` }); continue; }
        if (!items.length) continue;
        if (deductions > earnings) { skipped.push({ employeeNo, reference: dm.ideDmDev, reason: 'DEDUCTIONS_EXCEED_EARNINGS' }); continue; }
        if (used.has(dm.ideDmDev)) { skipped.push({ employeeNo, reference: dm.ideDmDev, reason: 'DUPLICATE_DEMONSTRATIVE' }); continue; }
        used.add(dm.ideDmDev);
        demonstratives.push({ ideDmDev: dm.ideDmDev, codCateg: config.categoryCode, establishment, lotacao: config.lotacaoCode, matricula: employeeNo!, exposureGrade: config.exposureGrade, items });
      }
      if (!demonstratives.length) continue;
      demonstratives.sort((a, b) => a.ideDmDev.localeCompare(b.ideDmDev));
      planned.push({ type: 'S-1200', perApur, employeeId, reference: employeeNo!, build: id => buildS1200(employer, id, config.rubricTable, { perApur, cpf: doc.cpf, demonstratives }) });
    }
    if (otherEstablishment) warnings.push(`CLOCK_CNPJ_OTHER_EMPLOYER:${otherEstablishment}`);
    const prior = await this.previousExport(actor.tenantId, 'REMUNERATION', perApur);
    if (prior) warnings.push(`ALREADY_EXPORTED:${prior}`);
    planned.sort((a, b) => a.reference.localeCompare(b.reference));
    return this.finish(actor, 'REMUNERATION', perApur, employer, planned, skipped, warnings, !!input.dryRun);
  }

  /** S-1210 per beneficiary: the payments the bank confirmed as paid with a date in the month. */
  async exportPayments(actor: ActorContext, input: EsocialPaymentExportInput) {
    this.tenantWide(actor);
    const { employer } = await this.requireConfig(actor.tenantId);
    const perApur = input.perApur;
    const payments = await this.prisma.payrollBankPayment.findMany({ where: { tenantId: actor.tenantId, status: 'PAID', effectiveDate: monthBounds(perApur) }, select: { employeeId: true, amount: true, effectiveDate: true, batch: { select: { sourceFileKey: true } } }, orderBy: [{ effectiveDate: 'asc' }, { ref: 'asc' }] });
    const keyOf = (prefix: string) => [...new Set(payments.map(row => row.batch.sourceFileKey).filter((key): key is string => !!key && key.startsWith(prefix)).map(key => key.slice(prefix.length)))];
    const [runs, grants] = await Promise.all([
      this.prisma.payrollRun.findMany({ where: { tenantId: actor.tenantId, id: { in: keyOf('payroll-run:') } }, select: { id: true, kind: true, period: true } }),
      this.prisma.vacationGrant.findMany({ where: { tenantId: actor.tenantId, id: { in: keyOf('vacation:') } }, select: { id: true, startDate: true, paymentDate: true } }),
    ]);
    const runById = new Map(runs.map(run => [run.id, run])), grantById = new Map(grants.map(grant => [grant.id, grant]));
    const people = await this.employees(actor.tenantId, [...new Set(payments.map(row => row.employeeId))]);
    const skipped: Skip[] = [], byEmployee = new Map<string, PaymentInfo[]>(), references = new Set<string>();
    let terminations = 0;
    for (const payment of payments) {
      const key = payment.batch.sourceFileKey ?? '', [prefix, id] = key.split(':');
      const person = people.get(payment.employeeId), employeeNo = person?.employeeNo ?? null;
      let source: Source | null = null;
      if (prefix === 'payroll-run' && runById.has(id)) { const run = runById.get(id)!; source = { kind: run.kind, period: run.period }; }
      if (prefix === 'vacation' && grantById.has(id)) { const grant = grantById.get(id)!; source = { kind: 'VACATION', startDate: dayOf(grant.startDate), paymentDate: dayOf(grant.paymentDate) }; }
      if (prefix === 'termination') { terminations++; continue; }
      if (!source) { skipped.push({ employeeNo, reference: key, reason: 'UNKNOWN_SOURCE' }); continue; }
      const dm = demonstrativeOf(source), dtPgto = dayOf(payment.effectiveDate!);
      if (asMonth(dm.perApur) > perApur) { skipped.push({ employeeNo, reference: dm.ideDmDev, reason: `PAID_BEFORE_REFERENCE:${dm.perApur}` }); continue; }
      references.add(dm.perApur);
      byEmployee.set(payment.employeeId, [...(byEmployee.get(payment.employeeId) ?? []), { dtPgto, perRef: dm.perApur, ideDmDev: dm.ideDmDev, vrLiq: toCents(payment.amount) }]);
    }
    const planned: PlannedEvent[] = [];
    for (const [employeeId, list] of byEmployee) {
      const person = people.get(employeeId), employeeNo = person?.employeeNo ?? null;
      const doc = this.cpfOf(person);
      if ('reason' in doc) { skipped.push({ employeeNo, reference: perApur, reason: doc.reason }); continue; }
      planned.push({ type: 'S-1210', perApur, employeeId, reference: employeeNo!, build: id => buildS1210(employer, id, perApur, doc.cpf, list) });
    }
    const warnings: string[] = [];
    if (terminations) warnings.push(`TERMINATIONS_NEED_S2299:${terminations}`);
    const declared = new Set((await this.prisma.esocialExport.findMany({ where: { tenantId: actor.tenantId, kind: 'REMUNERATION', perApur: { in: [...references] } }, select: { perApur: true } })).map(row => row.perApur));
    for (const reference of [...references].sort()) if (!declared.has(reference)) warnings.push(`NO_REMUNERATION_EXPORT:${reference}`);
    const prior = await this.previousExport(actor.tenantId, 'PAYMENTS', perApur);
    if (prior) warnings.push(`ALREADY_EXPORTED:${prior}`);
    planned.sort((a, b) => a.reference.localeCompare(b.reference));
    return this.finish(actor, 'PAYMENTS', perApur, employer, planned, skipped, warnings, !!input.dryRun);
  }

  // ---------- exports ----------
  private publicExport(row: { id: string; kind: string; perApur: string | null; environment: number; events: number; skipped: Prisma.JsonValue; warnings: string[]; createdAt: Date }) {
    const skipped = row.skipped as unknown as Skip[];
    return { id: row.id, kind: row.kind as ExportKind, perApur: row.perApur, environment: row.environment as 1 | 2, events: row.events, skippedCount: skipped.length, warnings: row.warnings, createdAt: row.createdAt.toISOString() };
  }
  async exports(actor: ActorContext, query: EsocialExportListQuery) {
    this.tenantWide(actor);
    const { page, pageSize, skip } = pagination(query);
    const where = { tenantId: actor.tenantId };
    const [rows, total] = await Promise.all([this.prisma.esocialExport.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: pageSize }), this.prisma.esocialExport.count({ where })]);
    return { items: rows.map(row => this.publicExport(row)), page, pageSize, total };
  }
  async exportDetail(actor: ActorContext, id: string) {
    this.tenantWide(actor);
    const row = await this.prisma.esocialExport.findFirst({ where: { tenantId: actor.tenantId, id } });
    if (!row) throw new NotFoundException('eSocial export not found');
    return { ...this.publicExport(row), skipped: row.skipped as unknown as Skip[] };
  }

  /** ZIP of the export's XML events, one file per event; signed with the employer's certificate when asked. */
  async download(actor: ActorContext, id: string, signed = false) {
    this.tenantWide(actor);
    let cert: SigningCertificate | null = null;
    if (signed) {
      const loaded = this.signingCertificate(), { row } = await this.requireConfig(actor.tenantId);
      const problem = loaded.problem ?? certificateProblem(loaded.cert!, row.employerDocument, new Date());
      if (problem) throw new BadRequestException(problem);
      cert = loaded.cert;
    }
    const exp = await this.prisma.esocialExport.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, kind: true, perApur: true, createdAt: true } });
    if (!exp) throw new NotFoundException('eSocial export not found');
    const files: { name: string; data: Buffer }[] = [];
    let cursor: string | undefined;
    for (;;) {
      const rows = await this.prisma.esocialEvent.findMany({ where: { tenantId: actor.tenantId, exportId: id }, select: { id: true, type: true, eventId: true, perApur: true, reference: true, xml: true }, orderBy: { id: 'asc' }, take: CHUNK, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
      for (const row of rows) files.push({ name: `${row.type}_${row.perApur ?? 'tabela'}_${safeName(row.reference)}_${row.eventId}${cert ? '_assinado' : ''}.xml`, data: Buffer.from(cert ? signEvent(row.xml, cert) : row.xml, 'utf8') });
      if (rows.length < CHUNK) break;
      cursor = rows[rows.length - 1].id;
    }
    files.sort((a, b) => a.name.localeCompare(b.name));
    await this.audit(this.prisma, actor, 'payroll.esocial.download', 'esocial_export', id, { files: files.length, signed: !!cert, certificate: cert?.subject.split('\n').find(part => part.startsWith('CN=')) ?? null });
    const fileName = `esocial_${exp.kind.toLowerCase()}_${exp.perApur ?? dayOf(exp.createdAt)}_${id.slice(0, 8)}${cert ? '_assinado' : ''}.zip`;
    return { fileName, base64: zipFiles(files).toString('base64'), files: files.length, signed: !!cert };
  }
}

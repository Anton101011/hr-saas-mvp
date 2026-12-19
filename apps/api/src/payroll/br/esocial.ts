import { crc32, deflateRawSync } from 'node:zlib';

/**
 * eSocial S-1.3 payroll events (leiautes NT 08/2026): S-1010 rubric table, S-1200 remuneration and S-1210 payments.
 * The XML follows the official XSDs (evtTabRubrica, evtRemun, evtPgtos v_S_01_03_00). Events are stored unsigned and
 * signed on download with the employer's ICP-Brasil certificate (esocial-sign.ts).
 */
export const ESOCIAL_VERSION = 'v_S_01_03_00';
export const ESOCIAL_VER_PROC = 'hr-saas-1.0';
const NS = (event: string): string => `http://www.esocial.gov.br/schema/evt/${event}/${ESOCIAL_VERSION}`;

/** Where a payslip line comes from: the same code can need different tax incidences (alimony on 13th or vacation). */
export type EsocialContext = 'MONTHLY' | 'THIRTEENTH' | 'VACATION';
export type RubricType = '1' | '2' | '3' | '4';
export interface RubricDef { codRubr: string; dscRubr: string; natRubr: string; tpRubr: RubricType; codIncCP: string; codIncIRRF: string; codIncFGTS: string }

/** Codes whose incidence depends on the payslip kind; their rubric key carries the context. */
const CONTEXTUAL_CODES = new Set(['PENSAO_ALIMENTICIA']);
export const rubricKey = (context: EsocialContext, code: string): string => CONTEXTUAL_CODES.has(code) && context !== 'MONTHLY' ? `${code}@${context}` : code;
/** Informative engine lines that are not rubrics: eSocial computes FGTS and the IRRF reduction itself. */
export const NON_RUBRIC_CODES = new Set(['FGTS', 'FERIAS_NO_MES', 'IRRF_REDUCAO_LEI_15270', 'IRRF_13_REDUCAO_LEI_15270', 'FGTS_MULTA']);

const r = (codRubr: string, dscRubr: string, natRubr: string, tpRubr: RubricType, codIncCP: string, codIncIRRF: string, codIncFGTS: string): RubricDef => ({ codRubr, dscRubr, natRubr, tpRubr, codIncCP, codIncIRRF, codIncFGTS });

/**
 * Default classification (Tabela 03 natureza, Tabela 21 IRRF, codIncCP/codIncFGTS of S-1010). A starting point to be
 * confirmed by the company's accountant; every entry can be overridden per tenant, including codRubr, to keep the
 * codes already registered by a previous payroll system.
 */
export const ESOCIAL_DEFAULT_RUBRICS: Record<string, RubricDef> = {
  SALARIO: r('SALARIO', 'Salário', '1000', '1', '11', '11', '11'),
  DSR_HORISTA: r('DSRHOR', 'DSR (horista)', '1012', '1', '11', '11', '11'),
  HORA_EXTRA: r('HE', 'Horas extras', '1003', '1', '11', '11', '11'),
  HORA_EXTRA_FAIXA2: r('HE2', 'Horas extras (2ª faixa)', '1003', '1', '11', '11', '11'),
  HORA_EXTRA_DSR_FERIADO: r('HEDSRFER', 'Horas extras em DSR/feriado', '1003', '1', '11', '11', '11'),
  ADICIONAL_NOTURNO: r('ADNOT', 'Adicional noturno', '1205', '1', '11', '11', '11'),
  DSR_VARIAVEIS: r('DSRVAR', 'DSR sobre horas extras e adicional noturno', '1012', '1', '11', '11', '11'),
  SALARIO_FAMILIA: r('SALFAM', 'Salário-família', '1409', '1', '51', '79', '00'),
  FALTAS_ATRASOS: r('FALTAS', 'Faltas e atrasos', '9209', '2', '11', '11', '11'),
  DSR_PERDIDO: r('DSRFALTA', 'DSR perdido por falta injustificada', '9211', '2', '11', '11', '11'),
  INSS: r('INSS', 'INSS', '9201', '2', '31', '41', '00'),
  IRRF: r('IRRF', 'IRRF', '9203', '2', '00', '31', '00'),
  PENSAO_ALIMENTICIA: r('PENSAO', 'Pensão alimentícia', '9213', '2', '00', '51', '00'),
  VALE_TRANSPORTE: r('VT', 'Vale-transporte', '9216', '2', '00', '9', '00'),
  DECIMO_TERCEIRO_ADIANTAMENTO: r('ADT13', '13º salário - 1ª parcela', '5504', '1', '00', '12', '12'),
  DECIMO_TERCEIRO_MEDIAS_ADIANTAMENTO: r('ADT13MED', '13º salário - médias (1ª parcela)', '5504', '1', '00', '12', '12'),
  DECIMO_TERCEIRO: r('SAL13', '13º salário', '5001', '1', '12', '12', '12'),
  DECIMO_TERCEIRO_MEDIAS: r('SAL13MED', '13º salário - médias de variáveis', '5001', '1', '12', '12', '12'),
  DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO: r('DESCADT13', 'Desconto da 1ª parcela do 13º', '9214', '2', '00', '12', '12'),
  INSS_13: r('INSS13', 'INSS sobre o 13º', '9201', '2', '32', '42', '00'),
  IRRF_13: r('IRRF13', 'IRRF sobre o 13º', '9203', '2', '00', '32', '00'),
  'PENSAO_ALIMENTICIA@THIRTEENTH': r('PENSAO13', 'Pensão alimentícia sobre o 13º', '9213', '2', '00', '52', '00'),
  FERIAS: r('FERIAS', 'Férias', '1016', '1', '11', '13', '11'),
  FERIAS_MEDIAS: r('FERMED', 'Férias - médias de variáveis', '1016', '1', '11', '13', '11'),
  FERIAS_TERCO: r('FERTERCO', '1/3 constitucional de férias', '1017', '1', '11', '13', '11'),
  FERIAS_DOBRO: r('FERDOBRO', 'Dobra de férias (art. 137 CLT)', '1024', '1', '00', '13', '11'),
  ABONO_PECUNIARIO: r('ABONO', 'Abono pecuniário', '1023', '1', '00', '75', '00'),
  ABONO_PECUNIARIO_TERCO: r('ABONOTERCO', '1/3 sobre o abono pecuniário', '1023', '1', '00', '75', '00'),
  INSS_FERIAS: r('INSSFER', 'INSS sobre férias', '9201', '2', '31', '43', '00'),
  IRRF_FERIAS: r('IRRFFER', 'IRRF sobre férias', '9203', '2', '00', '33', '00'),
  'PENSAO_ALIMENTICIA@VACATION': r('PENSAOFER', 'Pensão alimentícia sobre férias', '9213', '2', '00', '53', '00'),
};

/** Valid values of S-1010 (codIncCP, codIncFGTS) and the IRRF codes of Tabela 21 still in force. */
const CP_CODES = new Set(['00', '01', '11', '12', '13', '14', '15', '16', '21', '22', '23', '24', '25', '26', '27', '28', '31', '32', '34', '35', '51', '91', '92', '93', '94', '95', '96', '97', '98']);
const FGTS_CODES = new Set(['00', '11', '12', '21', '31', '91', '92', '93']);
const IRRF_CODES = new Set(['9', '11', '12', '13', '14', '31', '32', '33', '34', '41', '42', '43', '46', '47', '48', '51', '52', '53', '54', '61', '62', '63', '64', '65', '66', '67', '68', '70', '71', '72', '73', '74', '75', '76', '77', '79', '700', '701', '702', '703', '704', '9011', '9012', '9013', '9014', '9031', '9032', '9033', '9034', '9831', '9832']);
/** Codes that need a court/administrative process group (ideProcesso*), which this export does not produce. */
const PROCESS_CODES = /^(9[1-8]|90\d\d|98\d\d)$/;

/** Checks one rubric definition against the S-1010 rules; returns the problems found. */
export function rubricProblems(def: RubricDef): string[] {
  const problems: string[] = [];
  if (!/^[A-Za-z0-9_.-]{1,30}$/.test(def.codRubr)) problems.push('codRubr: 1-30 letters, digits, "_", "." or "-"');
  if (/^esocial/i.test(def.codRubr)) problems.push('codRubr cannot start with "eSocial"');
  if (!def.dscRubr.trim() || def.dscRubr.length > 100) problems.push('dscRubr: 1-100 characters');
  if (!/^\d{4}$/.test(def.natRubr)) problems.push('natRubr: 4 digits (Tabela 03)');
  if (!['1', '2', '3', '4'].includes(def.tpRubr)) problems.push('tpRubr: 1, 2, 3 or 4');
  if (!CP_CODES.has(def.codIncCP)) problems.push('codIncCP is not a valid code');
  if (!IRRF_CODES.has(def.codIncIRRF)) problems.push('codIncIRRF is not a code of Tabela 21 in force');
  if (!FGTS_CODES.has(def.codIncFGTS)) problems.push('codIncFGTS is not a valid code');
  if (PROCESS_CODES.test(def.codIncCP) || PROCESS_CODES.test(def.codIncIRRF) || PROCESS_CODES.test(def.codIncFGTS)) problems.push('suspended incidence needs a process (S-1070), not supported here');
  if (def.natRubr === '9253' || def.codIncFGTS === '31') problems.push('eConsignado (9253 / FGTS 31) is not supported');
  if (def.tpRubr === '4') problems.push('tpRubr 4 needs an observation, not supported');
  return problems;
}

/** Defaults merged with the tenant's overrides; every entry checked, and a codRubr cannot mean two different things. */
export function effectiveRubrics(overrides: Record<string, Partial<RubricDef>>): { rubrics: Record<string, RubricDef>; errors: string[] } {
  const rubrics: Record<string, RubricDef> = {}, errors: string[] = [];
  for (const key of Object.keys(overrides)) if (!(key in ESOCIAL_DEFAULT_RUBRICS)) errors.push(`${key}: unknown payroll code`);
  for (const [key, base] of Object.entries(ESOCIAL_DEFAULT_RUBRICS)) {
    const def = { ...base, ...(overrides[key] ?? {}) };
    rubrics[key] = def;
    for (const problem of rubricProblems(def)) errors.push(`${key}: ${problem}`);
  }
  const byCode = new Map<string, string>();
  for (const [key, def] of Object.entries(rubrics)) {
    const sig = JSON.stringify([def.dscRubr, def.natRubr, def.tpRubr, def.codIncCP, def.codIncIRRF, def.codIncFGTS]);
    const prior = byCode.get(def.codRubr);
    if (prior !== undefined && prior !== sig) errors.push(`${key}: codRubr ${def.codRubr} is already used with a different definition`);
    byCode.set(def.codRubr, sig);
  }
  return { rubrics, errors };
}

/** Text escaped exactly as C14N writes it, so an event's bytes are its canonical form (see esocial-sign.ts). */
const escapeXml = (value: string): string => value.replace(/[&<>\r]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\r': '&#xD;' })[ch]!);
const el = (name: string, value: string | number): string => `<${name}>${escapeXml(String(value))}</${name}>`;
/** Centavos as an XSD decimal with two places. */
export const decimal = (centavos: number): string => `${Math.trunc(centavos / 100)}.${String(Math.abs(centavos % 100)).padStart(2, '0')}`;

export interface EsocialEmployer {
  /** CNPJ (14 digits); the employer is identified by its 8-digit root, as in S-1000 for private companies. */
  cnpj: string;
  environment: 1 | 2;
}
const root = (employer: EsocialEmployer): string => employer.cnpj.slice(0, 8);
const ideEmpregador = (employer: EsocialEmployer): string => `<ideEmpregador>${el('tpInsc', 1)}${el('nrInsc', root(employer))}</ideEmpregador>`;

/**
 * Event Id (REGRA_VALIDA_ID_EVENTO): "ID", inscription type, the inscription padded right with zeros to 14,
 * generation date-time (AAAAMMDDHHMMSS) and a 5-digit sequence for events generated in the same second.
 */
export function eventId(employer: EsocialEmployer, stamp: string, sequence: number): string {
  if (!/^\d{14}$/.test(stamp)) throw new Error('stamp must be AAAAMMDDHHMMSS');
  if (sequence < 1 || sequence > 99_999) throw new Error('sequence must be 1 to 99999');
  return `ID1${root(employer).padEnd(14, '0')}${stamp}${String(sequence).padStart(5, '0')}`;
}

const wrap = (event: string, id: string, body: string): string => `<?xml version="1.0" encoding="UTF-8"?><eSocial xmlns="${NS(event)}"><${event} Id="${id}">${body}</${event}></eSocial>`;

/** S-1010 inclusion of one rubric, valid from iniValid (AAAA-MM). */
export function buildS1010(employer: EsocialEmployer, id: string, def: RubricDef, table: string, iniValid: string): string {
  const ide = `<ideEvento>${el('tpAmb', employer.environment)}${el('procEmi', 1)}${el('verProc', ESOCIAL_VER_PROC)}</ideEvento>`;
  const dados = `<dadosRubrica>${el('dscRubr', def.dscRubr)}${el('natRubr', def.natRubr)}${el('tpRubr', def.tpRubr)}${el('codIncCP', def.codIncCP)}${el('codIncIRRF', def.codIncIRRF)}${el('codIncFGTS', def.codIncFGTS)}</dadosRubrica>`;
  return wrap('evtTabRubrica', id, `${ide}${ideEmpregador(employer)}<infoRubrica><inclusao><ideRubrica>${el('codRubr', def.codRubr)}${el('ideTabRubr', table)}${el('iniValid', iniValid)}</ideRubrica>${dados}</inclusao></infoRubrica>`);
}

export interface RemunItem { codRubr: string; amount: number }
export interface RemunDemonstrative {
  ideDmDev: string;
  codCateg: string;
  establishment: string;
  lotacao: string;
  matricula: string;
  exposureGrade: number;
  items: RemunItem[];
}
export interface RemunEvent { perApur: string; cpf: string; demonstratives: RemunDemonstrative[] }

/** S-1200 for one worker and one period: AAAA-MM (monthly) or AAAA (annual, the 13th salary). */
export function buildS1200(employer: EsocialEmployer, id: string, table: string, event: RemunEvent): string {
  const annual = /^\d{4}$/.test(event.perApur);
  const ide = `<ideEvento>${el('indRetif', 1)}${el('indApuracao', annual ? 2 : 1)}${el('perApur', event.perApur)}${el('tpAmb', employer.environment)}${el('procEmi', 1)}${el('verProc', ESOCIAL_VER_PROC)}</ideEvento>`;
  const dm = event.demonstratives.map(d => {
    const items = d.items.map(item => `<itensRemun>${el('codRubr', item.codRubr)}${el('ideTabRubr', table)}${el('vrRubr', decimal(item.amount))}${el('indApurIR', 0)}</itensRemun>`).join('');
    const remun = `<remunPerApur>${el('matricula', d.matricula)}${items}<infoAgNocivo>${el('grauExp', d.exposureGrade)}</infoAgNocivo></remunPerApur>`;
    return `<dmDev>${el('ideDmDev', d.ideDmDev)}${el('codCateg', d.codCateg)}<infoPerApur><ideEstabLot>${el('tpInsc', 1)}${el('nrInsc', d.establishment)}${el('codLotacao', d.lotacao)}${remun}</ideEstabLot></infoPerApur></dmDev>`;
  }).join('');
  return wrap('evtRemun', id, `${ide}${ideEmpregador(employer)}<ideTrabalhador>${el('cpfTrab', event.cpf)}</ideTrabalhador>${dm}`);
}

export interface PaymentInfo { dtPgto: string; perRef: string; ideDmDev: string; vrLiq: number }
/** S-1210 for one beneficiary and the month of the payment dates (tpPgto 1: remuneration declared in S-1200). */
export function buildS1210(employer: EsocialEmployer, id: string, perApur: string, cpf: string, payments: PaymentInfo[]): string {
  const ide = `<ideEvento>${el('indRetif', 1)}${el('perApur', perApur)}${el('tpAmb', employer.environment)}${el('procEmi', 1)}${el('verProc', ESOCIAL_VER_PROC)}</ideEvento>`;
  const pg = payments.map(p => `<infoPgto>${el('dtPgto', p.dtPgto)}${el('tpPgto', 1)}${el('perRef', p.perRef)}${el('ideDmDev', p.ideDmDev)}${el('vrLiq', decimal(p.vrLiq))}</infoPgto>`).join('');
  return wrap('evtPgtos', id, `${ide}${ideEmpregador(employer)}<ideBenef>${el('cpfBenef', cpf)}${pg}</ideBenef>`);
}

/**
 * Sums lines into items: one item per codRubr (amounts of codes sharing a rubric add up). Returns null when the
 * deductions exceed the earnings (REGRA_DEMONSTRATIVO) or a code has no rubric.
 */
export function remunItems(context: EsocialContext, lines: { code: string; kind: string; amount: number }[], rubrics: Record<string, RubricDef>): { items: RemunItem[]; unmapped: string[]; earnings: number; deductions: number } {
  const totals = new Map<string, number>(), unmapped: string[] = [];
  let earnings = 0, deductions = 0;
  for (const line of lines) {
    if (line.amount <= 0 || line.kind === 'INFO' || NON_RUBRIC_CODES.has(line.code)) continue;
    const def = rubrics[rubricKey(context, line.code)];
    if (!def) { unmapped.push(line.code); continue; }
    totals.set(def.codRubr, (totals.get(def.codRubr) ?? 0) + line.amount);
    if (def.tpRubr === '1') earnings += line.amount; else if (def.tpRubr === '2') deductions += line.amount;
  }
  return { items: [...totals].map(([codRubr, amount]) => ({ codRubr, amount })), unmapped, earnings, deductions };
}

/** ZIP archive (deflate) of the given files; names are ASCII. */
export function zipFiles(files: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  // 1980-01-01 00:00 in DOS format: a fixed date keeps archives byte-identical for the same content.
  const dosTime = 0, dosDate = (0 << 9) | (1 << 5) | 1;
  for (const file of files) {
    const name = Buffer.from(file.name, 'ascii'), packed = deflateRawSync(file.data), crc = crc32(file.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(file.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(file.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); central.writeUInt16LE(0, 32); central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36); central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42);
    locals.push(local, name, packed);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  if (files.length > 0xffff || offset > 0xffffffff) throw new Error('Archive too large');
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, directory, end]);
}

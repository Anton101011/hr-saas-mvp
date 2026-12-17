/**
 * Itaú SISPAG remittance (CNAB 240) for salary payments, and its return file.
 *
 * Positions follow "SISPAG – Layout de Arquivos, CNAB versão 085" (Banco Itaú, outubro/2020): header de arquivo layout
 * 080, header de lote layout 040, segmento A for credit in account / TED / PIX Transferência, segmento B for PIX by key.
 * Every record is 240 characters; numeric fields are zero-padded on the left, alphanumeric fields are upper-case ASCII
 * padded with blanks on the right. Records are separated by CRLF.
 */

export const ITAU_BANK = '341';
export const ITAU_FILE_LAYOUT = '080';
export const ITAU_LOT_LAYOUT = '040';
const RECORD = 240;

/** SISPAG "forma de pagamento" (Nota 5) used for payroll. */
export type ItauForm = '01' | '05' | '41' | '45';
export const ITAU_FORM_LABEL: Record<ItauForm, string> = { '01': 'Crédito em conta corrente no Itaú', '05': 'Crédito em poupança no Itaú', '41': 'TED – outro titular', '45': 'PIX Transferência' };
/** Account kinds a payee can hold; PAYMENT is a "conta pagamento" at a payment institution. */
export type PayeeAccountType = 'CHECKING' | 'SAVINGS' | 'PAYMENT';
export type PixKeyType = 'PHONE' | 'EMAIL' | 'CPF_CNPJ' | 'RANDOM';
/** Nota 37. */
const PIX_KEY_CODE: Record<PixKeyType, string> = { PHONE: '01', EMAIL: '02', CPF_CNPJ: '03', RANDOM: '04' };
/** Nota 36: PIX transfer by account data. */
const PIX_ACCOUNT_CODE: Record<PayeeAccountType, string> = { CHECKING: '01', SAVINGS: '03', PAYMENT: 'PG' };
/** Nota 13, histórico variável in the payee's statement (needs code 1707 in the lot header and the service contracted). */
export type ItauStatementHistory = 'HP01' | 'HP02' | 'HP03' | 'HP07';

export interface ItauCompany {
  /** CNPJ (14 digits) or CPF (11 digits) of the debited company. */
  document: string;
  name: string;
  /** Itaú branch, 4 digits. */
  branch: string;
  /** Itaú account, up to 5 digits, without its DAC. */
  account: string;
  accountDigit: string;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  city?: string | null;
  zip?: string | null;
  state?: string | null;
}

export interface ItauPayment {
  /** "Seu número": the company's own id for the payment, echoed in the return file. */
  ref: string;
  name: string;
  cpf: string;
  /** Centavos, positive. */
  amount: number;
  bankCode: string | null;
  branch: string | null;
  account: string | null;
  accountDigit: string | null;
  accountType: PayeeAccountType | null;
  ispb?: string | null;
  pixKeyType?: PixKeyType | null;
  pixKey?: string | null;
  history?: ItauStatementHistory | null;
}

export interface ItauLot {
  /** "Tipo de pagamento" (Nota 4): 30 salários, 20 fornecedores, 98 diversos. */
  paymentType: string;
  form: ItauForm;
  payments: ItauPayment[];
}

export interface ItauRemittanceInput {
  company: ItauCompany;
  /** Payment day, YYYY-MM-DD. */
  paymentDate: string;
  /** Generation stamp in the company's local time: DDMMAAAA and HHMMSS. */
  generatedDate: string;
  generatedTime: string;
  lots: ItauLot[];
  /** Ask Itaú to print the HPxx history in the payee's statement (tipo 30, forma 01 only; must be contracted). */
  statementHistory?: boolean;
}

export interface ItauRemittance {
  content: string;
  records: number;
  lots: number;
  payments: number;
  /** Centavos. */
  total: number;
}

const DIGITS = /^\d+$/;

/** Upper-case ASCII without accents; anything else becomes a blank. */
export function cnabText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 .,/\-@_&+()]/g, ' ').replace(/\s+/g, ' ').trim();
}
const alpha = (value: string | null | undefined, length: number): string => cnabText(value).slice(0, length).padEnd(length, ' ');
/** Exact alphanumeric content (PIX keys, references): never altered, only checked and padded. */
const raw = (value: string, length: number, field: string): string => {
  if (value.length > length || !/^[\x20-\x7e]*$/.test(value)) throw new Error(`${field} does not fit X(${length})`);
  return value.padEnd(length, ' ');
};
const num = (value: string | number, length: number, field: string): string => {
  const text = typeof value === 'number' ? String(value) : value;
  if (!DIGITS.test(text) || text.length > length) throw new Error(`${field} does not fit 9(${length}): ${text}`);
  return text.padStart(length, '0');
};
const blanks = (length: number): string => ' '.repeat(length);
const zeros = (length: number): string => '0'.repeat(length);
const ddmmyyyy = (day: string): string => `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;
const record = (parts: string[], kind: string): string => {
  const line = parts.join('');
  if (line.length !== RECORD) throw new Error(`${kind} record has ${line.length} characters instead of ${RECORD}`);
  return line;
};
const documentType = (document: string): string => {
  if (document.length === 11) return '1';
  if (document.length === 14 && DIGITS.test(document)) return '2';
  throw new Error('Company document must be an 11-digit CPF or a numeric 14-digit CNPJ (the SISPAG field is numeric)');
};

function companyBlock(company: ItauCompany): string {
  return [num(company.branch, 5, 'company branch'), blanks(1), num(company.account, 12, 'company account'), blanks(1), num(company.accountDigit, 1, 'company account DAC')].join('');
}

function fileHeader(input: ItauRemittanceInput): string {
  const c = input.company;
  return record([
    ITAU_BANK, '0000', '0', blanks(6), ITAU_FILE_LAYOUT, documentType(c.document), num(c.document, 14, 'company document'), blanks(20),
    companyBlock(c), alpha(c.name, 30), alpha('BANCO ITAU SA', 30), blanks(10), '1', num(input.generatedDate, 8, 'generation date'),
    num(input.generatedTime, 6, 'generation time'), zeros(9), zeros(5), blanks(69),
  ], 'Header de arquivo');
}

function lotHeader(input: ItauRemittanceInput, lot: ItauLot, lotNo: number, history: boolean): string {
  const c = input.company;
  return record([
    ITAU_BANK, num(lotNo, 4, 'lot'), '1', 'C', num(lot.paymentType, 2, 'payment type'), lot.form, ITAU_LOT_LAYOUT, blanks(1),
    documentType(c.document), num(c.document, 14, 'company document'), history ? '1707' : blanks(4), blanks(16), companyBlock(c), alpha(c.name, 30),
    blanks(30), blanks(10), alpha(c.street, 30), num(c.number || '0', 5, 'company address number'),
    alpha(c.complement, 15), alpha(c.city, 20), num(c.zip || '0', 8, 'company CEP'), alpha(c.state, 2), blanks(8), blanks(10),
  ], 'Header de lote');
}

/** Nota 11: positions 024–043 of segmento A. */
function payeeAccount(form: ItauForm, payment: ItauPayment): string {
  if (form === '45' && !payment.account) return blanks(20);
  const branch = payment.branch ?? '', account = payment.account ?? '', digit = payment.accountDigit ?? '';
  if (form === '01' || form === '05') return ['0', num(branch, 4, 'Itaú branch'), blanks(1), zeros(6), num(account, 6, 'Itaú account'), blanks(1), num(digit, 1, 'Itaú account DAC')].join('');
  if (payment.accountType === 'PAYMENT') return num(`${account}${digit}`, 20, 'payment account');
  if (!/^[0-9A-Z]{1,2}$/.test(digit)) throw new Error('Account check digit must have 1 or 2 characters');
  return [num(branch, 5, 'branch'), blanks(1), num(account, 12, 'account'), digit.padStart(2, ' ')].join('');
}

function segmentA(input: ItauRemittanceInput, lot: ItauLot, lotNo: number, seq: number, payment: ItauPayment, history: boolean): string {
  if (!Number.isInteger(payment.amount) || payment.amount <= 0) throw new Error(`Amount of ${payment.ref} must be a positive number of centavos`);
  const pix = lot.form === '45', byKey = pix && !payment.account;
  const bank = byKey ? zeros(3) : num(lot.form === '01' || lot.form === '05' ? ITAU_BANK : payment.bankCode ?? '', 3, 'payee bank');
  const paymentAccount = !pix && lot.form === '41' && payment.accountType === 'PAYMENT';
  const transferType = pix ? (byKey ? '04' : PIX_ACCOUNT_CODE[payment.accountType ?? 'CHECKING']) : paymentAccount ? 'PG' : blanks(2);
  const ispb = !byKey && payment.ispb ? num(payment.ispb, 8, 'ISPB') : blanks(8);
  return record([
    ITAU_BANK, num(lotNo, 4, 'lot'), '3', num(seq, 5, 'record'), 'A', '000', pix ? '009' : zeros(3), bank, payeeAccount(lot.form, payment),
    alpha(payment.name, 30), raw(payment.ref, 20, 'Seu número'), ddmmyyyy(input.paymentDate), 'REA', ispb, transferType, zeros(5),
    num(payment.amount, 15, 'amount'), blanks(15), paymentAccount && payment.branch ? num(payment.branch, 5, 'payment account branch') : blanks(5),
    zeros(8), zeros(15), history && payment.history ? payment.history.padEnd(20, ' ') : blanks(20), zeros(6), num(payment.cpf, 14, 'payee CPF'),
    blanks(2), lot.form === '41' ? '00004' : blanks(5), blanks(5), '0', blanks(10),
  ], 'Segmento A');
}

/** Segmento B for PIX by key (mandatory in that model). */
function segmentBPix(lotNo: number, seq: number, payment: ItauPayment): string {
  if (!payment.pixKeyType || !payment.pixKey) throw new Error(`PIX key missing for ${payment.ref}`);
  return record([
    ITAU_BANK, num(lotNo, 4, 'lot'), '3', num(seq, 5, 'record'), 'B', PIX_KEY_CODE[payment.pixKeyType], blanks(1), '1', num(payment.cpf, 14, 'payee CPF'),
    blanks(30), blanks(65), raw(payment.pixKey, 100, 'PIX key'), blanks(3), blanks(10),
  ], 'Segmento B');
}

function lotTrailer(lotNo: number, records: number, total: number): string {
  return record([ITAU_BANK, num(lotNo, 4, 'lot'), '5', blanks(9), num(records, 6, 'lot records'), num(total, 18, 'lot total'), zeros(18), blanks(171), blanks(10)], 'Trailer de lote');
}

/**
 * Builds the remittance. A lot holds one tipo and one forma (manual 2.2); PIX lots must travel in a file of their own,
 * so a file mixing PIX with other forms is refused.
 */
export function buildItauRemittance(input: ItauRemittanceInput): ItauRemittance {
  const lots = input.lots.filter(lot => lot.payments.length);
  if (!lots.length) throw new Error('No payments to send');
  if (lots.some(lot => lot.form === '45') && lots.some(lot => lot.form !== '45')) throw new Error('PIX payments must be sent in a separate file');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate)) throw new Error('Payment date must be YYYY-MM-DD');
  const lines = [fileHeader(input)];
  let payments = 0, total = 0;
  lots.forEach((lot, index) => {
    const lotNo = index + 1, history = !!input.statementHistory && lot.paymentType === '30' && lot.form === '01';
    const body: string[] = [];
    let lotTotal = 0;
    for (const payment of lot.payments) {
      body.push(segmentA(input, lot, lotNo, body.length + 1, payment, history));
      if (lot.form === '45' && !payment.account) body.push(segmentBPix(lotNo, body.length + 1, payment));
      lotTotal += payment.amount;
    }
    if (body.length + 2 > 999_999) throw new Error('A SISPAG lot holds at most 999,999 records');
    lines.push(lotHeader(input, lot, lotNo, history), ...body, lotTrailer(lotNo, body.length + 2, lotTotal));
    payments += lot.payments.length;
    total += lotTotal;
  });
  lines.push(record([ITAU_BANK, '9999', '9', blanks(9), num(lots.length, 6, 'file lots'), num(lines.length + 1, 6, 'file records'), blanks(211)], 'Trailer de arquivo'));
  return { content: `${lines.join('\r\n')}\r\n`, records: lines.length, lots: lots.length, payments, total };
}

// ---------- return file ----------

export type ItauReturnStatus = 'PAID' | 'SCHEDULED' | 'REJECTED' | 'RETURNED' | 'CANCELLED';
/** Nota 8, the codes the payroll needs to tell apart; any other code is a rejection with that reason. */
export const ITAU_OCCURRENCES: Record<string, string> = {
  '00': 'Pagamento efetuado', BD: 'Pagamento agendado', BE: 'Pagamento agendado com forma alterada para OP', CE: 'Pagamento cancelado',
  DV: 'DOC/TED devolvido pelo banco favorecido', AE: 'Data de pagamento alterada', AG: 'Número do lote inválido', AH: 'Número sequencial do registro no lote inválido',
  AJ: 'Tipo de movimento inválido', AL: 'Código do banco favorecido inválido', AM: 'Agência do favorecido inválida', AN: 'Conta corrente do favorecido inválida',
  AO: 'Nome do favorecido inválido', AP: 'Data de pagamento inválida', AR: 'Valor inválido', BI: 'CPF/CNPJ do favorecido inválido', CD: 'CPF/CNPJ divergente do cadastrado',
  CN: 'Conta não cadastrada', CK: 'Tipo de inscrição inválida', HA: 'Erro no lote', HM: 'Erro no header de arquivo', IM: 'Tipo x forma não compatível',
};

export interface ItauReturnPayment {
  ref: string;
  lot: number;
  /** Centavos. */
  amount: number;
  effectiveAmount: number;
  /** YYYY-MM-DD or null. */
  effectiveDate: string | null;
  bankRef: string | null;
  occurrences: string[];
  status: ItauReturnStatus;
}

export interface ItauReturn {
  companyDocument: string;
  generatedDate: string | null;
  payments: ItauReturnPayment[];
  /** Lot-level occurrences other than 00/BD (the lot header carries them). */
  lotErrors: { lot: number; occurrences: string[] }[];
}

const codes = (field: string): string[] => (field.match(/.{1,2}/g) ?? []).map(code => code.trim()).filter(Boolean);
const isoDate = (field: string): string | null => /^\d{8}$/.test(field) && field !== '00000000' ? `${field.slice(4, 8)}-${field.slice(2, 4)}-${field.slice(0, 2)}` : null;
const cents = (field: string): number => DIGITS.test(field) ? Number(field) : 0;

/** Classifies a payment from its occurrence codes; "00" wins, then a refund, a cancellation and the scheduling codes. */
export function classifyOccurrences(occurrences: string[]): ItauReturnStatus {
  if (occurrences.includes('DV')) return 'RETURNED';
  if (occurrences.includes('00')) return 'PAID';
  if (occurrences.includes('CE')) return 'CANCELLED';
  if (occurrences.length && occurrences.every(code => code === 'BD' || code === 'BE' || code === 'AE')) return 'SCHEDULED';
  return 'REJECTED';
}

/** Parses an Itaú SISPAG return file (arquivo-código 2). Throws on anything that is not one. */
export function parseItauReturn(content: string): ItauReturn {
  const lines = content.split(/\r?\n/).map(line => line.replace(/\r$/, '')).filter(line => line.trim().length);
  if (!lines.length) throw new Error('The return file is empty');
  const bad = lines.findIndex(line => line.length < RECORD);
  if (bad >= 0) throw new Error(`Line ${bad + 1} has ${lines[bad].length} characters instead of ${RECORD}`);
  const header = lines[0];
  if (header.slice(0, 3) !== ITAU_BANK || header[7] !== '0') throw new Error('Not an Itaú SISPAG file (header de arquivo missing)');
  if (header[142] !== '2') throw new Error('This is a remittance, not a return file (arquivo-código must be 2)');
  const result: ItauReturn = { companyDocument: header[17] === '1' ? header.slice(21, 32) : header.slice(18, 32), generatedDate: isoDate(header.slice(143, 151)), payments: [], lotErrors: [] };
  for (const line of lines.slice(1)) {
    const type = line[7], lot = Number(line.slice(3, 7));
    if (type === '1') {
      const occurrences = codes(line.slice(230, 240)).filter(code => code !== '00' && code !== 'BD');
      if (occurrences.length) result.lotErrors.push({ lot, occurrences });
    } else if (type === '3' && line[13] === 'A') {
      const occurrences = codes(line.slice(230, 240));
      result.payments.push({
        ref: line.slice(73, 93).trimEnd(), lot, amount: cents(line.slice(119, 134)), effectiveAmount: cents(line.slice(162, 177)),
        effectiveDate: isoDate(line.slice(154, 162)), bankRef: line.slice(134, 149).trim() || null, occurrences, status: classifyOccurrences(occurrences),
      });
    }
  }
  return result;
}

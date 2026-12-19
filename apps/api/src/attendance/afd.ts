/**
 * AFD (Arquivo Fonte de Dados) — pure reader for time-clock files and writer for our own REP-P.
 * Reader: Portaria 671/2021 Anexo V layout 003 (REP-C/REP-A type 3 marks, REP-P type 7 marks) and the older
 * Portaria 1510/2009 layout (type 3 marks keyed by PIS) still produced by REP-C devices certified under it.
 * NSR is one sequence over all record types of a device, so continuity is checked on every record.
 */
import { createHash } from 'node:crypto';
import { zonedInstant, zoneOffsetMinutes } from './time-engine';

export type AfdFormat = '671' | '1510';
export interface AfdHeader { format: AfdFormat; employerDocument: string; serialNumber: string }
export interface AfdMark { line: number; nsr: number; markedAt: Date; document: string; format: AfdFormat; hash: string }
export interface AfdIssue { line: number; code: 'BAD_LENGTH' | 'BAD_DATE' | 'BAD_NSR' | 'NSR_GAP' | 'NSR_ORDER' | 'CRC_MISMATCH' | 'UNKNOWN_TYPE' }
export interface AfdRead { header: AfdHeader | null; marks: AfdMark[]; firstNsr: number | null; lastNsr: number | null; records: number; errors: AfdIssue[]; warnings: AfdIssue[] }

export const AFD_SIGNATURE_LINE: string = 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100, ' ');

/** CRC-16/KERMIT (CCITT-TRUE), uppercase hex; MTE check value: "123456789" → "2189". */
export function crc16Kermit(input: string): string {
  let crc = 0;
  for (const byte of Buffer.from(input, 'latin1')) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const validCalendar = (y: number, m: number, d: number, h: number, min: number): boolean => {
  const at = new Date(Date.UTC(y, m - 1, d, h, min));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d && h < 24 && min < 60;
};
/** "AAAA-MM-ddThh:mm:00-0300" → instant; null when malformed. */
export function parseAfdDateTime(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):00([+-])(\d{2})(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = [1, 2, 3, 4, 5].map(i => Number(m[i]));
  if (!validCalendar(y, mo, d, h, mi) || Number(m[8]) > 59) return null;
  const offset = (m[6] === '-' ? -1 : 1) * (Number(m[7]) * 60 + Number(m[8]));
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - offset * 60_000);
}
/** Portaria 1510: "ddmmaaaa" + "hhmm" in the device's local time. */
function parse1510DateTime(date: string, time: string, zone: string): Date | null {
  if (!/^\d{8}$/.test(date) || !/^\d{4}$/.test(time)) return null;
  const d = Number(date.slice(0, 2)), mo = Number(date.slice(2, 4)), y = Number(date.slice(4)), h = Number(time.slice(0, 2)), mi = Number(time.slice(2));
  if (!validCalendar(y, mo, d, h, mi)) return null;
  return zonedInstant(`${y}-${date.slice(2, 4)}-${date.slice(0, 2)}`, h * 60 + mi, zone);
}

const digits11 = (value: string): string => value.replace(/\D/g, '').slice(-11).padStart(11, '0');

/** Reads only the header (record type 1) so the caller can find the device and its time zone first. */
export function readAfdHeader(text: string): AfdHeader | null {
  const first = text.split(/\r?\n/).find(line => line.trim());
  if (!first || !first.startsWith('0000000001')) return null;
  // 671: 302 chars (document type, CNPJ/CPF 14, CNO 14, name 150, serial 17 …). 1510: 232 chars (… CEI 12, name 150, serial 17).
  const format: AfdFormat | null = first.length >= 300 ? '671' : first.length >= 230 ? '1510' : null;
  if (!format) return null;
  const document = first.slice(11, 25).trim();
  return { format, employerDocument: first[10] === '2' ? document.slice(-11) : document, serialNumber: (format === '671' ? first.slice(189, 206) : first.slice(187, 204)).trim() };
}

/**
 * Parses a whole AFD file or a pushed fragment of AFD records. `zone` is the device time zone, used only for
 * Portaria 1510 marks, which carry no UTC offset. CRC is verified with CRC-16/KERMIT; REP-C makers may use another
 * CRC-16 variant, so a mismatch is a warning, not a rejection (the device's own CAdES signature is the proof).
 */
export function parseAfd(text: string, zone: string): AfdRead {
  const out: AfdRead = { header: readAfdHeader(text), marks: [], firstNsr: null, lastNsr: null, records: 0, errors: [], warnings: [] };
  let previous: number | null = null;
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.replace(/\s+$/, ''), number = index + 1;
    if (!line || line.startsWith('ASSINATURA') || line.startsWith('999999999') || line.startsWith('000000000')) return;
    if (!/^\d{9}$/.test(line.slice(0, 9))) { out.errors.push({ line: number, code: 'BAD_NSR' }); return; }
    const nsr = Number(line.slice(0, 9)), type = line[9];
    if (!'234567'.includes(type)) { out.errors.push({ line: number, code: 'UNKNOWN_TYPE' }); return; }
    if (previous !== null && nsr !== previous + 1) out.errors.push({ line: number, code: nsr > previous ? 'NSR_GAP' : 'NSR_ORDER' });
    if (previous === null || nsr > previous) previous = nsr;
    out.firstNsr ??= nsr; out.lastNsr = Math.max(out.lastNsr ?? 0, nsr); out.records++;
    const hash = createHash('sha256').update(line).digest('hex');
    if (type === '3' && line.length === 50) {
      if (crc16Kermit(line.slice(0, 46)) !== line.slice(46, 50).toUpperCase()) out.warnings.push({ line: number, code: 'CRC_MISMATCH' });
      const markedAt = parseAfdDateTime(line.slice(10, 34));
      if (!markedAt) { out.errors.push({ line: number, code: 'BAD_DATE' }); return; }
      out.marks.push({ line: number, nsr, markedAt, document: digits11(line.slice(34, 46)), format: '671', hash });
    } else if (type === '3' && line.length === 34) {
      const markedAt = parse1510DateTime(line.slice(10, 18), line.slice(18, 22), zone);
      if (!markedAt) { out.errors.push({ line: number, code: 'BAD_DATE' }); return; }
      out.marks.push({ line: number, nsr, markedAt, document: digits11(line.slice(22, 34)), format: '1510', hash });
    } else if (type === '7' && line.length === 137) {
      const markedAt = parseAfdDateTime(line.slice(10, 34));
      if (!markedAt) { out.errors.push({ line: number, code: 'BAD_DATE' }); return; }
      out.marks.push({ line: number, nsr, markedAt, document: digits11(line.slice(34, 46)), format: '671', hash });
    } else if (type === '3' || type === '7') out.errors.push({ line: number, code: 'BAD_LENGTH' });
    // Types 2, 4, 5, 6 (employer, clock adjustment, employee, sensitive events) only advance the NSR.
  });
  return out;
}

export interface RepPAfdInput {
  employerDocument: string; employerName: string; inpiRegistration: string; zone: string; from: string; to: string; generatedAt: Date;
  marks: { nsr: number; markedAt: Date; recordedAt: Date; cpf: string; source: string; online: boolean }[];
}

/** AFD of our REP-P (Portaria 671 Anexo V, layout 003): header with CRC, type 7 marks hash-chained, trailer, signature marker. */
export function buildRepPAfd(input: RepPAfdInput): string {
  const pad = (value: string | number, size: number, fill = '0') => String(value).padStart(size, fill).slice(-size);
  const text = (value: string, size: number) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').padEnd(size, ' ').slice(0, size);
  const stamp = (at: Date) => {
    const minutes = zoneOffsetMinutes(at, input.zone), abs = Math.abs(minutes);
    return `${new Date(at.getTime() + minutes * 60_000).toISOString().slice(0, 16)}:00${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60), 2)}${pad(abs % 60, 2)}`;
  };
  const collector = (source: string) => ({ MOBILE: '01', WEB: '02', KIOSK: '03' }[source] ?? '05');
  // MTE FAQ Q49: INPI number keeps only its digits, left-aligned with spaces on the right.
  const inpi = input.inpiRegistration.replace(/\D/g, '').padEnd(17, ' ').slice(0, 17);
  const header = ['000000000', '1', input.employerDocument.length === 11 ? '2' : '1', pad(input.employerDocument, 14), pad('', 14, ' '), text(input.employerName, 150), inpi, input.from, input.to, stamp(input.generatedAt), '003', '1', pad('', 14), text('Northstar HR REP-P', 30)].join('');
  const lines = [header + crc16Kermit(header)];
  let previous = '';
  for (const mark of input.marks) {
    const body = [pad(mark.nsr, 9), '7', stamp(mark.markedAt), pad(mark.cpf, 12), stamp(mark.recordedAt), collector(mark.source), mark.online ? '0' : '1'].join('');
    previous = createHash('sha256').update(body + previous).digest('hex');
    lines.push(body + previous);
  }
  lines.push(['999999999', pad(0, 9), pad(0, 9), pad(0, 9), pad(0, 9), pad(0, 9), pad(input.marks.length, 9), '9'].join(''));
  lines.push(AFD_SIGNATURE_LINE);
  return lines.join('\r\n') + '\r\n';
}

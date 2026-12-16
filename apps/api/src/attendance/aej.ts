/**
 * AEJ — Arquivo Eletrônico de Jornada (Portaria MTP 671/2021, Anexo VI; MTE layout "versaoAej" 002).
 * Pure text builder, no I/O. Rules from the official layout:
 *  - ISO 8859-1 text, one record per line ending in CR LF, no blank lines;
 *  - fields separated by "|" (none after the last field);
 *  - D = "AAAA-MM-dd", H = "hhmm", DH = "AAAA-MM-ddThh:mm:00ZZZZZ" (e.g. 2021-04-27T16:44:00-0300);
 *  - records 01, 02, 03, 04, 05, 06, 07, 08, 99, then the 100-character signature marker line; the CAdES
 *    signature itself travels in a detached .p7s file.
 */
import { zoneOffsetMinutes } from './time-engine';

export const AEJ_VERSION = '002';
export const AEJ_SIGNATURE_LINE: string = 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100, ' ');

export type AejMarkKind = 'E' | 'S' | 'D';
/** O original REP mark, I included manually, P pre-assigned, X exception-based, T other source. */
export type AejMarkSource = 'O' | 'I' | 'P' | 'X' | 'T';
/** 1 DSR, 2 unjustified absence, 3 time-bank movement, 4 holiday compensation day off. */
export type AejAbsenceType = 1 | 2 | 3 | 4;

export interface AejEmployer { document: string; name: string; caepf?: string | null; cno?: string | null }
export interface AejRep { id: number; type: 1 | 2 | 3; number: string }
export interface AejLink { id: number; cpf: string; name: string; esocialRegistration?: string | null }
export interface AejSchedule { code: string; durationMinutes: number; pairs: [string, string][] }
export interface AejMark { linkId: number; at: Date; zone: string; repId: number | null; kind: AejMarkKind; seq: number; source: AejMarkSource; scheduleCode: string | null; reason: string | null }
export interface AejAbsence { linkId: number; type: AejAbsenceType; date: string; minutes?: number; bankMove?: 1 | 2 }
export interface AejProgram { name: string; version: string; developerDocument: string; developerName: string; developerEmail: string }
export interface AejInput {
  employer: AejEmployer; from: string; to: string; generatedAt: Date; zone: string;
  reps: AejRep[]; links: AejLink[]; schedules: AejSchedule[]; marks: AejMark[]; absences: AejAbsence[]; program: AejProgram;
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** Latin-1 safe text: no field separator or line breaks, characters outside ISO 8859-1 replaced by "?". */
export function aejText(value: string, max: number): string {
  return value.replace(/[|\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?').trim().slice(0, max);
}

/** DH field in the instant's local offset for `zone`. */
export function aejDateTime(at: Date, zone: string): string {
  const offset = zoneOffsetMinutes(at, zone), local = new Date(at.getTime() + offset * 60_000);
  const sign = offset < 0 ? '-' : '+', abs = Math.abs(offset);
  return `${local.toISOString().slice(0, 16)}:00${sign}${pad2(Math.floor(abs / 60))}${pad2(abs % 60)}`;
}

/** "HH:mm" → "hhmm". */
export const aejHour = (clock: string): string => clock.replace(':', '');

const documentType = (document: string): '1' | '2' => document.length === 11 ? '2' : '1';
const line = (fields: (string | number | null | undefined)[]): string => fields.map(field => field === null || field === undefined ? '' : String(field)).join('|');

/**
 * Labels one work day's marks: valid marks alternate entry/exit in time order and share the pair number;
 * disregarded ones are "D" and carry the pair number they fall into. Exposed for the service and for tests.
 */
export function labelDayMarks<T extends { at: Date; valid: boolean }>(marks: T[]): (T & { kind: AejMarkKind; seq: number })[] {
  let validCount = 0;
  return [...marks].sort((a, b) => a.at.getTime() - b.at.getTime()).map(mark => {
    const seq = Math.floor(validCount / 2) + 1;
    if (!mark.valid) return { ...mark, kind: 'D' as const, seq };
    const kind: AejMarkKind = validCount % 2 === 0 ? 'E' : 'S';
    validCount += 1;
    return { ...mark, kind, seq };
  });
}

export function buildAej(input: AejInput): string {
  const lines: string[] = [];
  const counts: Record<string, number> = { '01': 0, '02': 0, '03': 0, '04': 0, '05': 0, '06': 0, '07': 0, '08': 0 };
  const push = (type: string, fields: (string | number | null | undefined)[]): void => { lines.push(line([type, ...fields])); counts[type] += 1; };

  push('01', [documentType(input.employer.document), input.employer.document, input.employer.caepf ?? '', input.employer.cno ?? '', aejText(input.employer.name, 150), input.from, input.to, aejDateTime(input.generatedAt, input.zone), AEJ_VERSION]);
  // nrRep (17 N): INPI registration digits for REP-P, zero-filled on the left; left empty when not registered yet.
  for (const rep of input.reps) { const digits = rep.number.replace(/\D/g, ''); push('02', [rep.id, rep.type, digits ? digits.padStart(17, '0').slice(-17) : '']); }
  for (const link of input.links) push('03', [link.id, link.cpf, aejText(link.name, 150)]);
  for (const schedule of input.schedules) push('04', [aejText(schedule.code, 30), schedule.durationMinutes, ...schedule.pairs.flatMap(([entry, exit]) => [aejHour(entry), aejHour(exit)])]);
  const marks = [...input.marks].sort((a, b) => a.linkId - b.linkId || a.at.getTime() - b.at.getTime());
  for (const mark of marks) {
    const firstEntry = mark.kind === 'E' && mark.seq === 1;
    const needsReason = mark.kind === 'D' || mark.source === 'I';
    push('05', [mark.linkId, aejDateTime(mark.at, mark.zone), mark.source === 'O' ? mark.repId ?? '' : '', mark.kind, String(mark.seq).padStart(3, '0'), mark.source, firstEntry ? aejText(mark.scheduleCode ?? '', 30) : '', needsReason ? aejText(mark.reason ?? '', 150) : '']);
  }
  for (const link of input.links) if (link.esocialRegistration) push('06', [link.id, aejText(link.esocialRegistration, 30)]);
  const absences = [...input.absences].sort((a, b) => a.linkId - b.linkId || a.date.localeCompare(b.date) || a.type - b.type);
  for (const absence of absences) push('07', [absence.linkId, absence.type, absence.date, absence.type === 3 ? absence.minutes ?? 0 : '', absence.type === 3 ? absence.bankMove ?? '' : '']);
  push('08', [aejText(input.program.name, 150), aejText(input.program.version, 8), documentType(input.program.developerDocument), input.program.developerDocument, aejText(input.program.developerName, 150), aejText(input.program.developerEmail, 50)]);
  lines.push(line(['99', counts['01'], counts['02'], counts['03'], counts['04'], counts['05'], counts['06'], counts['07'], counts['08']]));
  lines.push(AEJ_SIGNATURE_LINE);
  return lines.join('\r\n') + '\r\n';
}

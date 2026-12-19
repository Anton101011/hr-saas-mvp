/**
 * Banco de horas (CLT art. 59 §2, §5, §6) — pure ledger logic, no I/O.
 *
 * Credits are lots that must be compensated before they expire: same month (§6), 6 months by written individual
 * agreement (§5) or 12 months by collective agreement (§2). An expired or terminated balance is paid as overtime
 * (§3). Debits consume the lot that expires first. Worked overtime is always due: it either goes to the bank or is
 * paid, it is never discarded.
 */
import { addDays, RuleParams } from './time-engine';

export const TIME_BANK_MODES = ['NONE', 'MONTHLY', 'INDIVIDUAL_6M', 'COLLECTIVE_12M'] as const;
export type TimeBankMode = typeof TIME_BANK_MODES[number];
export type BankEntryKind = 'CREDIT' | 'DEBIT' | 'PAYOUT' | 'ADJUST';

export interface BankRules {
  /** Bank credit per worked overtime minute, in percent (100 = 1:1; some CCTs credit 150). */
  creditPercent: number;
  /** Whether work on rest days and holidays may be banked instead of paid at 100%. */
  includeRestDayWork: boolean;
  /** Whether lateness, early leave and absence are debited from the bank. */
  debitShortfall: boolean;
  /** How far the balance may go below zero (0 = never). */
  maxNegativeMinutes: number;
}

export const DEFAULT_BANK_RULES: Readonly<BankRules> = Object.freeze({ creditPercent: 100, includeRestDayWork: false, debitShortfall: true, maxNegativeMinutes: 0 });

export function bankRulesFrom(params: RuleParams): BankRules {
  return { creditPercent: params.timeBankCreditPercent, includeRestDayWork: params.timeBankRestDayWork, debitShortfall: params.timeBankDebitShortfall, maxNegativeMinutes: params.timeBankMaxNegativeMinutes };
}

export interface LedgerEntry {
  workDate: string;
  kind: BankEntryKind;
  /** Signed: credits positive, debits and payouts negative. */
  minutes: number;
  /** Required on positive entries. */
  expiresOn: string | null;
}

export interface BankLot { earnedOn: string; expiresOn: string; remaining: number }
export interface BankState { lots: BankLot[]; deficit: number }

const isMode = (value: string): value is TimeBankMode => (TIME_BANK_MODES as readonly string[]).includes(value);
export function parseBankMode(value: string | null | undefined): TimeBankMode {
  return value && isMode(value) ? value : 'NONE';
}

const lastDayOfMonth = (year: number, month: number): number => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** Adds calendar months, clamping to the month end (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const index = year * 12 + (month - 1) + months, y = Math.floor(index / 12), m = index % 12;
  const d = Math.min(date, lastDayOfMonth(y, m));
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Last day on which a credit earned on `earnedOn` may still be compensated. */
export function bankExpiry(mode: TimeBankMode, earnedOn: string): string {
  if (mode === 'MONTHLY') {
    const [year, month] = earnedOn.split('-').map(Number);
    return `${earnedOn.slice(0, 7)}-${String(lastDayOfMonth(year, month - 1)).padStart(2, '0')}`;
  }
  if (mode === 'INDIVIDUAL_6M') return addDays(addMonths(earnedOn, 6), -1);
  if (mode === 'COLLECTIVE_12M') return addDays(addMonths(earnedOn, 12), -1);
  throw new Error('Employee has no time bank');
}

const byExpiry = (a: BankLot, b: BankLot): number => a.expiresOn.localeCompare(b.expiresOn) || a.earnedOn.localeCompare(b.earnedOn);

function credit(state: BankState, earnedOn: string, expiresOn: string, minutes: number): void {
  const repay = Math.min(state.deficit, minutes);
  state.deficit -= repay;
  if (minutes - repay > 0) { state.lots.push({ earnedOn, expiresOn, remaining: minutes - repay }); state.lots.sort(byExpiry); }
}

function consume(state: BankState, minutes: number): void {
  let left = minutes;
  for (const lot of state.lots) {
    if (!left) break;
    const take = Math.min(lot.remaining, left);
    lot.remaining -= take; left -= take;
  }
  state.lots = state.lots.filter(lot => lot.remaining > 0);
  state.deficit += left;
}

export const balanceOf = (state: BankState): number => state.lots.reduce((sum, lot) => sum + lot.remaining, 0) - state.deficit;

/** Same-day order: credits, then payouts of expired lots, then debits. */
const sameDayRank = (entry: LedgerEntry): number => entry.minutes > 0 ? 0 : entry.kind === 'PAYOUT' ? 1 : 2;

/** Rebuilds open lots from the ledger, oldest movement first. */
export function replayLedger(entries: LedgerEntry[]): BankState {
  const state: BankState = { lots: [], deficit: 0 };
  const ordered = [...entries].sort((a, b) => a.workDate.localeCompare(b.workDate) || sameDayRank(a) - sameDayRank(b));
  for (const entry of ordered) {
    if (entry.minutes > 0) credit(state, entry.workDate, entry.expiresOn ?? entry.workDate, entry.minutes);
    else if (entry.minutes < 0) consume(state, -entry.minutes);
  }
  return state;
}

export interface BankDayInput {
  workDate: string;
  dayType: string | null;
  status: string;
  overtimeMinutes: number;
  restDayWorkMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  absenceMinutes: number;
  /** Scheduled minutes of the employee's normal shift; debited on a planned compensation day off. */
  compensationMinutes: number;
}

export interface PeriodBankPlan {
  entries: LedgerEntry[];
  /** Overtime minutes payroll pays this period (unbanked overtime + expired bank payouts). */
  payOvertimeMinutes: number;
  /** Part of payOvertimeMinutes beyond the CCT's daily second-tier threshold (paid at the tier-2 premium). */
  payOvertimeTier2Minutes: number;
  /** Rest-day / holiday minutes payroll pays at the rest-day rate. */
  payRestDayMinutes: number;
  bankedMinutes: number;
  debitedMinutes: number;
  expiredPayoutMinutes: number;
  /** Lateness, early leave, absence (and unfunded compensation days) the bank did not cover; payroll handles it. */
  uncoveredShortfallMinutes: number;
  closingBalanceMinutes: number;
}

/**
 * Plans one period's bank movements. Days are processed in date order so a debit can only use what exists by then;
 * credits still open after their expiry date are paid out at the period end.
 */
export function planPeriodBank(input: { mode: TimeBankMode; rules: BankRules; days: BankDayInput[]; maxBankableMinutes: number; prior: LedgerEntry[]; periodEnd: string; tier2AfterMinutes?: number }): PeriodBankPlan {
  const { mode, rules } = input;
  const tier2After = input.tier2AfterMinutes ?? 0;
  const plan: PeriodBankPlan = { entries: [], payOvertimeMinutes: 0, payOvertimeTier2Minutes: 0, payRestDayMinutes: 0, bankedMinutes: 0, debitedMinutes: 0, expiredPayoutMinutes: 0, uncoveredShortfallMinutes: 0, closingBalanceMinutes: 0 };
  const state = replayLedger(input.prior);
  // A lot is usable through its expiry date; it is paid out on the following day.
  const expireBefore = (day: string): void => {
    for (const lot of state.lots.filter(item => item.expiresOn < day)) {
      plan.entries.push({ workDate: addDays(lot.expiresOn, 1), kind: 'PAYOUT', minutes: -lot.remaining, expiresOn: null });
      plan.expiredPayoutMinutes += lot.remaining;
      plan.payOvertimeMinutes += lot.remaining;
    }
    state.lots = state.lots.filter(item => item.expiresOn >= day);
  };
  const days = [...input.days].sort((a, b) => a.workDate.localeCompare(b.workDate));
  for (const day of days) {
    if (mode !== 'NONE') expireBefore(day.workDate);
    // The agreement decides, not a per-day choice: members bank, others are paid. Only overtime within the legal daily
    // limit (art. 59 caput/§2: at most 2 h, 10 h a day) can be compensated; the excess is always paid.
    const banked = mode === 'NONE' ? 0 : Math.min(day.overtimeMinutes, input.maxBankableMinutes);
    const restDay = day.restDayWorkMinutes, restBanked = mode !== 'NONE' && rules.includeRestDayWork ? restDay : 0;
    const paid = day.overtimeMinutes - banked;
    if (banked + restBanked > 0) {
      const minutes = Math.round((banked + restBanked) * rules.creditPercent / 100), expiresOn = bankExpiry(mode, day.workDate);
      credit(state, day.workDate, expiresOn, minutes);
      plan.entries.push({ workDate: day.workDate, kind: 'CREDIT', minutes, expiresOn });
      plan.bankedMinutes += minutes;
    }
    plan.payOvertimeMinutes += paid;
    // The paid part is the top of the day's overtime, so the second tier comes out of it first.
    if (tier2After > 0) plan.payOvertimeTier2Minutes += Math.min(paid, Math.max(0, day.overtimeMinutes - tier2After));
    plan.payRestDayMinutes += restDay - restBanked;
    const rawShortfall = day.lateMinutes + day.earlyLeaveMinutes + day.absenceMinutes;
    if (mode === 'NONE') { plan.uncoveredShortfallMinutes += rawShortfall; continue; }
    const compensation = day.dayType === 'COMPENSATION' && day.status === 'REST' ? day.compensationMinutes : 0;
    if (!rules.debitShortfall) plan.uncoveredShortfallMinutes += rawShortfall;
    const shortfall = (rules.debitShortfall ? rawShortfall : 0) + compensation;
    if (shortfall > 0) {
      const room = Math.max(0, balanceOf(state) + rules.maxNegativeMinutes);
      const debit = Math.min(shortfall, room);
      if (debit > 0) { consume(state, debit); plan.entries.push({ workDate: day.workDate, kind: 'DEBIT', minutes: -debit, expiresOn: null }); plan.debitedMinutes += debit; }
      plan.uncoveredShortfallMinutes += shortfall - debit;
    }
  }
  if (mode !== 'NONE') expireBefore(addDays(input.periodEnd, 1));
  plan.closingBalanceMinutes = balanceOf(state);
  return plan;
}

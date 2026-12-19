import type { Prisma } from '@northstar/database';

/** Where an employee works, for holidays: the country, state (UF) and IBGE city code of their time-profile site. */
export type HolidayPlace = { countryCode: string; stateCode: string; cityCode: string };
export type PlacedHoliday = { date: Date; countryCode: string; stateCode: string; cityCode: string };

/** Without a site only the national holidays apply: state and municipal ones need a place to match. */
export const NATIONAL_ONLY: HolidayPlace = { countryCode: 'BR', stateCode: '', cityCode: '' };

/**
 * A national holiday applies across its country, a state holiday (Lei 9.093/1995 art. 1º II) only in that state, and a
 * municipal one (art. 2º) only in that city of that state.
 */
export function holidayApplies(row: Omit<PlacedHoliday, 'date'>, place: HolidayPlace): boolean {
  return row.countryCode === place.countryCode && (!row.stateCode || row.stateCode === place.stateCode) && (!row.cityCode || (row.stateCode === place.stateCode && row.cityCode === place.cityCode));
}

export function holidayDaysAt(rows: PlacedHoliday[], place: HolidayPlace): Set<string> {
  return new Set(rows.filter(row => holidayApplies(row, place)).map(row => row.date.toISOString().slice(0, 10)));
}

export const placeKey = (place: HolidayPlace): string => `${place.countryCode}|${place.stateCode}|${place.cityCode}`;

type PlaceSite = { countryCode: string; stateCode: string; cityCode: string } | null;
export const placeOfSite = (site: PlaceSite | undefined): HolidayPlace => site ? { countryCode: site.countryCode || 'BR', stateCode: site.stateCode, cityCode: site.cityCode } : NATIONAL_ONLY;

/** Each employee's holiday place, from the site of their time profile; employees without one get NATIONAL_ONLY. */
export async function employeePlaces(db: Pick<Prisma.TransactionClient, 'employeeTimeProfile'>, tenantId: string, employeeIds: string[]): Promise<Map<string, HolidayPlace>> {
  const profiles = employeeIds.length ? await db.employeeTimeProfile.findMany({ where: { tenantId, employeeId: { in: employeeIds } }, select: { employeeId: true, site: { select: { countryCode: true, stateCode: true, cityCode: true } } } }) : [];
  const bySite = new Map(profiles.map(profile => [profile.employeeId, placeOfSite(profile.site)]));
  return new Map(employeeIds.map(id => [id, bySite.get(id) ?? NATIONAL_ONLY]));
}

/** Non-optional holidays in [from, to] that can apply to any of the places (national rows plus those of their states). */
export async function holidaysFor(db: Pick<Prisma.TransactionClient, 'publicHoliday'>, tenantId: string, from: Date, to: Date, places: Iterable<HolidayPlace>): Promise<PlacedHoliday[]> {
  const states = [...new Set([...places].map(place => place.stateCode).filter(Boolean))];
  return db.publicHoliday.findMany({ where: { tenantId, optional: false, date: { gte: from, lte: to }, OR: [{ stateCode: '' }, ...(states.length ? [{ stateCode: { in: states } }] : [])] }, select: { date: true, countryCode: true, stateCode: true, cityCode: true } });
}

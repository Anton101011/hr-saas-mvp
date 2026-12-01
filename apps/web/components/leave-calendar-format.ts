export type CalendarHoliday = { date: string; name: string };

export function leaveWeekdayLabels(locale: string) {
  return [1, 2, 3, 4, 5, 6, 0].map(n => ({ n, label: new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(Date.UTC(2026, 0, 4 + n, 12))) }));
}

export function parseCalendarHolidays(text: FormDataEntryValue | null, locale: string): CalendarHoliday[] {
  return String(text ?? '').split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const [date, ...name] = line.split('|').map(part => part.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name.join('|')) throw Error(locale === 'pt-BR' ? 'Informe cada feriado em uma linha no formato AAAA-MM-DD | nome.' : '节假日请按 YYYY-MM-DD | 名称 每行填写。');
    return { date, name: name.join('|') };
  });
}

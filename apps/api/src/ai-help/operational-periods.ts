import type { AiOperationalFilters } from "@barrels/contracts";

export const operationalTimezone = "Europe/Bucharest";
const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: operationalTimezone, year: "numeric", month: "2-digit", day: "2-digit",
});
const offsets = new Intl.DateTimeFormat("en", { timeZone: operationalTimezone, timeZoneName: "longOffset" });
const days = 86_400_000;

export type OperationalPeriod = { label: string; from: string; until: string };
export const civilDay = (instant: Date) => calendar.format(instant);
const midnight = (day: string) => new Date(day + "T00:00:00.000Z");
const shift = (day: string, count: number) => new Date(midnight(day).getTime() + count * days).toISOString().slice(0, 10);
const length = (start: string, end: string) => (midnight(end).getTime() - midnight(start).getTime()) / days;
const monthStart = (day: string) => day.slice(0, 7) + "-01";
const previousMonth = (day: string) => monthStart(shift(monthStart(day), -1));

function localMidnight(day: string): string {
  const utc = midnight(day);
  // Noon on the prior day and local midnight use the same offset in Bucharest.
  const part = offsets.formatToParts(new Date(utc.getTime() - 12 * 3_600_000)).find(item => item.type === "timeZoneName");
  const offset = part?.value.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  if (!offset) throw new Error("Bucharest calendar offset unavailable");
  const minutes = Number(offset[2]) * 60 + Number(offset[3]);
  return new Date(utc.getTime() + (offset[1] === "+" ? -1 : 1) * minutes * 60_000).toISOString();
}

export function operationalPeriods(filters: AiOperationalFilters, asOf: Date): OperationalPeriod[] | null {
  const today = civilDay(asOf);
  const weekday = (midnight(today).getUTCDay() + 6) % 7;
  const monday = shift(today, -weekday);
  const month = monthStart(today);
  let from: string;
  let until: string;
  switch (filters.period) {
    case "today": from = today; until = shift(today, 1); break;
    case "last_week": from = shift(monday, -7); until = monday; break;
    case "this_week": from = monday; until = shift(monday, 7); break;
    case "next_week": from = shift(monday, 7); until = shift(monday, 14); break;
    case "last_30_days": from = shift(today, -29); until = shift(today, 1); break;
    case "this_month": from = month; until = monthStart(shift(month, 32)); break;
    case "previous_month": from = previousMonth(today); until = month; break;
    case "custom":
      if (!filters.from || !filters.to) return null;
      from = filters.from;
      until = shift(filters.to, 1);
      break;
    case "any":
    case null: return filters.compare ? null : [];
  }
  if (length(from, until) < 1 || length(from, until) > 90) return null;
  const period = (label: string, start: string, end: string): OperationalPeriod =>
    ({ label, from: localMidnight(start), until: localMidnight(end) });
  if (!filters.compare) return [period("Perioada selectată", from, until)];
  // Compare whole local days, with equal cohort lengths even across DST boundaries.
  const effectiveEnd = until < today ? until : today;
  if (effectiveEnd <= from) return null;
  const prior = filters.period === "this_month" || filters.period === "previous_month"
    ? previousMonth(from) : shift(from, -length(from, effectiveEnd));
  const equivalent = Math.min(length(from, effectiveEnd), length(prior, from));
  return [period("Perioada selectată", from, shift(from, equivalent)),
    period("Perioada de comparație", prior, shift(prior, equivalent))];
}

export function inOperationalPeriod(value: string | null | undefined, period: OperationalPeriod) {
  const instant = value ? Date.parse(value) : NaN;
  return instant >= Date.parse(period.from) && instant < Date.parse(period.until);
}

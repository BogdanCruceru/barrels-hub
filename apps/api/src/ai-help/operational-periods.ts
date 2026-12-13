import type { AiOperationalFilters } from "@barrels/contracts";

export const operationalTimezone = "Europe/Bucharest";
const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: operationalTimezone, year: "numeric", month: "2-digit", day: "2-digit",
});
const offsets = new Intl.DateTimeFormat("en", { timeZone: operationalTimezone, timeZoneName: "longOffset" });
const days = 86_400_000;

export type OperationalPeriod = { label: string; from: string; until: string; observedUntil?: string };
export const civilDay = (instant: Date) => calendar.format(instant);
const midnight = (day: string) => new Date(day + "T00:00:00.000Z");
const shift = (day: string, count: number) => new Date(midnight(day).getTime() + count * days).toISOString().slice(0, 10);
const length = (start: string, end: string) => (midnight(end).getTime() - midnight(start).getTime()) / days;
export const operationalPeriodDays = (period: OperationalPeriod) =>
  length(civilDay(new Date(period.from)), civilDay(new Date(period.until)));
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

function makePeriod(label: string, start: string, end: string, cutoff?: number): OperationalPeriod {
  const from = localMidnight(start);
  const until = localMidnight(end);
  const last = cutoff === undefined ? Date.parse(until) : Math.max(Date.parse(from), Math.min(Date.parse(until), cutoff));
  return { label, from, until, ...(last < Date.parse(until) ? { observedUntil: new Date(last).toISOString() } : {}) };
}

export function operationalPeriods(
  filters: Pick<AiOperationalFilters, "period" | "from" | "to" | "view" | "compare">, asOf: Date,
): OperationalPeriod[] | null {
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
    case "last_7_days": from = shift(today, -6); until = shift(today, 1); break;
    case "last_30_days": from = shift(today, -29); until = shift(today, 1); break;
    case "last_90_days": from = shift(today, -89); until = shift(today, 1); break;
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
  const report = filters.view === "report";
  if (report && (filters.period === "this_month" || filters.period === "this_week")) until = shift(today, 1);
  const daysSelected = length(from, until);
  if (daysSelected < 1 || daysSelected > 90) return null;
  const selected = makePeriod("Perioada selectată", from, until, report ? asOf.getTime() : undefined);
  if (!filters.compare) return [selected];
  if (asOf.getTime() < Date.parse(selected.from)) return null;

  // Keep the selected civil interval. Match elapsed local days in the earlier interval,
  // then match time elapsed in the partial day. Calendar months can have different lengths.
  const monthComparison = filters.period === "this_month" || filters.period === "previous_month";
  const priorFrom = monthComparison ? previousMonth(from) : shift(from, -daysSelected);
  const priorUntil = shift(priorFrom, Math.min(daysSelected, length(priorFrom, from)));
  let priorCutoff: number | undefined;
  if (selected.observedUntil) {
    const elapsedDays = length(from, today);
    const priorDay = shift(priorFrom, elapsedDays);
    const elapsedTime = asOf.getTime() - Date.parse(localMidnight(today));
    const priorStart = Date.parse(localMidnight(priorDay));
    const priorDayLength = Date.parse(localMidnight(shift(priorDay, 1))) - priorStart;
    priorCutoff = priorStart + Math.min(elapsedTime, priorDayLength);
  }
  return [selected, makePeriod("Perioada de comparație", priorFrom, priorUntil, priorCutoff)];
}

export function equivalentOperationalPeriods(selected: OperationalPeriod, prior: OperationalPeriod) {
  const civil = (iso: string) => civilDay(new Date(iso));
  const start = civil(selected.from);
  const priorStart = civil(prior.from);
  if (length(start, civil(selected.until)) !== length(priorStart, civil(prior.until))) return false;
  if (!selected.observedUntil) return !prior.observedUntil;
  const last = civil(selected.observedUntil);
  const priorLast = shift(priorStart, length(start, last));
  const selectedTime = Date.parse(selected.observedUntil) - Date.parse(localMidnight(last));
  const priorTime = Date.parse(prior.observedUntil ?? prior.until) - Date.parse(localMidnight(priorLast));
  return selectedTime === priorTime;
}

export function inOperationalPeriod(value: string | null | undefined, period: OperationalPeriod) {
  const instant = value ? Date.parse(value) : NaN;
  return instant >= Date.parse(period.from) && instant < Date.parse(period.observedUntil ?? period.until);
}

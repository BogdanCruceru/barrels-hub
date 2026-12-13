import type { AiHelpAnalytics } from "@barrels/contracts";
import { phaseThreeDayBudget, phaseThreeMonthBudget } from "./operational-limits";

export interface QualityCell {
  age_days: number;
  dimension: string;
  item: string;
  total: string;
  actors: number;
  largest: string;
}

export interface FinanceCell {
  age_days: number;
  item: "settled" | "input" | "output" | "outstanding";
  total: string;
  actors: number;
}

const minimumActors = 10;
const feedbackStep = 25;
const latencyBuckets = [
  ["fast", "cel mult 250 ms"], ["one", "250 ms–1 s"], ["five", "1–5 s"],
  ["fifteen", "5–15 s"], ["slow", "peste 15 s"],
] as const;

// Evaluate the same disjoint UTC-day cells for either range, including the 23-day complement.
// A suppressed cell with a released total and siblings would disclose itself by subtraction.
function visibleCells(cells: readonly QualityCell[], dimension: string) {
  const values = cells.filter(cell => cell.dimension === dimension);
  return values.length && values.every(cell => cell.actors >= minimumActors) ? values : null;
}

function totals(cells: readonly QualityCell[], days: number) {
  const counts: Record<string, number> = {};
  for (const cell of cells) {
    if (cell.age_days <= days) counts[cell.item] = (counts[cell.item] ?? 0) + Number(cell.total);
  }
  return counts;
}

function protectedBand(cells: readonly QualityCell[], days: number, items: readonly string[]): [number, number] | null {
  const relevant = cells.filter(cell => cell.age_days <= days && items.includes(cell.item));
  const count = relevant.reduce((sum, cell) => sum + Number(cell.total), 0);
  if (!count) return [0, 0];
  const influence = relevant.reduce((sum, cell) => sum + Number(cell.largest), 0);
  const low = Math.floor(count / feedbackStep) * feedbackStep;
  const high = low + feedbackStep - 1;
  // Suppress a bucket near a boundary where one contributor can change the published range.
  return count - influence >= low && count + influence <= high ? [low, high] : null;
}

function feedback(cells: readonly QualityCell[], days: number): AiHelpAnalytics["feedback"] {
  const result = {
    offered: protectedBand(cells, days, ["positive", "negative", "unrated"]),
    positive: protectedBand(cells, days, ["positive"]),
    negative: protectedBand(cells, days, ["negative"]),
  };
  return result.offered && result.offered[1] > 0 && result.positive && result.negative
    ? { offered: result.offered, positive: result.positive, negative: result.negative } : null;
}

function reasons(cells: readonly QualityCell[], days: number): AiHelpAnalytics["reasons"] {
  const values: AiHelpAnalytics["reasons"] = {};
  for (const item of Object.keys(totals(cells, days))) {
    const value = protectedBand(cells, days, [item]);
    // Missing reasons may be inferred by comparing the other cells with the negative total.
    if (!value) return null;
    if (item !== "unspecified") values[item as keyof typeof values] = value;
  }
  return values;
}

function latency(cells: readonly QualityCell[], days: number): AiHelpAnalytics["latency"] {
  const counts = totals(cells, days);
  const sample = Object.values(counts).reduce((sum, value) => sum + value, 0);
  if (!sample) return null;
  const percentile = (fraction: number) => {
    let count = 0;
    for (const [bucket, label] of latencyBuckets) {
      count += counts[bucket] ?? 0;
      if (count >= Math.ceil(sample * fraction)) return label;
    }
    return "peste 15 s";
  };
  return { sample, median: percentile(0.5), p95: percentile(0.95) };
}

function finance(cells: readonly FinanceCell[], days: number, item: FinanceCell["item"], step: number): [number, number] | null {
  const values = cells.filter(cell => cell.item === item);
  if (values.some(cell => cell.actors < minimumActors)) return null;
  const included = values.filter(cell => cell.age_days <= days);
  if (!included.length) return null;
  const amount = included.reduce((sum, cell) => sum + Number(cell.total), 0);
  const low = Math.floor(amount / step) * step;
  return [low, low + step - 1];
}

export function qualityDashboard(days: 7 | 30, cutoff: string, generationEnabled: boolean,
  qualityCells: readonly QualityCell[], financeCells: readonly FinanceCell[]): AiHelpAnalytics {
  const requests = visibleCells(qualityCells, "requests");
  const feedbackCells = visibleCells(qualityCells, "feedback");
  const reasonCells = visibleCells(qualityCells, "reason");
  const latencyCells = visibleCells(qualityCells, "latency");
  const releasedFeedback = feedbackCells && feedback(feedbackCells, days);
  const distribution = (dimension: string) => {
    const cells = visibleCells(qualityCells, dimension);
    if (!cells) return null;
    const counts = totals(cells, days);
    return Object.keys(counts).length ? counts : null;
  };
  return {
    days, cutoff, generationEnabled, limits: { dayNanos: phaseThreeDayBudget, monthNanos: phaseThreeMonthBudget },
    requests: requests ? totals(requests, days).all ?? null : null,
    feedback: releasedFeedback,
    reasons: releasedFeedback && reasonCells ? reasons(reasonCells, days) : null,
    categories: distribution("category"),
    outcomes: distribution("outcome"),
    routes: distribution("route"),
    latency: latencyCells && latency(latencyCells, days),
    consumption: {
      settledNanos: finance(financeCells, days, "settled", 10_000_000),
      inputTokens: finance(financeCells, days, "input", 1_000),
      outputTokens: finance(financeCells, days, "output", 1_000),
      outstandingNanos: finance(financeCells, days, "outstanding", 10_000_000),
    },
  };
}

export const financialQualitySql = `
  WITH limits AS (
    SELECT ($1::date::timestamp AT TIME ZONE 'UTC') AS cutoff,
      (($1::date - 30)::timestamp AT TIME ZONE 'UTC') AS since
  ), ledger AS (
    SELECT user_id, started_at, finished_at, state, charged_nanos, reserved_nanos, input_tokens, output_tokens
      FROM ai_help.attempts CROSS JOIN limits
      WHERE started_at >= since OR finished_at >= since
    UNION ALL
    SELECT user_id, started_at, finished_at, state, charged_nanos, reserved_nanos, input_tokens, output_tokens
      FROM ai_help.phase3_attempts CROSS JOIN limits
      WHERE started_at >= since OR finished_at >= since
  )
  SELECT $1::date - (metric.occurred_at AT TIME ZONE 'UTC')::date AS age_days,
    metric.item, sum(metric.amount)::bigint AS total, count(DISTINCT user_id)::integer AS actors
  FROM ledger CROSS JOIN limits
  CROSS JOIN LATERAL (SELECT CASE WHEN state='settled' THEN coalesce(finished_at,started_at) END AS settled_at) AS settlement
  CROSS JOIN LATERAL (VALUES
    ('settled',settlement.settled_at,charged_nanos),
    ('input',settlement.settled_at,input_tokens),
    ('output',settlement.settled_at,output_tokens),
    ('outstanding',CASE WHEN settlement.settled_at IS NULL OR settlement.settled_at >= cutoff THEN started_at END,reserved_nanos)
  ) AS metric(item,occurred_at,amount)
  WHERE metric.occurred_at >= since AND metric.occurred_at < cutoff AND metric.amount > 0 GROUP BY 1,metric.item`;

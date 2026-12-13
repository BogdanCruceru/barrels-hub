export const phaseThreeBudget = 5_000_000_000;
export const phaseThreeDayBudget = 5_000_000_000;
export const phaseThreeMonthBudget = 20_000_000_000;

export const routingInputLimit = 2_500;
export const routingOutputLimit = 1_024;
export const synthesisInputLimit = 4_000;
export const synthesisOutputLimit = 4_096;
export const routingByteLimit = 8 * 1024;
export const synthesisByteLimit = 16 * 1024;

const conservativeInputNanos = 5_000;
const outputNanos = 10_000;
// Keep the journal reservation identifiers and conservative generation headroom across versions.
export const operationalReservation = 2 * conservativeInputNanos * (routingInputLimit + synthesisInputLimit) +
  outputNanos * (routingOutputLimit + synthesisOutputLimit);

export const operationalSteps = ["route_count", "route", "synthesis_count", "synthesis"] as const;
export type OperationalStep = (typeof operationalSteps)[number];

// Each round can use input left unspent by earlier rounds in the same reservation.
const semanticTurnInputLimit = 10_000;
export const semanticRounds = [
  { count: "semantic_count_1", generate: "semantic_1", cumulativeInput: 2_500, output: 1_024 },
  { count: "semantic_count_2", generate: "semantic_2", cumulativeInput: 6_000, output: 3_072 },
  { count: "semantic_count_3", generate: "semantic_3", cumulativeInput: semanticTurnInputLimit, output: 4_096 },
] as const;
export type SemanticStep = (typeof semanticRounds)[number]["count" | "generate"];
export const semanticSteps = semanticRounds.flatMap(round => [round.count, round.generate]);
export const semanticReservation = 2 * conservativeInputNanos * semanticTurnInputLimit +
  outputNanos * semanticRounds.reduce((total, round) => total + round.output, 0);
export const semanticLabBudget = 1_100_000_000;

export function phaseThreeLocal(env: NodeJS.ProcessEnv): boolean {
  return env.AI_HELP_PHASE3_LOCAL === "true" && env.AI_HELP_EXPECTED_PHASE3_CAP_NANOS === String(phaseThreeBudget);
}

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
export const operationalCountAllowance = (count: number) => count * conservativeInputNanos;
export const operationalReservation = 2 * conservativeInputNanos * (routingInputLimit + synthesisInputLimit) +
  outputNanos * (routingOutputLimit + synthesisOutputLimit);

export const operationalSteps = ["route_count", "route", "synthesis_count", "synthesis"] as const;
export type OperationalStep = (typeof operationalSteps)[number];

export function phaseThreeLocal(env: NodeJS.ProcessEnv): boolean {
  return env.AI_HELP_PHASE3_LOCAL === "true" && env.AI_HELP_EXPECTED_PHASE3_CAP_NANOS === String(phaseThreeBudget);
}

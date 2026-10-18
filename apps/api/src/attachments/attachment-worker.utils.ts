export const WORKER_DRAIN_TIMEOUT_MS = 25_000;

export function jitteredDelay(milliseconds: number, random: () => number): number {
  const factor = 0.8 + Math.min(1, Math.max(0, random())) * 0.4;
  return Math.max(1, Math.round(milliseconds * factor));
}

export async function drainBounded(active: Promise<void> | undefined): Promise<void> {
  if (!active) return;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      active,
      new Promise<void>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error("Worker drain INCOMPLETE")), WORKER_DRAIN_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

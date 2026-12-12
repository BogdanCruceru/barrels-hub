import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseTransaction } from "../database/database.service";
import { HelpBudget } from "./help-budget";
import { configuredHelpProfile, helpUserDayLimit } from "./help-provider";
import { operationalReservation, phaseThreeBudget } from "./operational-limits";

const profile = configuredHelpProfile({})!;
const user = randomUUID();
const hosted = { database: "devtest", instance: "devtest-normal-budget-fixture" };
type TestRow = Record<string, unknown>;

function ledger(scope: typeof hosted | undefined, active = 0, available = true) {
  function rows(result: TestRow[]) {
    return { rows: result, rowCount: result.length, command: "SELECT", oid: 0, fields: [] };
  }

  const query = vi.fn<DatabaseTransaction["query"]>()
    .mockResolvedValueOnce(rows([{ cap_nanos: scope ? String(phaseThreeBudget) : null }]))
    .mockResolvedValueOnce(rows([]))
    .mockResolvedValueOnce(rows([{
      active: String(active), user_today: String(helpUserDayLimit), day_nanos: "125000000",
      month_nanos: "1250000000", total_nanos: "125000000",
    }]));
  if (scope && active === 0) query.mockResolvedValueOnce(rows([{ available }]));
  query.mockResolvedValue(rows([]));
  const executor: DatabaseTransaction = { query: query as DatabaseTransaction["query"] };
  return { query, budget: new HelpBudget({ ...executor, transaction: work => work(executor) }, scope ? 3 : 2, scope) };
}

describe("AI help reservation boundaries", () => {
  it("reserves a hosted operational turn at the local qualification attempt limit", async () => {
    const { budget, query } = ledger(hosted);
    const id = randomUUID();

    await expect(budget.reserve(user, id, profile, true)).resolves.toBe("reserved");
    expect(query).toHaveBeenNthCalledWith(4, expect.stringContaining("AS available"), [operationalReservation]);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("'normal'"),
      [id, user, profile.model, profile.effort, operationalReservation]);
  });

  it("refuses a hosted turn when the shared budget cannot fund its reservation", async () => {
    const { budget, query } = ledger(hosted, 0, false);

    await expect(budget.reserve(user, randomUUID(), profile, true)).resolves.toBe("budget");
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("AS available"), [operationalReservation]);
  });

  it("keeps the existing busy check for a user's unreconciled turn", async () => {
    const { budget, query } = ledger(hosted, 1);

    await expect(budget.reserve(user, randomUUID(), profile, true)).resolves.toBe("busy");
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("still enforces the daily attempt limit in the local qualification lab", async () => {
    const { budget, query } = ledger(undefined);
    vi.stubEnv("AI_HELP_EXPECTED_PHASE2_CAP_NANOS", undefined);
    try {
      await expect(budget.reserve(user, randomUUID(), profile)).resolves.toBe("budget");
    } finally {
      vi.unstubAllEnvs();
    }
    expect(query).toHaveBeenCalledTimes(3);
  });
});

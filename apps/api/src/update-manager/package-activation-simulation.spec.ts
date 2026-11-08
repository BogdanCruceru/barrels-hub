import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SimulatedPackageActivation, verifySyntheticPackage, type SyntheticPackageFixture } from "./package-activation-simulation";

function fixture(id: string): SyntheticPackageFixture {
  const files = { "host.txt": `SYNTHETIC:${id}:host`, "bridge.txt": `SYNTHETIC:${id}:bridge`, "ui.txt": `SYNTHETIC:${id}:ui` };
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  return { id, files, hashes: { "host.txt": hash(files["host.txt"]), "bridge.txt": hash(files["bridge.txt"]), "ui.txt": hash(files["ui.txt"]) } };
}

describe("synthetic activation model (not a filesystem updater)", () => {
  it("selects only complete, untampered fixtures with matching identity", async () => {
    const a = fixture("demo-a"); const state = new SimulatedPackageActivation(async () => a);
    expect(await state.select("demo-a")).toBe(true); expect(await state.select("demo-b")).toBe(false);
    expect(verifySyntheticPackage({ ...a, authenticated: true }, "demo-a")).toBe(false);
    expect(verifySyntheticPackage({ ...a, files: { ...a.files, "ui.txt": "SYNTHETIC:tampered" } }, "demo-a")).toBe(false);
    expect(verifySyntheticPackage({ ...a, hashes: { ...a.hashes, "ui.txt": "0".repeat(64) } }, "demo-a")).toBe(false);
    expect(verifySyntheticPackage({ ...a, files: { "host.txt": a.files["host.txt"], "ui.txt": a.files["ui.txt"] } }, "demo-a")).toBe(false);
    expect(verifySyntheticPackage(a, "../package")).toBe(false);
  });
  it("activates, preserves the previous valid version and rolls back", async () => {
    const values = new Map([["demo-a", fixture("demo-a")], ["demo-b", fixture("demo-b")]]);
    const state = new SimulatedPackageActivation(async id => values.get(id));
    await expect(state.rollback()).rejects.toThrow("SIMULATION_PACKAGE_INVALID");
    expect(await state.activate("demo-a")).toEqual({ active: "demo-a", previous: null, revision: 1 });
    await expect(state.activate("demo-a")).rejects.toThrow("SIMULATION_PACKAGE_INVALID");
    expect(await state.activate("demo-b")).toEqual({ active: "demo-b", previous: "demo-a", revision: 2 });
    expect(await state.rollback()).toEqual({ active: "demo-a", previous: "demo-b", revision: 3 });
    expect(Object.isFrozen(state.read())).toBe(true);
  });
  it("preserves state on failed publication, missing package and failed rollback", async () => {
    let fail = false; const values = new Map([["demo-a", fixture("demo-a")], ["demo-b", fixture("demo-b")]]);
    const state = new SimulatedPackageActivation(async id => values.get(id), async () => { if (fail) throw new Error("SYNTHETIC_FAILURE"); });
    await state.activate("demo-a"); fail = true;
    await expect(state.activate("demo-b")).rejects.toThrow("SYNTHETIC_FAILURE");
    expect(state.read()).toEqual({ active: "demo-a", previous: null, revision: 1 });
    fail = false; await state.activate("demo-b"); values.delete("demo-a");
    await expect(state.rollback()).rejects.toThrow("SIMULATION_PACKAGE_INVALID");
    expect(state.read()).toEqual({ active: "demo-b", previous: "demo-a", revision: 2 });
    values.set("demo-a", fixture("demo-a")); fail = true;
    await expect(state.rollback()).rejects.toThrow("SYNTHETIC_FAILURE");
    expect(state.read()).toEqual({ active: "demo-b", previous: "demo-a", revision: 2 });
  });
  it("revalidates before publication and prevents concurrent changes", async () => {
    let release!: () => void; let entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; }); const waiting = new Promise<void>(resolve => { entered = resolve; });
    const value = fixture("demo-a"); const state = new SimulatedPackageActivation(async () => value, async () => { entered(); await gate; });
    const pending = state.activate("demo-a"); await waiting;
    expect(state.read()).toEqual({ active: null, previous: null, revision: 0 });
    await expect(state.activate("demo-a")).rejects.toThrow("SIMULATION_BUSY");
    await expect(state.rollback()).rejects.toThrow("SIMULATION_BUSY");
    value.files["ui.txt"] = "SYNTHETIC:changed"; release();
    await expect(pending).rejects.toThrow("SIMULATION_PACKAGE_INVALID");
    expect(state.read()).toEqual({ active: null, previous: null, revision: 0 });
  });
});

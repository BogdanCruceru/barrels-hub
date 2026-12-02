import { describe, expect, it } from "vitest";
import { readStaticPresentation } from "./catalog-static-presentation";
import { createSyntheticReleaseCatalog } from "./release-catalog";
import { makeCatalogFixture, type CatalogScenario } from "./release-catalog-fixtures";

const path = "apps/web/src/components/presentation/OverviewCard.tsx";
const component = (markup: string) => "export default function OverviewCard() { return " + markup + "; }";

describe("synthetic presentation profile", () => {
  it("extracts inert structure, text and associated classes", () => {
    expect(readStaticPresentation(path, component('<section aria-label="Sinteză"><h2 className="card-title">Rezumat</h2></section>')))
      .toEqual({ component: "OverviewCard", html: '<section aria-label="Sinteză"><h2 class="card-title">Rezumat</h2></section>' });
    expect(readStaticPresentation("apps/web/src/HomePage.tsx", component("<div>Text</div>"))).toBeNull();
  });

  it.each([
    "import api from './api'; " + component("<div>Text</div>"),
    "export default function OverviewCard(props: unknown) { return <div>Text</div>; }",
    "export default async function OverviewCard() { return <div>Text</div>; }",
    "export default function OverviewCard() { const open = true; return <div>Text</div>; }",
    component("<div> {value} </div>"),
    component('<div onClick="something">Text</div>'),
    component('<div style="background: red">Text</div>'),
    component("<CustomComponent>Text</CustomComponent>"),
    component('<a href="/external">Go</a>'),
    component("<form><p>Text</p></form>"),
    component('<div dangerouslySetInnerHTML=""><p>Text</p></div>'),
    component("<div {...attributes}>Text</div>"),
    component("<div><span>Text</div>"),
  ])("rejects executable or unsupported presentation source %#", input => {
    expect(readStaticPresentation(path, input)).toBeNull();
  });

  it("blocks baseline behavior, unbound artifacts and the old CSS coverage for the same catalog entry", async () => {
    const data = makeCatalogFixture("presentation");
    const catalog = createSyntheticReleaseCatalog(data.sources);
    expect((await catalog.list()).body.offers[0]).toMatchObject({ reason: "READY", profile: "PRESENTATION_ONLY_V1" });
    const good = data.candidateProof;
    const css = good.files[0]!, tsx = good.files[1]!;
    for (const proof of [
      { ...good, coverage: "CSS_ONLY" as const },
      { ...good, refSha: "f".repeat(40) },
      { ...good, files: [css, { ...tsx, baselineContents: undefined }] },
      { ...good, files: [css, { ...tsx, baselineContents: component("<div>{loadData()}</div>") }] },
      { ...good, files: [css, { ...tsx, contents: tsx.contents.replace("OverviewCard", "OtherCard") }] },
    ]) {
      data.sources.readCandidate = async () => proof;
      expect((await catalog.list()).body.offers[0]?.reason).toBe("EVIDENCE_INSUFFICIENT_OR_EXPIRED");
    }
  });
});

async function ready(scenario: CatalogScenario) {
  const { lab, sources, manifest } = makeCatalogFixture(scenario);
  const catalog = createSyntheticReleaseCatalog(sources);
  const list = await catalog.list(), binding = list.bindings.get(manifest.releaseId);
  const { selection, review } = await catalog.resolve(manifest.releaseId, binding);
  expect(selection.reason).toBe("READY");
  if (!lab || !review) throw Error("LAB_REVIEW_MISSING");
  return { lab, review, catalog, manifest };
}

describe("Web-only synthetic laboratory", () => {
  it("requires the exact reviewed artifact and current approval through fake dispatch", async () => {
    const { lab, review } = await ready("presentation");
    const baseline = lab.web();
    expect(await lab.install({ ...review, filesDigest: "a".repeat(64) }, () => true)).toBe(false);
    expect(await lab.install({ ...review, baselineDeploymentId: "different" }, () => true)).toBe(false);
    let observations = 0;
    expect(await lab.install(review, () => ++observations === 1)).toBe(false);
    expect(lab.status()).toMatchObject({ operation: null, dispatches: 0, rollbacks: 0, execution: "NOT_EXECUTED", authorizedToDeploy: false });
    expect(lab.web()).toEqual(baseline);

    const attempts = await Promise.all([lab.install(review, () => true), lab.install(review, () => true)]);
    expect(attempts).toEqual([true, false]);
    const pending = lab.status();
    expect(pending.dispatches).toBe(1);
    expect(pending.operation?.state).toBe("RECONCILIATION_REQUIRED");
    expect(lab.rollback(pending.operation!.id)).toBe(false);
  });

  it.each(["presentation", "presentation-timeout"] as const)("reconciles once and verifies exact Web rollback for %s", async scenario => {
    const { lab, review, catalog, manifest } = await ready(scenario);
    const before = lab.web();
    expect(await lab.install(review, () => true)).toBe(true);
    const id = lab.status().operation!.id;
    const next = lab.web();
    expect(next.webSha).toBe(manifest.candidate.webSha);
    expect(next.assetsDigest).not.toBe(before.assetsDigest);
    expect(next.apiSha).toBe(before.apiSha);
    expect(next.schema).toEqual(before.schema);
    expect((await catalog.list()).body.offers[0]?.reason).toBe("OPERATION_UNRESOLVED");
    expect(lab.reconcile("other")).toBe(false);
    expect(lab.reconcile(id)).toBe(true);
    expect((await catalog.list()).body.offers[0]?.reason).toBe("INSTALLED");
    expect(lab.status().operation?.state).toBe("VERIFIED_SUCCESS");
    expect(lab.rollback(id)).toBe(true);
    expect(lab.status()).toMatchObject({ dispatches: 1, rollbacks: 1, operation: { state: "ROLLED_BACK" } });
    expect(lab.web()).toEqual(before);
    expect((await catalog.list()).body.offers[0]?.reason).toBe("READY");
    expect(lab.rollback(id)).toBe(false);
  });

  it.each([
    ["presentation-failure", "RECONCILED_FAILURE"],
    ["presentation-uncertain", "RECONCILIATION_REQUIRED"],
  ] as const)("leaves baseline and one dispatch for %s", async (scenario, state) => {
    const { lab, review, catalog } = await ready(scenario);
    const before = lab.web();
    expect(await lab.install(review, () => true)).toBe(true);
    const id = lab.status().operation!.id;
    expect(lab.reconcile(id)).toBe(true);
    expect(lab.reconcile(id)).toBe(true);
    expect(lab.rollback(id)).toBe(false);
    expect(lab.status()).toMatchObject({ dispatches: 1, rollbacks: 0, operation: { state } });
    expect(lab.web()).toEqual(before);
    if (state === "RECONCILIATION_REQUIRED") {
      expect(await lab.install(review, () => true)).toBe(false);
      expect((await catalog.list()).body.offers[0]?.reason).toBe("OPERATION_UNRESOLVED");
    }
  });
});

// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const css = readFileSync(resolve("src/styles.css"), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/--rt-([\w-]+):\s*(#[\da-f]{6})/gi)].map(m => [m[1], m[2]!]));
function luminance(hex: string): number {
  const components = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return components[0]! * 0.2126 + components[1]! * 0.7152 + components[2]! * 0.0722;
}
function contrast(a: string, b: string): number {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}
afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; delete document.documentElement.dataset.brand; });

describe("limited brand styling", () => {
  it.each(["organization-page", "inbox-filters"])("allows %s to fit a narrow Report & Track viewport without changing other pages", (className) => {
    const style = document.createElement("style"); style.textContent = css; document.head.append(style);
    document.body.innerHTML = `<section class="${className}"></section>`;
    expect(getComputedStyle(document.body).minWidth).toBe("320px");
    document.documentElement.dataset.brand = "report-track";
    expect(getComputedStyle(document.body).minWidth).toBe("0px");
    document.documentElement.dataset.brand = "barrel-hub";
    expect(getComputedStyle(document.body).minWidth).toBe("320px");
    document.documentElement.dataset.brand = "report-track";
    document.body.innerHTML = "<section>Another page</section>";
    expect(getComputedStyle(document.body).minWidth).toBe("320px");
  });
  it.each(["organization-tabs", "inbox-filter-options"])("gives Report & Track %s distinct button states without changing Barrel Hub", (className) => {
    // jsdom does not resolve these CSS custom properties; retain the real cascade
    // while substituting token values declared in the stylesheet for this check.
    const properties = Object.fromEntries([...css.matchAll(/(--(?:rt|brand)-[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]!]));
    let resolvedCss = css;
    for (let step = 0; step < 3; step++) resolvedCss = resolvedCss.replace(/var\((--(?:rt|brand)-[\w-]+)\)/g, (value, name: string) => properties[name] ?? value);
    const style = document.createElement("style"); style.textContent = resolvedCss; document.head.append(style);
    document.body.innerHTML = `<div class="${className}"><button>Inactive</button><button class="active">Selected</button></div>`;
    const controls = [...document.querySelectorAll("button")];
    const appearance = () => controls.map((el) => {
      const computed = getComputedStyle(el);
      return [computed.backgroundColor, computed.color, computed.borderTopWidth, computed.borderTopColor];
    });
    const legacy = appearance();
    document.documentElement.dataset.brand = "report-track";
    const commercial = appearance();
    expect(["var(--rt-surface)", "rgb(255, 255, 255)"]).toContain(commercial[0]![0]);
    expect(["var(--rt-navy)", "rgb(6, 58, 120)"]).toContain(commercial[0]![1]);
    expect(commercial[0]![2]).toBe("1px");
    expect(["var(--rt-navy)", "rgb(6, 58, 120)"]).toContain(commercial[0]![3]);
    expect(["var(--brand-primary)", "rgb(11, 99, 206)"]).toContain(commercial[1]![0]);
    expect(["var(--rt-surface)", "rgb(255, 255, 255)"]).toContain(commercial[1]![1]);
    expect(commercial[0]).not.toEqual(commercial[1]);
    document.documentElement.dataset.brand = "barrel-hub";
    expect(appearance()).toEqual(legacy);
    expect(legacy[1]!.slice(0, 2)).toEqual(["rgb(255, 253, 248)", "rgb(125, 50, 31)"]);
  });
  it.each(["8a2419", "9b5a23", "244536", "4f4a7d"])("keeps white text on Home action %s at AA contrast", hex => {
    expect(contrast("#ffffff", `#${hex}`)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["navy", "navy-deep", "blue", "green-strong"])("keeps white text on %s at AA contrast", token => {
    expect(contrast(tokens[token]!, tokens.surface!)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["text", "text-muted"])("keeps %s legible on both light surfaces", token => {
    for (const surface of ["surface", "background"]) expect(contrast(tokens[token]!, tokens[surface]!)).toBeGreaterThanOrEqual(4.5);
  });
  it("uses visible blue focus and muted input boundaries; bright green is only an accent", () => {
    expect(contrast(tokens.blue!, tokens.background!)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens["text-muted"]!, tokens.surface!)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens.green!, tokens.surface!)).toBeLessThan(4.5);

    expect(css).toContain("--brand-positive: var(--rt-green-strong)");
  });
  it("confines every new style rule to Report & Track, including responsive rules", () => {
    const style = document.createElement("style");
    style.textContent = css.split("/* Slice 5: presentation-only overrides.")[1]!.split("*/").slice(1).join("*/");
    document.head.append(style);
    function check(rules: CSSRuleList) {
      for (const rule of rules) {
        if ("cssRules" in rule) check((rule as CSSGroupingRule).cssRules);
        else expect((rule as CSSStyleRule).selectorText).toMatch(/^\[data-brand="report-track"\]/);
      }
    }
    expect(style.sheet?.cssRules.length).toBeGreaterThan(10);
    check(style.sheet!.cssRules);
  });
  it("keeps absent and explicit legacy branding visually equivalent for core surfaces", () => {
    const style = document.createElement("style"); style.textContent = css; document.head.append(style);
    document.body.innerHTML = '<div class="login-brand"></div><header class="topbar"></header><button class="primary">Action</button><a class="action-card problem"></a><a class="action-card information"></a><a class="action-card approval"></a><a class="action-card suggestion"></a>';
    const colors = () => [...document.body.children].map(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    const absent = colors(); document.documentElement.dataset.brand = "barrel-hub";
    expect(colors()).toEqual(absent);
    expect(absent.map(v => v[1])).toEqual(["rgb(20, 37, 30)", "rgb(20, 37, 30)", "rgb(214, 127, 46)", "rgb(138, 36, 25)", "rgb(155, 90, 35)", "rgb(36, 69, 54)", "rgb(79, 74, 125)"]);
  });
});

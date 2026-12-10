"use strict";

// Captures the built application against the synthetic Windows lab.
const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { isAbsolute, join, relative } = require("node:path");
const { chromium, devices, webkit } = require(process.env.BH_LAB_PLAYWRIGHT || "playwright");
const output = process.env.AI_HELP_EVIDENCE_DIR;
const allowed = new Set(["http://127.0.0.1:4188", "http://127.0.0.1:4189", "http://127.0.0.1:4191"]);
const targets = [
  { origin: "http://127.0.0.1:4189", brand: "report-track" },
  { origin: "http://127.0.0.1:4191", brand: "barrel-hub" },
];

async function exercise(browser, options, target, label, executive, mode) {
  const context = await browser.newContext({ ...options, serviceWorkers: "block" });
  let submissions = 0;
  try {
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (!allowed.has(url.origin)) return route.abort();
      if (mode === "simulated" && url.pathname === "/api/v1/help/catalog" && request.method() === "GET") {
        return route.fetch().then(async response => {
          if (!response.ok()) return route.fulfill({ response });
          return route.fulfill({ response, json: { ...await response.json(), generationEnabled: true } });
        });
      }
      if (url.pathname !== "/api/v1/help/questions" || request.method() !== "POST") return route.continue();
      submissions++;
      const question = request.postDataJSON();
      if (mode === "disabled") throw new Error("Generation attempted with the feature disabled");
      return route.fulfill({ headers: { "Access-Control-Allow-Origin": target.origin }, json: {
        requestId: question.requestId,
        status: "answered",
        text: "Deschide Acasă și alege Raportează o problemă. Completează formularul, apoi apasă Trimite cererea.",
        sources: [{ id: "report-problem", title: "Cum raportez o problemă?", route: "home",
          steps: ["În Acasă, alege Raportează o problemă.", "Completează formularul și apasă Trimite cererea."] }],
      } });
    });
    const page = await context.newPage();
    await page.goto(target.origin);
    await page.getByLabel("Nume utilizator", { exact: true }).fill(executive ? "aihelp-exec" : "aihelp-staff");
    await page.getByLabel("PIN", { exact: true }).fill(process.env.AI_HELP_LAB_PIN);
    await page.getByRole("button", { name: "Intră în aplicație" }).click();
    const trigger = page.getByRole("button", { name: "Asistent AI", exact: true });
    await trigger.waitFor();
    assert.equal(await trigger.count(), 1);
    await page.getByRole("link", { name: /Raportează o problemă/ }).click();
    await page.waitForURL(/\/new\?kind=PROBLEM_REPORT/);
    const draft = page.getByLabel("Titlu", { exact: true });
    await draft.fill("Ciornă sintetică păstrată");
    const path = page.url();
    await page.evaluate(() => window.scrollTo(0, 100));
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await trigger.evaluate(button => button.click());
    const panel = page.getByRole("dialog", { name: "Asistent AI", exact: true });
    await panel.waitFor();
    await panel.locator(".ai-help-guides").getByText("Cum raportez o problemă?", { exact: true }).waitFor();
    assert.equal(await panel.evaluate(element => element.matches(":modal")), options.viewport.width < 720);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (mode !== "disabled") {
      await panel.getByRole("button", { name: "Cum raportez o problemă?" }).click();
      await panel.getByRole("button", { name: "Trimite", exact: true }).click();
      const answer = panel.getByRole("log").locator(".ai-help-answer > p");
      await answer.waitFor();
      assert.match(await answer.textContent(), /Completează formularul/);
      assert.equal(submissions, 1);
    } else {
      assert.equal(await panel.getByRole("textbox").count(), 0);
      assert.equal(submissions, 0);
    }
    await page.screenshot({ path: join(output, `${target.brand}-${label}-${mode}.png`) });
    await panel.getByRole("button", { name: "Închide asistentul" }).click();
    assert.equal(page.url(), path);
    assert.equal(await draft.inputValue(), "Ciornă sintetică păstrată");
    assert.equal(await page.evaluate(() => window.scrollY), scrollBefore);
    if (executive && options.viewport.width < 720) {
      await page.getByRole("button", { name: "Administrativ", exact: true }).click();
      await page.getByRole("menuitem", { name: "Rapoarte", exact: true }).waitFor();
    }
    page.once("dialog", dialog => { void dialog.dismiss(); });
    await page.goBack();
    assert.equal(await trigger.count(), 1);
    console.log(`PASS ${target.brand} ${label} ${mode}`);
  } finally { await context.close(); }
}

async function main() {
  const mode = process.argv[2] ?? "simulated";
  if (!["simulated", "disabled"].includes(mode) || !output || !isAbsolute(output) ||
      !relative(join(__dirname, "../.."), output).startsWith("..") || !/^\d{4}$/.test(process.env.AI_HELP_LAB_PIN ?? "")) {
    throw new Error("LOCAL_UX_TARGET");
  }
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.BH_LAB_CHROME || undefined });
  try {
    for (const target of targets) {
      for (const width of [320, 390, 1280]) {
        const options = { viewport: { width, height: width < 720 ? 844 : 900 }, isMobile: width < 720, hasTouch: width < 720 };
        await exercise(browser, options, target, width < 720 ? `android-${width}` : "desktop-1280", width === 320, mode);
      }
    }
  } finally { await browser.close(); }
  if (process.env.AI_HELP_WEBKIT === "true") {
    const iphone = await webkit.launch();
    try { await exercise(iphone, devices["iPhone 13"], targets[0], "iphone", false, mode); }
    finally { await iphone.close(); }
  }
}
main().catch(() => { console.error("AI_HELP_BROWSER_CHECK_FAILED"); process.exitCode = 1; });

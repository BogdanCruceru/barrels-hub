"use strict";
const assert = require("node:assert/strict");
const { chromium } = require(process.env.BH_LAB_PLAYWRIGHT || "playwright");
const homes = new Set([
  "http://127.0.0.1:59112",
  "http://127.0.0.1:59116",
  "http://127.0.0.1:59118",
]);
async function login(page, origin, account = "lab-staff", route = "") {
  assert.ok(homes.has(origin));
  await page.goto(origin + route);
  await page.getByLabel("Nume utilizator", { exact: true }).fill(account);
  await page.getByLabel("PIN", { exact: true }).fill(process.env.BH_LAB_PIN);
  await page.getByRole("button", { name: "Intră în aplicație" }).click();
}
async function normal(exe, viewport) {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    if (viewport.width === 1280) {
      const sugg = await browser.newPage({ viewport });
      sugg.setDefaultTimeout(10000);
      await login(sugg, "http://127.0.0.1:59112", "lab-dept");
      await sugg.getByRole("link", { name: /Sugestii și informări/ }).click();
      await sugg.getByRole("link", { name: /Sugestie.*Propune/ }).click();
      await sugg.getByLabel(/^Locația/).selectOption({ label: "Locație de laborator" });
      await sugg.getByLabel("Titlu", { exact: true }).fill("Sugestie de laborator");
      await sugg
        .getByLabel("Descriere", { exact: true })
        .fill("Descriere pentru verificarea locală a fluxului existent.");
      await sugg
        .getByLabel("Care este beneficiul așteptat?")
        .fill("Trasabilitatea verificării locale.");
      await sugg.locator('button[type="submit"]').click();
      await sugg.waitForURL(/\/requests\?created=/);
      await sugg.close();
    }
    const page = await browser.newPage({ viewport, acceptDownloads: true });
    page.setDefaultTimeout(10000);
    await login(page, "http://127.0.0.1:59112");
    await page.getByRole("link", { name: /Sugestii și informări/ }).click();
    await page.getByRole("link", { name: /Sugestie.*Propune/ }).click();
    assert.ok(page.url().includes("/new?kind=SUGGESTION"));
    await page.goBack();
    await page.getByRole("link", { name: /Informări.*Conversații/ }).click();
    const target = await page
      .getByRole("link", { name: /Verificare locală fișiere/ })
      .first()
      .getAttribute("href");
    assert.ok(target);
    await page.getByRole("link", { name: "Informare nouă" }).click();
    await page.getByLabel("Subiect", { exact: true }).fill("Interfață " + viewport.width);
    await page.getByLabel("Toți utilizatorii activi").check();
    const preview = page.getByRole("button", {
      name: /2 destinatari selectați.*Vezi lista destinatarilor/,
    });
    await preview.waitFor();
    await preview.click();
    await page.getByText("lab-exec", { exact: true }).waitFor();
    await page.getByLabel("Mesaj", { exact: true }).fill("Verificare locală în browser");
    await page.getByRole("button", { name: "Trimite", exact: true }).click();
    await page.getByRole("button", { name: "Confirmă trimiterea" }).click();
    await page.getByRole("heading", { name: "Interfață " + viewport.width }).waitFor();
    const editor = page.locator("textarea");
    await editor.fill("Draft local");
    await page.getByRole("button", { name: "Atașează fișiere" }).click();
    await page.locator('input[accept="application/pdf,.pdf"]').setInputFiles({
      name: "draft.pdf",
      mimeType: "application/pdf",
      buffer: require("./verify.cjs").pdf(),
    });
    assert.equal(await page.locator('[data-pwa-draft="true"]').count(), 1);
    assert.ok(
      await editor.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize) >= 16),
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => navigator.serviceWorker.ready);

    const draftUrl = page.url();
    await page.evaluate(
      async (url) =>
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent("message", {
            source:
              navigator.serviceWorker.controller ?? (await navigator.serviceWorker.ready).active,
            data: { action: "barrels-open-notification", url },
          }),
        ),
      target,
    );
    const deferred = page.getByRole("button", { name: "Deschide notificarea" });
    await deferred.waitFor();
    assert.equal(page.url(), draftUrl);
    assert.equal(await editor.inputValue(), "Draft local");
    await page.getByRole("button", { name: "Elimină" }).click();
    await editor.fill("");
    await deferred.click();
    await page.waitForURL("**" + target);
    await page
      .getByRole("button", { name: /Descarcă Document de laborator.pdf/ })
      .first()
      .waitFor();
    let gets = 0;
    page.on("request", (r) => {
      if (r.method() === "GET" && new URL(r.url()).pathname.endsWith("/document.pdf")) gets++;
    });
    assert.equal(await page.locator("iframe,object,embed").count(), 0);
    const pending = page.waitForEvent("download");
    await page
      .getByRole("button", { name: /Descarcă Document de laborator.pdf/ })
      .first()
      .click();
    const result = await pending;
    assert.equal(result.suggestedFilename(), "Document de laborator.pdf");
    assert.equal(gets, 1);
    const input = await result.createReadStream(),
      buffers = [];
    for await (const chunk of input) buffers.push(chunk);
    assert.ok(Buffer.concat(buffers).equals(require("./verify.cjs").pdf()));
    // Exercise the actual browser PUT and publish an attachment-only reply.
    const unique = "document-" + require("node:crypto").randomUUID() + ".pdf";
    await page.getByRole("button", { name: "Atașează fișiere" }).click();
    await page.locator('input[accept="application/pdf,.pdf"]').setInputFiles({
      name: unique,
      mimeType: "application/pdf",
      buffer: require("./verify.cjs").pdf(),
    });
    await page.getByRole("button", { name: "Trimite", exact: true }).click();
    await page.getByRole("button", { name: "Descarcă " + unique, exact: true }).waitFor();
    console.log(
      "PASS browser",
      viewport.width,
      viewport.height,
      "· sugestie, informare, confirmare, draft PDF, descărcare originală",
    );
  } finally {
    await browser.close();
  }
}
async function cold(exe) {
  const fixture = require("./verify.cjs"),
    token = (await fixture.login("lab-exec")).accessToken;
  const thread = (await fixture.request("/communications", token)).find(
    (t) => t.subject === "Verificare locală fișiere",
  );
  assert.ok(thread);
  const url = "/communications/" + thread.id,
    origin = "http://127.0.0.1:59112";
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    for (const [account, authorized] of [
      ["lab-exec", true],
      ["lab-dept", false],
    ]) {
      const page = await browser.newPage();
      page.setDefaultTimeout(10000);
      await login(page, origin, account, url);
      await page.waitForURL("**" + url);
      if (authorized)
        await page.getByRole("heading", { name: thread.subject, exact: true }).waitFor();
      else {
        await page.getByRole("alert").first().waitFor();
        assert.equal(
          await page.getByRole("heading", { name: thread.subject, exact: true }).count(),
          0,
        );
      }
      await page.close();
    }
    console.log("PASS · ruta Push după login, acces participant și refuz neparticipant.");
  } finally {
    await browser.close();
  }
}
async function mixed(exe) {
  const b = await chromium.launch({ executablePath: exe, headless: true });
  try {
    const old = await b.newPage(),
      newer = await b.newPage();
    await login(old, "http://127.0.0.1:59116");
    await old.getByRole("link", { name: /Trimite o sugestie/ }).waitFor();
    await old.evaluate(() => navigator.serviceWorker.ready);
    await old.reload();
    await old.getByRole("link", { name: /Trimite o sugestie/ }).click();
    assert.ok(old.url().includes("kind=SUGGESTION"));
    await login(newer, "http://127.0.0.1:59118");
    await newer.getByRole("link", { name: /Sugestii și informări/ }).click();
    await newer.getByText(/indisponibile pe versiunea curentă/).waitFor();
    await newer.getByRole("link", { name: /Sugestie.*Propune/ }).click();
    assert.ok(newer.url().includes("kind=SUGGESTION"));
    console.log("PASS Web A/PWA A + API B, Web B + API A");
  } finally {
    await b.close();
  }
}
(async () => {
  if (process.argv.includes("--cold")) return cold(process.env.BH_LAB_CHROME);
  if (process.argv.includes("--mixed")) return mixed(process.env.BH_LAB_CHROME);
  await normal(process.env.BH_LAB_CHROME, { width: 1280, height: 800 });
  await normal(process.env.BH_LAB_EDGE, { width: 390, height: 844 });
})().catch((e) => {
  console.error(
    "BROWSER_VERIFY_FAILED",
    e.name,
    String(e.message).split("\n").slice(0, 4).join(" ").slice(0, 350),
  );
  process.exitCode = 1;
});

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

async function assertDocked(panel, viewport) {
  const withinViewport = await panel.evaluate((dialog, bounds) => {
    const top = bounds?.top ?? window.visualViewport.offsetTop;
    const bottom = bounds?.bottom ?? (top + window.visualViewport.height);
    return [".ai-help-heading", ".ai-help-close", ".ai-help-compose", "textarea", "button[type=submit]"].every(selector => {
      const rect = dialog.querySelector(selector).getBoundingClientRect();
      return rect.height > 0 && rect.top >= top - 1 && rect.bottom <= bottom + 1;
    });
  }, viewport);
  assert.equal(withinViewport, true, "Header and composer fit inside the visible viewport");
}

async function waitForLatest(page) {
  await page.waitForFunction(() => {
    const content = document.querySelector(".ai-help-panel[open] .ai-help-content");
    return content.scrollHeight > content.clientHeight &&
      content.scrollHeight - content.clientHeight - content.scrollTop <= 2;
  });
}

async function scrollPosition(content, position) {
  return content.evaluate(async (element, ratio) => {
    element.scrollTop = Math.round(ratio * (element.scrollHeight - element.clientHeight));
    // Deliver the browser scroll event before an intercepted reply is completed.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return element.scrollTop;
  }, position);
}

async function exerciseScroll(page, panel, width, releaseReply, pageScrollBefore) {
  const content = panel.getByRole("region", { name: "Conversație și ghiduri" });
  const conversation = panel.getByRole("log");
  const input = panel.getByRole("textbox", { name: "Întrebarea ta" });
  const send = panel.getByRole("button", { name: "Trimite", exact: true });
  const submit = async n => {
    await input.fill("Cum folosesc aplicația? Întrebarea " + n);
    await send.click();
  };
  await assertDocked(panel);
  for (let turn = 1; turn <= 10; turn++) {
    await submit(turn);
    await conversation.getByText("Răspuns simulat " + turn + ".", { exact: false }).waitFor();
    await assertDocked(panel);
  }
  assert.equal(await conversation.locator(".ai-help-question").count(), 10);
  assert.equal(await conversation.locator(".ai-help-answer").count(), 10);
  assert.equal(await panel.locator(".ai-help-suggestions").evaluate(element => element.open), false);

  await waitForLatest(page);

  assert.equal(await scrollPosition(content, 0), 0);
  assert.ok(await conversation.getByText(/Întrebarea 1$/).evaluate(element => {
    const message = element.getBoundingClientRect();
    const view = element.closest(".ai-help-content").getBoundingClientRect();
    return message.top >= view.top && message.bottom <= view.bottom;
  }), "The first question is visible when scrolling to the conversation start");
  await assertDocked(panel);
  await submit(11);
  await panel.getByRole("button", { name: "Oprește așteptarea" }).waitFor();
  assert.equal(await send.isDisabled(), true);
  await waitForLatest(page);
  await assertDocked(panel);

  const reading = await scrollPosition(content, 0.15);
  releaseReply();
  await conversation.getByText("Răspuns simulat 11.", { exact: false }).waitFor();
  assert.equal(await conversation.locator(".ai-help-answer").count(), 11);
  assert.ok(Math.abs((await content.evaluate(element => element.scrollTop)) - reading) <= 2,
    "The arriving answer leaves the reader near the same earlier messages");
  await assertDocked(panel);


  assert.equal(await page.evaluate(() => window.scrollY), pageScrollBefore,
    "Sending questions and scrolling the conversation leave the page position unchanged");
  const resizedWidth = width < 720 ? 880 : 390;
  await scrollPosition(content, 1);
  await page.setViewportSize({ width: resizedWidth, height: 525 });
  try {
    await page.waitForFunction(isMobile =>
      document.querySelector(".ai-help-panel[open]")?.matches(":modal") === isMobile, resizedWidth < 720);
    await assertDocked(panel);

    await waitForLatest(page);
  } catch (error) {
    const geometry = await panel.evaluate(dialog => {
      const area = dialog.querySelector(".ai-help-content");
      return {modal:dialog.matches(":modal"),width:innerWidth,height:innerHeight,
        visualWidth:visualViewport.width, panelHeight:dialog.clientHeight, top:area.scrollTop,
        client:area.clientHeight, total:area.scrollHeight};
    });
    throw new assert.AssertionError({ message:"Resized chat layout " + JSON.stringify(geometry), cause:error });
  }

  if (resizedWidth >= 720) {
    await page.setViewportSize({ width, height: 650 });
    await page.waitForFunction(() => document.querySelector(".ai-help-panel[open]")?.matches(":modal"));
  }

  // Simulate the visual viewport resize and pan produced by a virtual keyboard.
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 260 },
      offsetTop: { configurable: true, value: 32 },
    });
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
  });
  await assertDocked(panel, { top: 32, bottom: 292 });
  await waitForLatest(page);
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    Reflect.deleteProperty(viewport, "height");
    Reflect.deleteProperty(viewport, "offsetTop");
    viewport.dispatchEvent(new Event("resize"));
  });
  await assertDocked(panel);

}

function sampleReport(findings = false) {
  return {
    title: "Raport operațional", asOf: "2026-12-09T22:00:00.000Z", timezone: "Europe/Bucharest",
    filters: { view:"report", state:null, withinState:null, period:"this_month", from:null, to:null, location:null,
      division:null, assignee:null, requestKind:null, subject:null, group:"location", compare:true, reportDomain:"both", compareWith:null, reset:false },
    periods: [{ label:"Perioada selectată", from:"2026-11-30T22:00:00.000Z", until:"2026-12-09T22:00:00.000Z" },
      { label:"Perioada de comparație", from:"2026-10-31T22:00:00.000Z", until:"2026-11-09T22:00:00.000Z" }],
    locations:["Nord","Sud"],
    facts:[
      {id:"current_tasks",label:"Taskuri în perioada selectată",value:5,unit:"count"},
      {id:"previous_tasks",label:"Taskuri în perioada de comparație",value:2,unit:"count"},
      {id:"current_blocked",label:"Taskuri blocate",value:1,unit:"count"},
      {id:"current_resolution_hours",label:"Durată mediană de rezolvare",value:72,unit:"hours",sample:1},
    ],
    tables:[{ title:"Taskuri pe locații", columns:["Locație","Perioada selectată","Perioada de comparație"],
      rows:[{cells:["Nord","3","2"]},{cells:["Sud","2","0"]},...(findings ? [{cells:["Locație fără activitate","0","0"]}] : [])] }],
    sources:["reports"], limits:["Cohortele sunt definite după data creării. Cazuri sintetice."],
    narrative:{ observations:["current_tasks","current_blocked"],interpretations:[],
      recommendations:[{action:"review_blocks",facts:["current_blocked"]}] },
    ...(findings ? {
      periodAsOf: "2026-12-09T22:00:00.000Z",
      presentation: { detail:"report", conclusions:["În perioada selectată apar cu 3 taskuri mai multe."],
        recommendations:[{text:"Verifică taskul blocat și confirmă următoarea actualizare."}], metrics:["current_tasks","previous_tasks"] },
    } : {}),
  };
}

async function exercise(browser, options, target, label, executive, mode) {
  const findings = mode === "findings";
  const phaseThree = mode === "phase3" || findings;
  const scrollMode = mode === "scroll" || phaseThree;
  const context = await browser.newContext({ ...options, serviceWorkers: "block" });
  let submissions = 0;
  let releaseReply;
  const delayedReply = new Promise(resolve => { releaseReply = resolve; });
  try {
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (!allowed.has(url.origin)) return route.abort();
      if (mode !== "disabled" && url.pathname === "/api/v1/help/catalog" && request.method() === "GET") {
        const response = await route.fetch({ maxRedirects: 0 });
        if (!response.ok()) return route.fulfill({ response });
        return route.fulfill({ response, json: { ...await response.json(), generationEnabled: true } });
      }
      if (url.pathname !== "/api/v1/help/questions" || request.method() !== "POST") return route.continue();
      submissions++;
      const question = request.postDataJSON();
      if (mode === "disabled") {
        await route.abort();
        throw new Error("Generation attempted with the feature disabled");
      }
      const text = scrollMode
        ? "Răspuns simulat " + submissions + ".\n" + "Deschide ghidul și completează câmpurile necesare.\n".repeat(10)
        : "Deschide Acasă și alege Raportează o problemă. Completează formularul, apoi apasă Trimite cererea.";
      if (scrollMode && submissions === 11) await delayedReply;
      if (phaseThree) {
        assert.equal(question.operational,true);
        if (submissions > 1) {
          assert.deepEqual(question.operationalContext,sampleReport(findings).filters);
          if (findings) assert.equal(question.operationalPeriodAsOf,sampleReport(true).periodAsOf);
        }
      }
      return route.fulfill({ headers: { "Access-Control-Allow-Origin": target.origin }, json: {
        requestId: question.requestId,
        status: "answered",
        text: findings ? "Răspuns simulat " + submissions + ". Sunt 5 taskuri în perioada selectată, față de 2 anterior." :
          phaseThree ? "## Rezumat sintetic\n" + text + "\n- **Indicatori verificați**\n- Set de date sintetic" : text,
        ...(phaseThree ? { result:sampleReport(findings) } : {}),
        sources: findings ? [] : [{ id: "report-problem", title: "Cum raportez o problemă?", route: "home",
          steps: ["În Acasă, alege Raportează o problemă.", "Completează formularul și apasă Trimite cererea."] }],
      } });
    });
    const page = await context.newPage();
    if (scrollMode) {
      page.setDefaultTimeout(8500);
      console.log("CHECK", label);
    }
    await page.goto(target.origin);
    await page.getByLabel("Nume utilizator", { exact: true }).fill(phaseThree ? "ai-p3-exns" : executive ? "aihelp-exec" : "aihelp-staff");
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

    await panel.locator(".ai-help-guides").getByText(findings ? "Ce necesită atenția mea astăzi?" : "Cum raportez o problemă?",
      { exact: true }).waitFor();
    if (findings) {
      await panel.getByRole("button", { name: "Generează un raport de activitate.", exact:true }).click();
      assert.equal(await panel.getByRole("textbox").inputValue(), "Generează un raport de activitate.");
      assert.equal(submissions,0);
    }
    assert.equal(await panel.evaluate(element => element.matches(":modal")), options.viewport.width < 720);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (scrollMode) {
      await exerciseScroll(page, panel, options.viewport.width, releaseReply, scrollBefore);

      assert.equal(submissions, 11);
    } else if (mode !== "disabled") {
      await panel.getByRole("button", { name: "Cum raportez o problemă?" }).click();
      await panel.getByRole("button", { name: "Trimite", exact: true }).click();
      const answer = panel.getByRole("log").locator(".ai-help-answer .ai-help-markdown > p");
      await answer.waitFor();
      assert.match(await answer.textContent(), /Completează formularul/);
      assert.equal(submissions, 1);
    } else {
      assert.equal(await panel.getByRole("textbox").count(), 0);
      assert.equal(submissions, 0);
    }
    if (phaseThree) {
      await page.setViewportSize(options.viewport);
      await page.waitForFunction(width => innerWidth === width, options.viewport.width);
      await page.waitForFunction(mobile => document.querySelector(".ai-help-panel[open]")?.matches(":modal") === mobile,
        options.viewport.width < 720);
      const current = panel.locator(".ai-help-result").last();
      assert.equal(await current.locator("dd").first().textContent(),"5");
      assert.equal(await current.locator("tbody tr").count(),2);
      assert.equal(await current.getByRole("link",{name:"Rapoarte",exact:true}).getAttribute("href"),"/admin/reports");
      if (findings) {
        const direct = panel.locator(".ai-help-answer-direct").last();
        assert.match(await direct.textContent(), /Sunt 5 taskuri în perioada selectată, față de 2 anterior/);
        assert.deepEqual(await current.locator("h4").allTextContents(), ["Concluzii","Recomandări","Indicatori","Surse"]);
        const table = current.getByText("Taskuri pe locații", { exact:true }).first();
        assert.equal(await current.locator("details:has(table)").evaluate(element => element.open),false);
        if (options.viewport.width >= 720) await verifyExpanded(page,panel);
        else assert.equal(await panel.locator(".ai-help-expand").isVisible(),false);
        await table.click();
        await current.getByRole("button",{name:/Arată distribuția completă/}).click();
        assert.equal(await current.locator("tbody tr").count(),3);
        await current.getByRole("button",{name:"Ascunde rândurile cu zero"}).click();
      } else {
        assert.equal(await panel.locator(".ai-help-markdown strong").last().textContent(),"Indicatori verificați");
      }
      if (findings && options.viewport.width >= 720) await panel.getByRole("button",{name:"Extinde panoul"}).click();
      await current.evaluate((element,showAnswer) => {
        const view=element.closest(".ai-help-content");
        const top=showAnswer ? element.closest(".ai-help-answer") : element;
        view.scrollTop+=top.getBoundingClientRect().top-view.getBoundingClientRect().top-9;
      },findings);
      await assertDocked(panel);
    }
    if (mode !== "scroll") await page.screenshot({ path: join(output, `${target.brand}-${label}-${mode}.png`) });
    // Real viewport resizes may reflow the page. Verify closing at the current size.
    const expectedScroll = scrollMode ? await page.evaluate(() => window.scrollY) : scrollBefore;
    await panel.getByRole("button", { name: "Închide asistentul" }).click();

    assert.equal(page.url(), path);
    assert.equal(await draft.inputValue(), "Ciornă sintetică păstrată");
    assert.equal(await page.evaluate(() => window.scrollY), expectedScroll, "Closing leaves the page position unchanged");
    if (!scrollMode && executive && options.viewport.width < 720) {
      await page.getByRole("button", { name: "Administrativ", exact: true }).click();
      await page.getByRole("menuitem", { name: "Rapoarte", exact: true }).waitFor();
    }
    page.once("dialog", dialog => { void dialog.dismiss(); });
    await page.goBack();
    assert.equal(await trigger.count(), 1);
    console.log(`PASS ${target.brand} ${label} ${mode}`);
  } finally {
    releaseReply();
    await context.close();
  }
}

async function verifyExpanded(page,panel) {
  const box = panel.getByRole("textbox");
  const content = panel.getByRole("region",{name:"Conversație și ghiduri"});
  const before = await panel.boundingBox();
  const pageScroll = await page.evaluate(() => window.scrollY);
  await box.fill("Ciornă păstrată la redimensionarea asistentului");
  await scrollPosition(content,0.2);
  await panel.getByRole("button",{name:"Extinde panoul"}).click();
  assert.ok((await panel.boundingBox()).width > before.width);
  assert.equal(await panel.locator(".ai-help-expand").getAttribute("aria-pressed"),"true");
  assert.equal(await box.inputValue(),"Ciornă păstrată la redimensionarea asistentului");
  assert.equal(await panel.locator(".ai-help-question").count(),11);
  assert.ok(await content.evaluate(view => view.scrollTop < view.scrollHeight-view.clientHeight-24));
  await assertDocked(panel);
  await panel.getByRole("button",{name:"Restrânge panoul"}).click();
  assert.equal((await panel.boundingBox()).width,before.width);
  assert.equal(await box.inputValue(),"Ciornă păstrată la redimensionarea asistentului");
  assert.equal(await page.evaluate(() => window.scrollY),pageScroll);
}

async function verifyFindingsEntry(browser,origin) {
  const accounts = [
    { user:"ai-p3-exns", first:"Ce necesită atenția mea astăzi?", count:4 },
    { user:"ai-p3-dno", first:"Ce situații necesită intervenția mea?", count:3 },
    { user:"ai-p3-a", first:"Ce taskuri am de rezolvat?", count:3 },
  ];
  for (const { user, first, count } of accounts) {
    const context = await browser.newContext({ viewport:{width:1280,height:900}, serviceWorkers:"block" });
    try {
      await context.route("**/*",async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (!allowed.has(url.origin) || url.pathname === "/api/v1/help/questions") return route.abort();
        if (request.method() !== "GET" || url.pathname !== "/api/v1/help/catalog") return route.continue();
        const response = await route.fetch({maxRedirects:0});
        const catalog = await response.json();
        assert.equal(catalog.generationEnabled,false);
        return route.fulfill({response,json:{...catalog,generationEnabled:true}});
      });
      const page = await context.newPage();
      assert.equal((await page.goto(origin+"/")).status(),200);
      const name = page.getByLabel("Nume utilizator",{exact:true});
      const pin = page.getByLabel("PIN",{exact:true});
      const signIn = page.getByRole("button",{name:"Intră în aplicație"});
      await signIn.waitFor();
      assert.equal(page.url(),origin+"/login");
      assert.ok(await name.isVisible() && await pin.isVisible());
      if (user === "ai-p3-exns") await page.screenshot({path:join(output,"login-root.png")});
      await name.fill(user);
      await pin.fill(process.env.AI_HELP_LAB_PIN);
      await signIn.click();
      await page.getByRole("button",{name:"Asistent AI",exact:true}).click();
      const panel = page.getByRole("dialog",{name:"Asistent AI"});
      const suggestion = panel.getByRole("button",{name:first,exact:true});
      await suggestion.waitFor();
      assert.equal(await panel.locator(".ai-help-suggestion").count(),count);
      await suggestion.click();
      assert.equal(await panel.getByRole("textbox").inputValue(),first);
      assert.equal(await panel.locator(".ai-help-question").count(),0);
      assert.ok(await panel.getByText("Ghidurile aplicației",{exact:true}).isVisible());
    } finally { await context.close(); }
  }
  console.log("PASS root login and Executive/Manager/Staff suggestions with local generation off");
}

async function main() {
  const mode = process.argv[2] ?? "simulated";
  if (!["simulated", "disabled", "scroll", "phase3", "findings"].includes(mode) || !/^\d{4}$/.test(process.env.AI_HELP_LAB_PIN ?? "") ||
      (mode !== "scroll" && (!output || !isAbsolute(output) || !relative(join(__dirname, "../.."), output).startsWith("..")))) {
    throw new Error("LOCAL_UX_TARGET");
  }
  const testTargets = (["scroll","phase3","findings"].includes(mode)) ? [{ ...targets[0], origin: process.env.AI_HELP_SCROLL_URL ?? targets[0].origin }] : targets;
  if (testTargets.some(target => !allowed.has(target.origin) || target.origin === "http://127.0.0.1:4188")) {
    throw new Error("LOCAL_UX_TARGET");
  }
  if (mode !== "scroll") await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.BH_LAB_CHROME || undefined });
  try {
    if (mode === "findings") await verifyFindingsEntry(browser,testTargets[0].origin);
    for (const target of testTargets) {
      for (const width of [320, 390, 1280]) {
        const options = { viewport: { width, height: width < 720 ? 844 : 900 }, isMobile: width < 720, hasTouch: width < 720 };
        await exercise(browser, options, target, width < 720 ? `android-${width}` : "desktop-1280", width === 320, mode);
      }
    }
  } finally { await browser.close(); }
  if (process.env.AI_HELP_WEBKIT === "true") {
    const iphone = await webkit.launch();
    try { await exercise(iphone, devices["iPhone 13"], testTargets[0], "iphone", false, mode); }
    finally { await iphone.close(); }
  }
}
main().catch(error => {
  const detail = error instanceof assert.AssertionError ? error.message :
    error.name === "TimeoutError" ? error.message.split("\n").find(line => line.includes("Timeout")) : error.name;
  console.error("AI_HELP_BROWSER_CHECK_FAILED", detail);
  process.exitCode = 1;
});

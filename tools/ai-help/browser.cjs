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
  const geometry = await panel.evaluate((dialog, bounds) => {
    const top = bounds?.top ?? window.visualViewport.offsetTop;
    const bottom = bounds?.bottom ?? (top + window.visualViewport.height);
    const outside = [".ai-help-heading", ".ai-help-close", ".ai-help-compose", "textarea", "button[type=submit]"]
      .map(selector => {
        const rect = dialog.querySelector(selector).getBoundingClientRect();
        return { selector, top:rect.top, bottom:rect.bottom, height:rect.height };
      }).filter(rect => rect.height <= 0 || rect.top < top - 1 || rect.bottom > bottom + 1);
    return { top, bottom, panelTop:dialog.getBoundingClientRect().top, panelScroll:dialog.scrollTop, outside };
  }, viewport);
  assert.equal(geometry.outside.length, 0, "Header and composer fit inside the visible viewport "+JSON.stringify(geometry));
}

function scrollOffset(content) {
  return content.evaluate(view => view.scrollTop);
}

async function assertScrollOffset(content, expected, message) {
  const actual = await scrollOffset(content);
  assert.ok(Math.abs(actual - expected) <= 2, message + " " + JSON.stringify({ expected, actual }));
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
  assert.ok(await conversation.getByText(/Întrebarea 11$/).evaluate(element => {
    const view = element.closest(".ai-help-content").getBoundingClientRect();
    const message = element.getBoundingClientRect();
    return message.top >= view.top && message.bottom <= view.bottom;
  }),"The new question is visible while waiting for the reply");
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
  const beforeResize = await scrollPosition(content, 0.15);
  await page.setViewportSize({ width: resizedWidth, height: 525 });
  try {
    await page.waitForFunction(isMobile =>
      document.querySelector(".ai-help-panel[open]")?.matches(":modal") === isMobile, resizedWidth < 720);
    await assertDocked(panel);
    await assertScrollOffset(content,beforeResize,"Resizing preserves the reading offset");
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
  await assertScrollOffset(content,beforeResize,"The visual viewport update preserves the reading offset");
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

function progressiveReply(question, number) {
  const reply = { requestId: question.requestId, status: "answered", sources: [] };
  if (number === 2) {
    return { ...reply, text: "## Rezumat sintetic\nVerifică **indicatorii raportați** pentru selecția ta.\n\n" +
      ("Confirmă datele și consultă explicația înainte să alegi o acțiune. ".repeat(14)) +
      "\n- Revizuiește documentele locale.\n- Verifică rezultatele sintetice." };
  }
  if (number < 11) return { ...reply, text: "Răspuns simulat " + number + "." };
  const report = sampleReport(true);
  report.presentation.recommendations[0].reference = { label: "Deschide taskul sintetic",
    destination: { route: "tasks", id: "00000000-0000-4000-8000-000000000033" } };
  const detail = [
    "Raportul compară volumele înregistrate în două intervale. Cohortele folosesc data creării. Diferența descrie doar selecția verificată.",
    "În Nord apar trei taskuri în perioada selectată și două în perioada precedentă. În Sud apar două în perioada selectată.",
    "Indicatorul de blocaj identifică o lucrare în așteptare. Verifică ultima actualizare și următoarea acțiune înainte de a decide prioritățile.",
    "Volumul observat are un rol descriptiv. Pentru o decizie operațională, verifică termenele, starea lucrărilor și accesul în aplicație.",
    "Tabelul permite consultarea distribuției pe locații. Poți afișa distribuția completă pentru rândurile cu zero în ambele perioade.",
    "Verifică semnalele operaționale pe perioada selectată înainte de a începe o comparație pe alt interval sau pentru altă locație.",
    "Exemplele din această conversație provin exclusiv din scenariul sintetic. Sursele, perioadele și definițiile sunt disponibile mai jos.",
  ].join(" ");
  return { ...reply, result: report, text: "Răspuns simulat " + number + ". Sunt 5 taskuri față de 2 anterior. " + detail +
    " Sfârșitul raportului simulat." };
}

async function exerciseManualScroll(page, panel, viewport, route, photo, pageScrollBefore, releaseReport) {
  const content = panel.getByRole("region", { name: "Conversație și ghiduri" });
  const conversation = panel.getByRole("log");
  const box = panel.getByRole("textbox", { name: "Întrebarea ta" });
  const skip = panel.getByRole("button", { name: "Afișează răspunsul complet" });
  const jump = panel.getByRole("button", { name: "Mergi la finalul conversației" });
  const answers = conversation.locator(".ai-help-answer");
  const send = async n => {
    await box.fill("Întrebare sintetică " + n);
    await panel.getByRole("button", { name: "Trimite", exact: true }).click();
  };
  const submit = async n => {
    await send(n);
    const answer = answers.last();
    await conversation.locator("article").last().locator(".ai-help-answer").waitFor();
    return answer;
  };
  assert.equal(await box.getAttribute("placeholder"), "Cu ce te pot ajuta?");
  assert.ok(await box.evaluate(element => {
    const rect = element.labels[0].getBoundingClientRect();
    return rect.width <= 1 && rect.height <= 1;
  }),"The composer retains a visually hidden accessible label");
  await assertDocked(panel);

  const short = await submit(1);
  assert.equal(await short.textContent(),"Răspuns simulat 1.");
  assert.equal(await short.getAttribute("aria-busy"),null);
  assert.equal(await jump.count(),0,"Spare reply room is not counted as content");
  const markdown = await submit(2);
  assert.equal(await markdown.getAttribute("aria-busy"),"true");
  assert.equal(await markdown.locator("h3").textContent(),"Rezumat sintetic");
  assert.doesNotMatch(await markdown.textContent(), /\*\*|##|Revizuiește documentele locale/);
  const beforeSkip = await scrollOffset(content);
  await skip.click();
  await skip.waitFor({state:"hidden"});
  await assertScrollOffset(content,beforeSkip,"Showing the full reply does not move the conversation");
  assert.equal(await markdown.locator("strong").textContent(),"indicatorii raportați");
  assert.equal(await markdown.locator("ul li").count(),2);
  for (let turn = 3; turn <= 10; turn++) {
    await submit(turn);
    await conversation.getByText("Răspuns simulat " + turn + ".",{exact:true}).waitFor();
  }
  assert.equal(await conversation.locator(".ai-help-question").count(),10);
  assert.equal(await answers.count(),10);
  assert.equal(await panel.locator(".ai-help-suggestions").evaluate(element => element.open),false);
  await send(11);
  const waiting = conversation.getByText("Se pregătește răspunsul…", {exact:true});
  await waiting.waitFor();
  const question = conversation.getByText("Întrebare sintetică 11",{exact:true});
  const inViewport = element => {
    const view = element.closest(".ai-help-content").getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  };
  assert.ok(await question.evaluate(inViewport) && await waiting.evaluate(inViewport),
    "Submission initially shows the new question and the reply opening");
  const initialOffset = await scrollOffset(content);
  releaseReport();
  const report = answers.last();
  const lead = report.locator(".ai-help-answer-direct");
  await report.getByText(/Răspuns simulat 11/).waitFor();
  assert.equal(await report.getAttribute("aria-busy"),"true");
  assert.equal(await report.locator("table, dl").count(),0);
  assert.ok(await lead.evaluate(element => {
    const view = element.closest(".ai-help-content").getBoundingClientRect();
    const firstLine = element.getBoundingClientRect().top;
    return firstLine >= view.top && firstLine < view.bottom;
  }),"The first rendered line is visible without a second jump");
  await assertScrollOffset(content,initialOffset,"The reply starts at the initial reading position");

  const waitForMore = async () => page.waitForFunction(length => {
    const answer = document.querySelector(".ai-help-answer[aria-busy=true]");
    return answer && answer.textContent.length > length + 28;
  },(await report.textContent()).length);
  await waitForMore();
  await assertScrollOffset(content,initialOffset,"Progressive text leaves the first lines in place");
  const earlier = await scrollPosition(content,0.12);
  await waitForMore();
  await assertScrollOffset(content,earlier,"Manual scrolling stays in control as the reply grows");
  assert.equal(await page.evaluate(() => window.scrollY),pageScrollBefore);

  const manualEnd = await content.evaluate(view => {
    view.scrollTop = view.scrollHeight;
    return view.scrollTop;
  });
  assert.equal(await report.getAttribute("aria-busy"),"true");
  await report.locator("dl").first().waitFor();
  await assertScrollOffset(content,manualEnd,"Reaching the end never resumes following, including when report blocks appear");
  await jump.waitFor();
  await jump.click();
  await jump.waitFor({state:"hidden"});
  assert.ok(await content.evaluate(view => view.scrollHeight - view.clientHeight - view.scrollTop <= 2),
    "The arrow makes one voluntary jump to the end");
  assert.match(await report.textContent(), /Sfârșitul raportului simulat/);
  assert.equal(await report.locator("dd").first().textContent(),"5");
  assert.deepEqual(await report.locator("h4").allTextContents(),["Concluzii","Recomandări","Indicatori","Surse"]);
  assert.match(await report.getByRole("link",{name:"Deschide taskul sintetic"}).getAttribute("href"),/^\/tasks\?taskId=/);
  assert.equal(await report.locator("details:has(table)").evaluate(element => element.open),false);

  if (viewport.width >= 720) await verifyExpanded(page,panel);
  else assert.equal(await panel.locator(".ai-help-expand").isVisible(),false);
  const table = report.getByText("Taskuri pe locații",{exact:true}).first();
  const tableOffset = await table.evaluate(summary => {
    const view = summary.closest(".ai-help-content");
    view.scrollTop += summary.getBoundingClientRect().top - view.getBoundingClientRect().top - 70;
    return view.scrollTop;
  });
  await table.evaluate(summary => summary.click());
  assert.equal(await report.locator("tbody tr").count(),2);
  await assertScrollOffset(content,tableOffset,"Expanding the table preserves the reading offset");
  await table.evaluate(summary => summary.click());
  await assertScrollOffset(content,tableOffset,"Collapsing the table preserves the reading offset");
  await table.evaluate(summary => summary.click());
  await report.getByRole("button",{name:/Arată distribuția completă/}).click();
  assert.equal(await report.locator("tbody tr").count(),3);
  await report.getByRole("button",{name:"Ascunde rândurile cu zero"}).click();
  await report.getByText("Perioadă, definiții și limite",{exact:true}).click();
  assert.ok(await report.getByText(/Cohortele sunt definite/).isVisible());
  await report.getByText("Perioadă, definiții și limite",{exact:true}).click();
  await assertDocked(panel);
  if (viewport.width >= 720) await panel.getByRole("button",{name:"Extinde panoul"}).click();
  await report.evaluate(element => {
    const view = element.closest(".ai-help-content");
    view.scrollTop += element.querySelector(".ai-help-result").getBoundingClientRect().top-view.getBoundingClientRect().top-9;
  });
  await page.screenshot({path:photo});

  const jumpDuringReply = await submit(12);
  assert.equal(await jumpDuringReply.getAttribute("aria-busy"),"true");
  await scrollPosition(content,0.12);
  await jump.click();
  const voluntaryOffset = await scrollOffset(content);
  await jumpDuringReply.locator("dl").first().waitFor();
  await assertScrollOffset(content,voluntaryOffset,"A voluntary jump does not start following a growing reply");

  const interrupted = await submit(13);
  assert.equal(await interrupted.getAttribute("aria-busy"),"true");
  await box.fill("Ciornă păstrată după închidere");
  await panel.getByRole("button",{name:"Închide asistentul"}).click();
  assert.equal(page.url(),route);
  await page.getByRole("button",{name:"Asistent AI",exact:true}).click();
  await box.waitFor();
  assert.equal(await box.inputValue(),"Ciornă păstrată după închidere");
  assert.match(await answers.last().textContent(),/Sfârșitul raportului simulat/);
  assert.equal(await skip.count(),0);
  await page.emulateMedia({reducedMotion:"reduce"});
  const reduced = await submit(14);
  assert.equal(await reduced.getAttribute("aria-busy"),null);
  assert.match(await reduced.textContent(),/Sfârșitul raportului simulat/);
  assert.equal(await skip.count(),0);
  await assertDocked(panel);
}

async function exercise(browser, options, target, label, executive, mode) {
  const progressive = mode === "progressive";
  const findings = mode === "findings" || progressive;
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
      if (progressive && url.origin !== target.origin && url.origin !== "http://127.0.0.1:4188") return route.abort();
      if (progressive && request.method() === "POST" && !["/api/v1/auth/login", "/api/v1/help/questions"].includes(url.pathname)) {
        return route.abort();
      }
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
      if (progressive) {
        assert.equal(question.operational,true);
        if (submissions === 11) await delayedReply;
        if (submissions > 11) {
          assert.deepEqual(question.operationalContext,sampleReport(true).filters);
          assert.equal(question.operationalPeriodAsOf,sampleReport(true).periodAsOf);
        }
        return route.fulfill({headers:{"Access-Control-Allow-Origin":target.origin},json:progressiveReply(question,submissions)});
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
    if (progressive) {
      await exerciseManualScroll(page,panel,options.viewport,path,join(output,target.brand+"-"+label+"-manual-scroll.png"),
        scrollBefore,releaseReply);
      assert.equal(submissions,14);
    } else if (scrollMode) {
      await exerciseScroll(page, panel, options.viewport.width, releaseReply, scrollBefore);

      assert.equal(submissions, 11);
    } else if (mode !== "disabled") {
      await panel.getByRole("button", { name: "Cum raportez o problemă?" }).click();
      await panel.getByRole("button", { name: "Trimite", exact: true }).click();
      const answer = panel.getByRole("log").locator(".ai-help-answer .ai-help-markdown > p");
      await answer.waitFor();
      await panel.locator(".ai-help-answer[aria-busy=true]").waitFor({state:"hidden"});
      assert.match(await answer.textContent(), /Completează formularul/);
      assert.equal(submissions, 1);
    } else {
      assert.equal(await panel.getByRole("textbox").count(), 0);
      assert.equal(submissions, 0);
    }
    if (phaseThree && !progressive) {
      await panel.locator(".ai-help-answer[aria-busy=true]").waitFor({state:"hidden"});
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
    if (mode !== "scroll" && !progressive) await page.screenshot({ path: join(output, `${target.brand}-${label}-${mode}.png`) });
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
  const reading = await scrollPosition(content,0.2);
  await panel.getByRole("button",{name:"Extinde panoul"}).click();
  await assertScrollOffset(content,reading,"Expanding the assistant preserves the reading offset");
  assert.ok((await panel.boundingBox()).width > before.width);
  assert.equal(await panel.locator(".ai-help-expand").getAttribute("aria-pressed"),"true");
  assert.equal(await box.inputValue(),"Ciornă păstrată la redimensionarea asistentului");
  assert.equal(await panel.locator(".ai-help-question").count(),11);
  assert.ok(await content.evaluate(view => view.scrollTop < view.scrollHeight-view.clientHeight-24));
  await assertDocked(panel);
  await panel.getByRole("button",{name:"Restrânge panoul"}).click();
  await assertScrollOffset(content,reading,"Collapsing the assistant preserves the reading offset");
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
  if (!["simulated", "disabled", "scroll", "phase3", "findings", "progressive"].includes(mode) || !/^\d{4}$/.test(process.env.AI_HELP_LAB_PIN ?? "") ||
      (mode !== "scroll" && (!output || !isAbsolute(output) || !relative(join(__dirname, "../.."), output).startsWith("..")))) {
    throw new Error("LOCAL_UX_TARGET");
  }
  const reportTrack = { ...targets[0], origin: process.env.AI_HELP_SCROLL_URL ?? targets[0].origin };
  const progressiveTargets = [reportTrack,targets[1]].filter(target => !process.env.AI_HELP_TEST_BRAND ||
    target.brand === process.env.AI_HELP_TEST_BRAND);
  const testTargets = mode === "progressive" ? progressiveTargets
    : (["scroll","phase3","findings"].includes(mode) ? [reportTrack] : targets);
  if (!testTargets.length || testTargets.some(target => !allowed.has(target.origin) || target.origin === "http://127.0.0.1:4188")) {
    throw new Error("LOCAL_UX_TARGET");
  }
  if (mode !== "scroll") await mkdir(output, { recursive: true });
  if (process.env.AI_HELP_BROWSER_ONLY !== "webkit") {
    const browser = await chromium.launch({ executablePath: process.env.BH_LAB_CHROME || undefined });
    try {
      if (mode === "findings") await verifyFindingsEntry(browser,testTargets[0].origin);
      for (const target of testTargets) {
        for (const width of [320, 390, 1280].filter(size => !process.env.AI_HELP_TEST_WIDTH || size === Number(process.env.AI_HELP_TEST_WIDTH))) {
          const options = { viewport: { width, height: width < 720 ? 844 : 900 }, isMobile: width < 720, hasTouch: width < 720 };
          await exercise(browser, options, target, width < 720 ? `android-${width}` : "desktop-1280", width === 320, mode);
        }
      }
    } finally { await browser.close(); }
  }
  if (process.env.AI_HELP_WEBKIT === "true" && !process.env.AI_HELP_TEST_WIDTH) {
    const iphone = await webkit.launch();
    try {
      for (const target of mode === "progressive" ? testTargets : [testTargets[0]]) {
        await exercise(iphone,devices["iPhone 13"],target,"iphone",false,mode);
      }
    }
    finally { await iphone.close(); }
  }
}
main().catch(error => {
  const detail = error instanceof assert.AssertionError ? error.message :
    error.name === "TimeoutError" ? error.message.split("\n").find(line => line.includes("Timeout")) : error.name;
  const source = String(error.stack).split("\n").filter(line => /tools[/\\]ai-help[/\\]browser\.cjs:\d+/.test(line)).slice(0,3);
  console.error("AI_HELP_BROWSER_CHECK_FAILED", detail, source.map(line => line.trim()).join("\n"));
  process.exitCode = 1;
});

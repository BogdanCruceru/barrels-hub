// Browser-only regression coverage. Fixtures and input values are synthetic.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";

let server: ViteDevServer;
let webkit: any;
let chromium: any;
let playwright: any;
let base: string;

const fixture = [
  "import React, {useState} from 'react';",
  "import {createRoot} from 'react-dom/client';",
  "import {Input, Select} from 'antd';",
  "import {LoginForm} from '/src/LoginPage.tsx';",
  "import {TaskDeadlinePicker} from '/src/TaskDeadlinePicker.tsx';",
  "import '/src/styles.css';",
  "const h=React.createElement;",
  "function Fixture(){",
  " const [username,setUsername]=useState(''); const [pin,setPin]=useState('');",
  " const [deadline,setDeadline]=useState({date:'2035-01-01',hour:'14',minute:'00'});",
  " return h('main',{style:{maxWidth:420,margin:'auto',padding:16}},",
  "  h('section',{className:'login-card'},h('div',{className:'login-content'},h(LoginForm,{username,pin,onUsernameChange:setUsername,onPinChange:setPin,onSubmit:e=>e.preventDefault(),error:'',pending:false}))),",
  "  h('label',null,'Native search',h('input',{id:'native-search',type:'search'})),",
  "  h('label',null,'Native email',h('input',{id:'native-email',type:'email'})),",
  "  h('label',null,'Native date',h('input',{id:'native-date',type:'date'})),",
  "  h('label',null,'Native number',h('input',{id:'native-number',type:'number'})),",
  "  h('label',null,'Native textarea',h('textarea',{id:'native-textarea'})),",
  "  h('label',null,'Native select',h('select',{id:'native-select',defaultValue:'a'},h('option',{value:'a'},'A'),h('option',{value:'b'},'B'))),",
  "  h(Input,{id:'antd-input',placeholder:'Ant input'}),",
  "  h(Input.TextArea,{id:'antd-textarea',placeholder:'Ant textarea'}),",
  "  h(Select,{id:'antd-select',showSearch:true,style:{width:'100%'},options:[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}]}),",
  "  h(TaskDeadlinePicker,{value:deadline,onClear:()=>{},onConfirm:setDeadline}),",
  "  h('label',{style:{fontSize:'24px'}},'Large inherited',h('input',{id:'large-inherited'})),",
  "  h('input',{id:'large-explicit',style:{fontSize:'22px'}})",
  " );",
  "}",
  "createRoot(document.getElementById('root')).render(h(Fixture));",
].join("\n");

beforeAll(async () => {
  const modulePath = process.env.BH_BROWSER_PLAYWRIGHT_MODULE;
  const chromiumPath = process.env.BH_BROWSER_EXECUTABLE;
  if (!modulePath || !chromiumPath) {
    throw new Error("Explicit local Playwright and Chromium paths are required.");
  }
  playwright = createRequire(import.meta.url)(modulePath);
  const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
  const viewport = html.match(/<meta\s+name="viewport"[^>]*>/i)?.[0];
  if (!viewport) throw new Error("The application viewport declaration is missing.");

  server = await createServer({
    configFile: false,
    root: process.cwd(),
    plugins: [
      react(),
      {
        name: "synthetic-ios-input-fixture",
        configureServer(s) {
          s.middlewares.use("/ios-input-fixture", (_request, response) => {
            response.setHeader("Content-Type", "text/html");
            response.end(
              '<!doctype html><html lang="ro"><head>' + viewport +
              '<script type="module">import RefreshRuntime from "/@react-refresh";RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script>' +
              '</head><body><div id="root"></div><script type="module" src="/@id/virtual:ios-input-fixture"></script></body></html>',
            );
          });
        },
        resolveId(id) { if (id === "virtual:ios-input-fixture") return id; },
        load(id) { if (id === "virtual:ios-input-fixture") return fixture; },
      },
    ],
    optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "antd", "dayjs", "zod"] },
    resolve: { alias: { "@barrels/contracts": resolve(process.cwd(), "../../packages/contracts/src/index.ts") } },
    define: { "import.meta.env.VITE_BRAND_PROFILE": JSON.stringify("barrel-hub") },
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  base = "http://127.0.0.1:" + (server.httpServer!.address() as { port: number }).port;
  webkit = await playwright.webkit.launch({ headless: true });
  chromium = await playwright.chromium.launch({ executablePath: chromiumPath, headless: true });
}, 60000);

afterAll(async () => {
  await webkit?.close();
  await chromium?.close();
  await server?.close();
});

async function fixturePage(browser: any, options: any) {
  const context = await browser.newContext(options);
  const external: string[] = [];
  await context.route("**/*", async (route: any) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) {
      external.push(url.origin);
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(base + "/ios-input-fixture");
  await page.locator('[autocomplete="username"]').waitFor();
  await page.locator(".ant-picker-input input").waitFor();
  return { context, page, external };
}

describe("side-by-side deadline popup", () => {
  it.each([[320, 568], [360, 800], [390, 800], [430, 800], [568, 320], [1280, 800]])("keeps all controls reachable at %i × %i", async (width, height) => {
    const f = await fixturePage(webkit, { viewport: { width, height } });
    try {
      const input = f.page.locator(".assignment-deadline-picker input");
      await input.click();
      const popup = f.page.locator(".assignment-deadline-popup:visible");
      // Wait for each header transition before selecting the exact date.
      const january = 'td[title="2035-01-12"].ant-picker-cell-in-view';
      await popup.locator(january).waitFor();
      await popup.locator(".ant-picker-header-next-btn").click();
      await popup.locator('td[title="2035-02-12"].ant-picker-cell-in-view').waitFor();
      await popup.locator(".ant-picker-header-prev-btn").click();
      await popup.locator(january).click();
      const times = popup.locator(".ant-picker-time-panel-column");
      await times.nth(0).getByText("16", { exact: true }).click();
      await times.nth(1).getByText("35", { exact: true }).click();
      const geometry = await popup.evaluate((element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        const date = element.querySelector(".ant-picker-date-panel")!.getBoundingClientRect();
        const time = element.querySelector(".ant-picker-time-panel")!.getBoundingClientRect();
        const days = Array.from(element.querySelectorAll(".ant-picker-date-panel thead th"));
        return {
          bounds: [rect.x, rect.y, rect.width, rect.height, innerWidth, innerHeight],
          visible: rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1,
          beside: date.right <= time.left + 1 && Math.abs(date.top - time.top) < 1,
          days: days.filter(day => day.getBoundingClientRect().width >= 24).length,
          scroll: document.documentElement.scrollWidth > innerWidth,
        };
      });
      expect(geometry, JSON.stringify(geometry.bounds)).toMatchObject({ visible: true, beside: true, days: 7, scroll: false });
      await popup.getByRole("button", { name: "OK" }).click();
      await popup.waitFor({ state: "hidden" });
      expect(await input.inputValue()).toBe("12.01.2035 16:35");
      await input.click();
      await times.nth(1).getByText("45", { exact: true }).click();
      await input.press("Escape");
      await popup.waitFor({ state: "hidden" });
      expect(await input.inputValue()).toBe("12.01.2035 16:35");
      expect(f.external).toEqual([]);
    } finally {
      await f.context.close();
    }
  });
});

// Desktop WebKit lacks this iOS-only feature. Activate the exact contents of
// the application rule when necessary, so the real WebKit cascade is tested.
async function activateIosRuleForWebkit(page: any) {
  return page.evaluate(() => {
    if (CSS.supports("-webkit-touch-callout", "none")) return "native";
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRule[];
      try { rules = Array.from(sheet.cssRules); } catch { continue; }
      for (const rule of rules) {
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes("-webkit-touch-callout")) {
          const style = document.createElement("style");
          style.dataset.testIosSupport = "true";
          style.textContent = Array.from(rule.cssRules).map((inner) => inner.cssText).join("\n");
          document.head.appendChild(style);
          return "simulated";
        }
      }
    }
    throw new Error("The iOS-specific input rule was not found.");
  });
}

describe("input zoom prevention on local browsers", () => {
  it("keeps editable native and Ant Design fields at least 16px in WebKit iPhone emulation", async () => {
    const f = await fixturePage(webkit, playwright.devices["iPhone 13"]);
    try {
      const mode = await activateIosRuleForWebkit(f.page);
      // The simulated iOS rule is inserted after mount, so Ant Design's
      // normal font-size transition must finish before measuring.
      await f.page.waitForFunction(() => [
        "#antd-input",
        "#antd-textarea",
        "#antd-select",
        ".ant-picker-input input",
      ].every((selector) => {
        const node = document.querySelector(selector);
        return node && Number.parseFloat(getComputedStyle(node).fontSize) >= 16;
      }), null, { timeout: 5000 });
      const fields = await f.page.evaluate(() =>
        Array.from(document.querySelectorAll("input, textarea, select"))
          .filter((node) => !(node instanceof HTMLInputElement) ||
            !["checkbox", "radio", "file", "hidden", "button", "submit", "reset", "range", "color", "image"].includes(node.type))
          .map((node) => ({
            name: node.id || node.getAttribute("autocomplete") || node.className || node.tagName,
            size: Number.parseFloat(getComputedStyle(node).fontSize),
          })),
      );
      expect(fields.length).toBeGreaterThanOrEqual(11);
      expect(fields.filter((field: { size: number }) => field.size < 16)).toEqual([]);
      expect(await f.page.locator("#large-inherited").evaluate((e: Element) => getComputedStyle(e).fontSize)).toBe("24px");
      expect(await f.page.locator("#large-explicit").evaluate((e: Element) => getComputedStyle(e).fontSize)).toBe("22px");
      await f.page.locator('[autocomplete="username"]').fill("synthetic-user");
      await f.page.locator('[autocomplete="current-password"]').fill("1234");
      await f.page.locator("#antd-input").fill("synthetic input");
      await f.page.locator("#antd-textarea").fill("synthetic text");
      await f.page.locator("#antd-select").fill("Alpha");
      expect(await f.page.locator("#antd-input").inputValue()).toBe("synthetic input");
      expect(await f.page.locator("#antd-select").inputValue()).toBe("Alpha");
      await f.page.locator("#antd-select").press("Escape");
      expect(await f.page.locator('[autocomplete="username"]').inputValue()).toBe("synthetic-user");
      expect(await f.page.locator('[autocomplete="current-password"]').inputValue()).toBe("1234");
      expect(await f.page.locator("#antd-textarea").inputValue()).toBe("synthetic text");
      await f.page.locator("#native-select").selectOption("b");
      expect(await f.page.locator("#native-select").inputValue()).toBe("b");
      await f.page.locator(".ant-picker-input input").click();
      await f.page.locator(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden)").waitFor({ state: "visible" });
      const viewport = await f.page.locator('meta[name="viewport"]').getAttribute("content");
      expect(viewport).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0+)?(?:\s*,|$)/i);
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(f.external).toEqual([]);
      console.log("IOS_WEBKIT_RULE_MODE", mode, "FIELDS", JSON.stringify(fields));
    } finally { await f.context.close(); }
  }, 15000);

  for (const scenario of [
    { name: "Android emulation", options: () => playwright.devices["Pixel 7"] },
    { name: "desktop", options: () => ({ viewport: { width: 1280, height: 900 } }) },
  ]) {
    it("preserves the existing input presentation on " + scenario.name, async () => {
      const f = await fixturePage(chromium, scenario.options());
      try {
        expect(await f.page.evaluate(() => CSS.supports("-webkit-touch-callout", "none"))).toBe(false);
        const usernameSize = await f.page.locator('[autocomplete="username"]').evaluate(
          (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize),
        );
        expect(usernameSize).toBeCloseTo(13.76, 1);
        await f.page.locator('[autocomplete="username"]').fill("synthetic-user");
        expect(await f.page.locator('[autocomplete="username"]').inputValue()).toBe("synthetic-user");
        expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(f.external).toEqual([]);
      } finally { await f.context.close(); }
    });
  }
});

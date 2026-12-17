// Simulated agenda states and AI availability. Mutations and export use the loopback API.
import {createRequire} from "node:module";
import {demoPin,login,call} from "./cplus-fixtures.mjs";
import {spawnSync} from "node:child_process";
import {writeFileSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
const {chromium}=createRequire(import.meta.url)(process.env.BH_BROWSER_PLAYWRIGHT_MODULE);
const origin="http://127.0.0.1:43172";
const evidence="data/evidence/";
mkdirSync(evidence,{recursive:true});
const results=[];
const pass=text=>{results.push(text);console.log(text)};
const manager=await login("executive.manager");
const browser=await chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,args:["--disable-background-networking"]});
try {
 const page=await browser.newPage({serviceWorkers:"block",locale:"ro-RO",viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
 page.setDefaultTimeout(10500);
 await page.route("**/*",route=>{
   const u=new URL(route.request().url());
   return u.origin===origin&&!u.pathname.endsWith("/help/questions")?route.continue():route.abort();
 });
 const snap=name=>page.screenshot({path:evidence+name+".png",animations:"disabled"});
 let state="loading",unblock;
 const gate=new Promise(r=>unblock=r);
 await page.route("**/api/v1/managerial-workload",async route=>{
  if(state==="loading")await gate;
  if(state==="error")return route.fulfill({status:503,json:{message:"Indisponibil temporar"}});
  if(state==="empty")return route.fulfill({json:[]});
  return route.continue();
 });
 await page.goto(origin+"/login");
 for(const el of await page.locator("form input").all())assert.ok(await el.evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16));
 await page.locator("form input").first().fill("executive.manager");
 await page.locator("input[type=password]").fill(demoPin("executive.manager"));
 await page.locator("form button[type=submit]").click();
 const heading=page.locator(".rt-priority h1");
 await heading.waitFor();
 assert.match(await heading.innerText(),/Se încarcă/);
 await snap("loading");
 state="error";unblock();
 await page.getByText("Încearcă din nou",{exact:true}).first().waitFor();
 await snap("error");
 state="empty";
 await page.locator("button.rt-cta").click();
 await page.getByText("Nicio intervenție în Workload",{exact:true}).waitFor();
 await snap("empty");
 state="real";
 await page.reload();
 await page.locator(".rt-task").first().waitFor();
 pass("Agenda simulated loading, failure, retry, empty and return to real API");
 let sends=0;
 await page.route("**/api/v1/help/questions*",r=>{sends++;return r.abort()});
 await page.route("**/api/v1/help/catalog?*",async r=>{
   const response=await r.fetch();
   await r.fulfill({response,json:{...await response.json(),generationEnabled:true}});
 });
 await page.locator(".rt-suggest").click();
 const draftQuestion=page.locator(".ai-help-compose textarea");
 await draftQuestion.waitFor();
 assert.equal(await draftQuestion.inputValue(),"Ce necesită atenție?");
 await snap("ai-availability-simulated");
 await draftQuestion.fill("Păstrează schița");
 await page.locator(".ai-help-close").click();
 await page.locator(".rt-suggest").click();
 assert.equal(await draftQuestion.inputValue(),"Păstrează schița");
 await draftQuestion.fill("");
 await page.locator(".ai-help-close").click();
 assert.equal(sends,0);
 pass("AI availability simulated, no automatic dispatch, preserved existing draft");
 const cdp=await page.context().newCDPSession(page);
 await cdp.send("Emulation.setSafeAreaInsetsOverride",{insets:{top:24,bottom:34,left:0,right:0}});
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 await page.waitForTimeout(300);
 const bounds=await page.evaluate(()=>{
   const nav=document.querySelector(".rt-nav"),head=document.querySelector(".rt-header");
   const els=Array.from(document.querySelectorAll("main a,main button")).filter(e=>e.getBoundingClientRect().height>0);
   return [parseFloat(getComputedStyle(nav).paddingBottom),parseFloat(getComputedStyle(head).paddingTop),
     Math.round(nav.getBoundingClientRect().top-Math.max(...els.map(e=>e.getBoundingClientRect().bottom)))];
 });
 console.log("Clearance",bounds);
 assert.ok(bounds[0]>=34&&bounds[1]>=24&&bounds[2]>=0);
 pass("Safe-area override 24/34 and final controls above bottom navigation");
 const id=randomUUID().slice(0,7);
 const draft=async()=>{
   await page.goto(origin+"/new?kind=SUGGESTION");
   await page.locator("input[maxlength='160']").waitFor();
   assert.deepEqual(await page.locator("input[maxlength='160'], .form-page form textarea").evaluateAll(es=>es.map(e=>e.value)),["","",""]);
 };
 await draft();
 const title=page.locator("input[maxlength='160']");
 await title.fill("Renunțare");
 await page.locator(".rt-header .rt-switch").click();
 assert.equal(await title.inputValue(),"Renunțare");
 let warned=false;
 page.once("dialog",async d=>{warned=d.type()==="confirm";await d.dismiss()});
 await page.locator(".rt-nav-home").click();
 await page.waitForTimeout(300);
 assert.ok(warned);
 assert.equal(await title.inputValue(),"Renunțare");
 page.once("dialog",async d=>d.accept());
 await page.locator(".rt-nav-home").click();
 await page.locator(".rt-home").waitFor();
 const records=[];
 for(let n=0;n<2;n++){
  await draft();
  const text="Propunere "+id+" "+(n+1);
  await title.fill(text);
  await page.locator(".form-page form textarea").nth(0).fill("Schiță cu diacritice șțăîâ "+n);
  await page.locator(".form-page form textarea").nth(1).fill("Reducerea timpului de căutare "+n);
  await page.locator(".rt-switch").first().click();
  assert.equal(await title.inputValue(),text);
  const post=page.waitForResponse(r=>r.request().method()==="POST"&&r.url()===origin+"/api/v1/requests");
  await page.locator(".form-page button[type=submit]").click();
  const response=await post;
  assert.ok(response.ok(),"Submission "+response.status());
  records.push([text,(await response.json()).id]);
  await page.waitForURL(u=>u.pathname!=="/new");
 }
 assert.notEqual(records[0][1],records[1][1]);
 const next=await login("executive.manager");
 const requests=await call("/requests",next);
 for(const [text,requestId] of records)assert.deepEqual(requests.filter(r=>r.title===text).map(r=>r.id),[requestId]);
 pass("Cancel, theme with draft, two independent submissions, unique IDs and new session readback");
 const query="/admin/reports/tasks/export?statuses=BLOCKED";
 const xlsx=await fetch(origin+"/api/v1"+query,{headers:{Authorization:"Bearer "+manager.accessToken},redirect:"error"});
 assert.equal(xlsx.status,200);
 const file=Buffer.from(await xlsx.arrayBuffer());
 const python=spawnSync(process.env.BH_TEST_PYTHON||"python",["-B","-c",`
import io,sys,zipfile,xml.etree.ElementTree as ET
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
def root(p):return ET.fromstring(z.read("xl/"+p+".xml"))
strings=[''.join(si.itertext()) for si in root("sharedStrings")] if "xl/sharedStrings.xml" in z.namelist() else []
def value(c):
 v=c.findtext("{*}v")
 return strings[int(v)] if c.get("t")=="s" else "".join(c.itertext())
def rows(i):return [[value(c) for c in r] for r in root("worksheets/sheet"+str(i)).findall(".//{*}row")]
table=rows(1)
assert len(table)==2 and len(table[0])==26
assert table[0][:7]==["Cod task","Cerere sursă","Locație","Divizie responsabilă","Titlu","Descriere","Status"]
assert "Înlocuiește senzorul de acces" in table[1] and "BLOCKED" in table[1]
assert "BLOCKED" in str(rows(2))
`],{input:file,windowsHide:true});
 if(python.status!==0)throw Error("Excel validation "+python.stderr?.toString().slice(-270));
 await call(query,await login("staff.pub"),undefined,{},[403]);
 pass("Real filtered XLSX, 26 headers, one blocked record, filter sheet and staff refusal");
}finally{
 writeFileSync(evidence+"integration.json",JSON.stringify(results,null,2));
 await browser.close();
}

import {createRequire} from "node:module";
import {demoPin} from "./cplus-fixtures.mjs";
import {mkdirSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const url="http://127.0.0.1:43172";
const marker=await fetch(url+"/__cplus-review",{redirect:"error"});
assert.equal(await marker.text(),"commercial-cplus-isolated-test");
const {chromium}=createRequire(import.meta.url)(process.env.BH_BROWSER_PLAYWRIGHT_MODULE);
const browser=await chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,args:["--disable-background-networking"]});
const folder="data/evidence/commercial";
mkdirSync(folder,{recursive:true});
const errors=[],checks=[];
const sizes=[[320,640],[390,844],[768,1024],[1440,900]];
async function view(page,name){
 await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});
 await page.waitForTimeout(180);
 const result=await page.evaluate(()=>{
  const rect=e=>e.getBoundingClientRect();
  const shown=e=>e.getClientRects().length&&rect(e).width&&rect(e).height&&getComputedStyle(e).visibility!=='hidden';
  const actions=[...document.querySelectorAll('.home-quick-actions .action-card')];
  const cutoff=innerWidth<=1000?(document.querySelector('.rt-nav')?.getBoundingClientRect().top??innerHeight):innerHeight;
  const targets=[...document.querySelectorAll('button:enabled,input:not([type=hidden]),a,select,textarea,summary')].filter(shown);
  const small=targets.map(e=>e.closest('.ant-select,.ant-picker') || (e.matches('input[type=checkbox],input[type=radio],input[type=file]') ? e.closest('label'):null) || e)
    .filter(e=>rect(e).width<43.9||rect(e).height<43.9).map(e=>[e.className||e.tagName,Math.round(rect(e).width),Math.round(rect(e).height)]);
  const lum=color=>{
    const values=color.match(/[.\d]+/g).slice(0,3).map(x=>+x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return values[0]*.2126+values[1]*.7152+values[2]*.0722;
  };
  let tested=0;
  const low=[];
  for(const el of document.querySelectorAll('body *')){
    if(!(el instanceof HTMLElement)||!shown(el)||el.closest('.sr-only,[disabled],[aria-hidden=true]')||!Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim()))continue;
    const cs=getComputedStyle(el);
    let bg=el;
    while(bg&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(bg).backgroundImage==='none')bg=bg.parentElement;
    if(!bg||getComputedStyle(bg).backgroundImage!=='none'||cs.opacity==='0')continue;
    const fill=getComputedStyle(bg).backgroundColor;
    if(!fill.startsWith("rgb(")||!cs.color.startsWith("rgb("))continue;
    const a=lum(fill),b=lum(cs.color),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    tested++;
    if(ratio < (parseFloat(cs.fontSize)>=24 || (parseFloat(cs.fontSize)>=18.66&&+cs.fontWeight>=700)?3:4.5))low.push([el.className || el.tagName,el.parentElement.className,cs.color,fill,ratio.toFixed(2)]);
  }  return {theme:document.documentElement.dataset.rtTheme,width:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
    actions:actions.filter(a=>rect(a).bottom<=cutoff).length,small,low,tested,heading:document.querySelector("h1")?.textContent};
 });
 checks.push({name,...result});
 await page.screenshot({path:folder+"/"+result.theme+"-"+name+"-"+result.width+".png",animations:"disabled"});
 console.log(result.theme,name,result.width,result.overflow,result.actions,JSON.stringify(result.small.slice(0,3)));
}
const change=async(page,mode)=>{
 if(await page.locator("html").getAttribute("data-rt-theme")!==mode)await page.locator('.rt-header .rt-switch').click();
 assert.equal(await page.locator("html").getAttribute("data-rt-theme"),mode);
};
async function capture(page,name){
 for(const mode of ["dark","light"]){
  await change(page,mode);
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>scrollTo(0,0));
    await view(page,name);
  }
 }
 await change(page,"dark");
}
try{
for(const username of ["executive.manager","staff.pub"]){
 const staff=username==="staff.pub";
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce",serviceWorkers:"block",locale:"ro-RO",timezoneId:"Europe/Bucharest"});
 page.on("pageerror",e=>errors.push(e.name));
 page.setDefaultTimeout(10500);
 let paid=0;
 await page.route("**/*",route=>{
   const request=route.request(),u=new URL(request.url());
   if(u.pathname.endsWith("/help/questions")&&request.method()==="POST"){paid++;return route.abort();}
   return u.origin===url?route.continue():route.abort();
 });
 await page.goto(url+"/login");
 await page.locator("input[type=password]").waitFor();
 if(!staff)await capture(page,"login");
 await page.locator('form input:not([type=password])').first().fill(username);
 await page.locator('input[type=password]').fill(demoPin(username));
 await page.locator('form button[type=submit]').click();
 await page.locator('.rt-home').waitFor();
 await page.locator('.rt-metrics button:enabled').first().waitFor();
 await capture(page,staff?'staff':'home');
 assert.equal(await page.locator('.action-card').count(),4);
 assert.equal(await page.locator('.rt-nav-work').count(),staff?0:1);
 assert.equal(await page.locator('.rt-nav-admin').count(),staff?0:1);
 await page.locator('.rt-metrics button').nth(1).click();
 assert.equal(await page.locator('.rt-metrics button').nth(1).getAttribute('aria-pressed'),'true');
 await page.locator('.rt-clear').click();
 await change(page,'light');
 await page.reload();
 await page.locator('.rt-home').waitFor();
 assert.equal(await page.locator('html').getAttribute('data-rt-theme'),'light');
 await change(page,'dark');
 await page.setViewportSize({width:320,height:640});
 await page.locator('.rt-menu').click();
 await page.locator('.rt-popup').waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.rt-popup').count(),0);
 assert.ok(await page.locator('.rt-menu').evaluate(e=>e===document.activeElement));
 await page.keyboard.press('Tab');
 assert.ok(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle!=='none'));
 await page.locator('.rt-suggest').click();
 await page.locator('dialog.ai-help-panel[open]').waitFor();
 await page.waitForTimeout(340);
 for(const mode of ["dark","light"]){
   if(mode==='light'){
     await page.locator('.ai-help-close').click();
     await change(page,mode);
     await page.locator('.rt-suggest').click();
   }
   for(const [width,height] of sizes){
     await page.setViewportSize({width,height});
     await view(page,staff?'ai-staff':'ai');
   }
 }
 await page.locator('.ai-help-close').click();
 await change(page,'dark');
 await page.locator('.rt-task').first().click();
 await page.locator('.task-detail-page .task-card').first().waitFor();
 await capture(page,staff?'assigned':'detail');
 if(!staff){
  for(const [name,path] of Object.entries({tasks:'tasks',requests:'requests',inbox:'inbox',work:'workload',info:'communications',problem:'new?kind=PROBLEM_REPORT',approval:'new?kind=APPROVAL_REQUEST',idea:'new?kind=SUGGESTION',admin:'admin/users',reports:'admin/reports'})){
    await page.goto(url+"/"+path);
    await page.locator(".rt-header").waitFor();
    await page.waitForTimeout(250);
    await capture(page,name);
    if(name==="info"&&await page.locator('.communication-row').count()){
      await page.locator('.communication-row').first().click();
      await page.locator('.communication-thread').waitFor();
      await capture(page,"thread");
    }
  }
 }else{
   await page.goto(url+'/admin/users');
   await page.locator('.rt-header').waitFor();
   assert.equal(await page.locator('.admin-ux-page').count(),0);
 }
 assert.equal(paid,0);
 await page.close();
}
assert.deepEqual(errors,[]);
}finally{
writeFileSync(folder+"/checks.json",JSON.stringify({checks,errors},null,2));
await browser.close();
}
assert.equal(checks.length,144);
assert.ok(checks.every(c=>!c.overflow && !c.small.length && !c.low.length));
assert.ok(checks.filter(c=>['home','staff'].includes(c.name)).every(c=>c.actions===4));

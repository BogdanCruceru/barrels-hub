import { createRequire } from "node:module";
import { request } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { expect, it } from "vitest";
import { createLocalStatusServer } from "./local-status-server";

const requireLocal = createRequire(resolve(process.cwd(), "package.json"));
const { runGraphical } = requireLocal(resolve(process.cwd(), "../../tools/update-manager-browser/launcher-graphical.cjs"));

it("opens the real dashboard with a one-use local credential in isolated Chrome",async()=>{
  const html=readFileSync(resolve(process.cwd(),'../../tools/update-manager-browser/index.html'),'utf8');let credential='',origin='',reviewed=false,revoked=false;
  const oauth={begin:async()=>'',close:()=>{},state:()=> 'DISCONNECTED' as const,read:async()=>({})};
  const startDashboard=async(value:string,document:string,pin:{expiresAt:number;strong:true})=>{
    credential=value;const server=createLocalStatusServer(value,document,undefined,oauth,pin,undefined,()=>({status:'NO_JOURNAL',operations:[],authorizedToDeploy:false}),undefined,{enabled:false,revokeAppSession:async()=>{revoked=true;return 'REVOKED'}});
    await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw Error('ADDRESS_INVALID');origin=`http://127.0.0.1:${address.port}`;return server;
  };
  const isolated={launch:async(options:any)=>{
    const browser=await chromium.launch({...options,headless:true,args:['--disable-background-networking']});
    return {once:(...args:any[])=>(browser.once as any)(...args),close:()=>browser.close(),newContext:async(options:any)=>{
      const context=await browser.newContext(options);await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      return {route:(...args:any[])=>(context.route as any)(...args),newPage:async()=>{const page=await context.newPage(),goto=page.goto.bind(page);page.goto=async(...args:Parameters<typeof page.goto>)=>{
        const response=await goto(...args);expect(response?.status()).toBe(200);await expect.poll(async()=>page.locator('#primary-dashboard').count()).toBe(1);expect(await page.locator('body').innerText()).not.toContain(credential);
        await page.locator('#advanced > summary').click();await expect.poll(async()=>page.locator('#devtest-session-revoke').isVisible()).toBe(true);await page.locator('#devtest-session-revoke').click();await expect.poll(async()=>page.locator('#devtest-session-status').innerText()).toContain('revocată');expect(revoked).toBe(true);
        const status=await new Promise<number>((done,fail)=>{const url=new URL(origin);const req=request({hostname:'127.0.0.1',port:Number(url.port),path:'/',headers:{host:url.host,'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+credential).toString('base64')}},res=>{res.resume();res.on('end',()=>done(res.statusCode??0))});req.on('error',fail);req.end()});
        expect(status).toBe(403);reviewed=true;setImmediate(()=>void page.close());return response;
      };return page}};
    }};
  }};
  await runGraphical({acquireLock:async()=>({close:(done:()=>void)=>done()}),checkChrome:()=>{},html,startDashboard,chromium:isolated,headless:true});expect(reviewed).toBe(true);
},30000);

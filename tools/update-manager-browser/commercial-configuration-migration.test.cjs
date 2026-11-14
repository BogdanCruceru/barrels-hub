'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createServer}=require('node:http');
const {chromium}=require('../../apps/api/node_modules/playwright-core');

test('Commercial technical UI never writes automatically, cancels safely and saves once with no deployment',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8'),calls=[];
 const settings={projectId:'e46cb947-e96d-4fbe-8812-cefb98b64425',environmentId:'05f0f479-ad4a-4594-a747-465f008784bb',serviceId:'a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1',baseline:'e24a1e8c81245eeaf079917c59baa5cb4422b29b',candidate:'1b91a58c6ec763222b8a13518cacca103efb5445',rootDirectory:'/',startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',healthcheckPath:'/',healthcheckTimeout:60,restartPolicyMaxRetries:3};
 let reject=false;
 const server=createServer((req,res)=>{
  res.setHeader('content-type',req.url==='/'?'text/html':'application/json');if(req.url==='/')return res.end(html);
  if(req.url.startsWith('/oauth/commercial-config/migration/')){
   calls.push(req.url);assert.equal(req.method,'POST');assert.equal(req.headers['x-update-manager-request'],'1');
   if(reject){res.statusCode=409;return res.end(JSON.stringify({reason:'CHANGESET_CHANGED',raw:'SYNTHETIC_PRIVATE_PROVIDER_DATA'}));}
   if(req.url.includes('/save?'))return res.end(JSON.stringify({state:'SAVED_WITHOUT_DEPLOYMENT',webDeploymentId:'05f2bac2-e1fc-4941-86e8-41f5719069dd',webSha:settings.baseline,api:'UNCHANGED',newDeployments:0,staged:'EMPTY',authorizedToDeploy:false}));
   return res.end(JSON.stringify({state:'REVIEWED',action:req.url.endsWith('/review')?'STAGE':'SAVE',reviewId:req.url.endsWith('/review')?'1'.repeat(64):'2'.repeat(64),expiresAt:Date.now()+60000,settings,authorizedToDeploy:false}));
  }
  if(req.url==='/oauth/status')return res.end(JSON.stringify({state:'CONNECTED',authorizedToDeploy:false}));res.end('{}');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:path.join(process.env.ProgramFiles||'C:\\Program Files','Google/Chrome/Application/chrome.exe'),headless:true,chromiumSandbox:true});const context=await browser.newContext();await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const page=await context.newPage();await page.goto(origin);
  assert.equal(calls.length,0);const menu=page.getByText('Configurare Web Commercial fără deployment',{exact:true});assert.equal(await menu.evaluate(e=>e.parentElement.open),false);await page.locator('#advanced > summary').click();await menu.click();
  const review=page.locator('#commercial-config-review'),stage=page.locator('#commercial-config-stage'),save=page.locator('#commercial-config-save');assert.equal(await save.isDisabled(),true);await review.click();await page.waitForFunction(()=>!document.getElementById('commercial-config-stage').disabled);assert.match(await page.locator('#commercial-config-settings').textContent(),/1b91a58/);
  await stage.click();await page.waitForFunction(()=>!document.getElementById('commercial-config-save').disabled);
  page.once('dialog',d=>d.dismiss());await save.click();assert.equal(calls.filter(x=>x.includes('/save?')).length,0);assert.equal(await save.isDisabled(),false);
  page.once('dialog',d=>d.accept());await save.dblclick();await page.waitForFunction(()=>document.getElementById('commercial-config-message').textContent.includes('salvată fără deployment'));assert.equal(calls.filter(x=>x.includes('/save?')).length,1);assert.equal(await save.isDisabled(),true);
  reject=true;await review.click();await page.waitForFunction(()=>document.getElementById('commercial-config-message').textContent.includes('s-a schimbat'));assert.doesNotMatch(await page.locator('#commercial-config-message').textContent(),/SYNTHETIC_PRIVATE/);assert.ok(calls.every(x=>x.startsWith('/oauth/commercial-config/migration/')));
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});

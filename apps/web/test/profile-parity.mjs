// Browser replay across separately archived, built Web references. No network backend.
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.BH_BROWSER_PLAYWRIGHT_MODULE)
const b=await chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,args:["--disable-gpu","--disable-partial-raster","--num-raster-threads=1","--run-all-compositor-stages-before-draw","--disable-background-networking"]})
const id='11111111-1111-4111-8111-111111111111',loc='22222222-2222-4222-8222-222222222222'
const stamp='2026-12-17T12:40:00Z', task={id:'33333333-3333-4333-8333-333333333333',code:'BT-1042',title:'Verifică vitrina frigorifică',assigneeId:id,assigneeName:'Radu Marin',description:'Verifică temperatura.',sourceRequestCode:'BH-128',sourceRequestId:'44444444-4444-4444-8444-444444444444',status:'ASSIGNED',locationId:loc,locationName:'Piața Unirii',createdAt:stamp,updatedAt:stamp,dueAt:'2026-12-17T12:30:00Z'}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const [,,label,compare]=process.argv
assert.match(label,/^[a-z0-9-]+$/)
if(compare)assert.match(compare,/^[a-z0-9-]+$/)
const folder=resolve('data/evidence/controlled',label)
mkdirSync(folder,{recursive:true})
const dist=resolve('data',label,'apps/web/dist')
const out={}
try{
for(const width of [320,390,768,1440]){
 for(const role of ['EXECUTIVE_MANAGER','STAFF']){
 const principal={userId:id,displayName:role==='STAFF'?'Radu Marin':'Ana Matei',roles:[role],locationIds:[loc]}
 const page=await b.newPage({viewport:{width,height:width===320?640:width===390?844:width===768?1024:900},serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Bucharest',locale:'ro-RO'})
 const errors=[],calls=[]
 page.setDefaultTimeout(5000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.clock.setFixedTime(new Date(stamp))
 await page.addInitScript(p=>{
   localStorage.setItem('report-track.theme.v1','light')
   if(location.pathname!='/login'){
    localStorage.setItem('barrels.accessToken','synthetic-local-only')
    localStorage.setItem('barrels.principal',JSON.stringify(p))
   }
 },principal)
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname
  if(u.origin!=='http://127.0.0.1:49149')return r.abort()
  if(!path.startsWith('/api/v1/')){
   const file=join(dist,r.request().resourceType()==='document'?'index.html':path)
   if(!file.startsWith(dist)||!existsSync(file))return r.fulfill({status:404})
   return r.fulfill({path:file})
  }
  const route=path.slice(7)
  calls.push([r.request().method(),route+u.search])
  let json=[]
  if(route==='/me')json=principal
  if(route==='/health/ready')json={status:'ready',protocols:{communications:'communications-v23',communicationWrites:true,reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1',problemAssignment:'scoped-report-assignment-v1',problemTriage:'routed-problems-v1',problemTriageWrites:true,taskTimeline:'timeline-correction-v1',conversationPhotos:'photos-v22'}}
  if(route==='/requests/tasks')json=[task]
  if(route==='/requests/task-summary')json={active:1,assigned:1,inProgress:0,blocked:0,overdue:1,unread:0,blockedActive:0,blockedNeedsDecision:0}
  if(route==='/requests/notification-summary')json={unread:0,adminClosed:0,blocked:0,resumed:0,resolved:0}
  if(route==='/requests/task-filter-options')json={locations:[{id:loc,name:'Piața Unirii'}],divisions:[]}
  if(route==='/attention-overview')json={tasks:[],entries:[],taskActions:[],actionCount:0,unreadInformationCount:0,communicationUnread:2}
  if(route==='/managerial-workload')json=[{task,reasons:['overdue']}]
  if(route.endsWith('/resume-plan'))json={state:'NONE',canDecide:false}
  if(route.endsWith('/unacknowledged-justifications'))json={assignmentCycleId:task.id,canCreate:false,requests:[]}
  await r.fulfill({json})
 })
 const paths=['/login','/','/requests','/inbox','/tasks','/new?kind=PROBLEM_REPORT','/communications',...(role==='STAFF'?[]:['/workload','/admin/reports','/admin/users'])]
 for(const path of paths){
  calls.length=0
  await page.goto('http://127.0.0.1:49149'+path,{waitUntil:'domcontentloaded'})
  await page.waitForSelector(path==='/login'?'input[type=password]':'.app-shell')
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(img=>img.decode().catch(()=>{})))})
  await page.waitForTimeout(240)
  const key=role+'-'+width+'-'+(path.split('?')[0].slice(1).replace('/','-')||'home')
  const state=await page.evaluate(()=>({
    brand:document.documentElement.dataset.brand,theme:document.documentElement.dataset.rtTheme??null,
    links:[...document.querySelectorAll('a,button,input,select,textarea')].map(e=>[e.tagName,e.getAttribute('href'),e.getAttribute('aria-label'),e.disabled,e.textContent]),
    title:document.title,logo:document.querySelector('.login-logo,.topbar-logo')?.getAttribute('src')
  }))
  assert.equal(state.brand,'barrel-hub');assert.equal(state.theme,null)
  assert.ok(state.links.length && state.title==='Barrels Hub')
  if(path==='/'){await page.locator('.action-card').first().focus();assert.equal(await page.locator('.action-card').count(),4)}
  // Chromium may first draw a large source image with a transient low quality downsample.
  let png=await page.screenshot({animations:'disabled'})
  let stable=false
  for(let i=0;i<5;i++){
    await page.waitForTimeout(140)
    const next=await page.screenshot({animations:'disabled'})
    if(next.equals(png)){stable=true;break}
    png=next
  }
  assert.ok(stable,'Unstable capture '+key)
  writeFileSync(join(folder,key+'.png'),png)
  out[key]={pixels:hash(png),state:hash(JSON.stringify(state)),calls:[...calls].sort()}
 }
 assert.deepEqual(errors,[])
 await page.close()
 }}
out.logo=hash(readFileSync(join(dist,'barrels-logo-white.png')))
out.manifest=hash(readFileSync(join(dist,'manifest.webmanifest')))
assert.ok(!readFileSync(join(dist,'sw.js'),'utf8').includes('"url":"branding/report-track/'))
writeFileSync(join(folder,'results.json'),JSON.stringify(out,null,2))
console.log(label,Object.keys(out).length-2,'views')
if(compare){
 const before=JSON.parse(readFileSync(resolve('data/evidence/controlled',compare,'results.json')))
 const delta=Object.keys(before).filter(k=>JSON.stringify(before[k])!==JSON.stringify(out[k]))
 console.log('differences',delta.length,delta.slice(0,8))
 assert.equal(delta.length,0)
}
}finally{await b.close()}

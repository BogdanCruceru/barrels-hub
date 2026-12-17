import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
const api="http://127.0.0.1:43172/api/v1";
const fixtures=readFileSync(new URL("../../api/src/auth/identity.service.ts",import.meta.url),"utf8").split("private seedUsers()")[1];
export function demoPin(username){
  const entry=fixtures.split('employeeCode: "'+username+'"')[1];
  return entry?.match(/secretHash: hashSecret\("(\d+)"\)/)?.[1];
}
export async function call(path,session,payload,headers={},accepted=[],method){
  const response=await fetch(api+path,{method:method??(payload?"POST":"GET"),redirect:"error",headers:{
    ...(session?{Authorization:"Bearer "+session.accessToken}:{}),...(payload?{"Content-Type":"application/json"}:{}),...headers},
    body:payload?JSON.stringify(payload):undefined});
  const body=await response.json().catch(()=>({}));
  if(!response.ok && !accepted.includes(response.status)){
    console.log("Rejected",path,response.status,typeof body.error==="string" && /^[a-z_]+$/.test(body.error) ? body.error : Object.keys(body).join(","));
    throw Error("Unexpected API response");
  }
  if(accepted.length)assert.ok(accepted.includes(response.status));
  return body;
}
export async function login(username){
  const marker=await fetch("http://127.0.0.1:43172/__cplus-review",{redirect:"error"});
  assert.equal(await marker.text(),"commercial-cplus-isolated-test");
  const pin=demoPin(username);
  if(!pin)throw Error("Demo fixture unavailable");
  return call("/auth/login",null,{username,pin});
}
export async function qualify(){
  const manager=await login("executive.manager"),staff=await login("staff.pub");
  const locationId=staff.principal.locationIds[0],assigneeId=staff.principal.userId;
  assert.ok(manager.principal.roles.includes("EXECUTIVE_MANAGER"));
  assert.ok(staff.principal.roles.includes("STAFF"));
  await call("/admin/users",staff,undefined,{},[403]);
  console.log("Staff administration denied");
  // Rename only built-in synthetic fixtures in the isolated review instance.
  const users=await call("/admin/users",manager);
  for(const [id,displayName] of [[assigneeId,"Radu Marin"],[manager.principal.userId,"Ana Matei"]]){
    const p=users.find(u=>u.id===id);
    if(p.displayName!==displayName){
      const {active,locationIds,roles,email,employeeCode}=p;
      await call("/admin/users/"+id,manager,{active,locationIds,roles,email,employeeCode,displayName},{},[],"PATCH");
    }
  }
  if((await call("/admin/locations",manager)).find(l=>l.id===locationId).name!=="Piața Unirii"){
    await call("/admin/locations/"+locationId,manager,{name:"Piața Unirii"},{},[],"PATCH");
  }
  const division=(await call("/admin/divisions",manager)).find(d=>d.code==="LAB") ??
    await call("/admin/divisions",manager,{name:"Tehnic",code:"LAB"});
  const divisionId=division.id;
  const mapped=i=>i.locationId===locationId && i.divisionId===divisionId;
  for(const path of ["/admin/location-divisions","/admin/users/"+assigneeId+"/memberships"]){
    if(!(await call(path,manager)).some(mapped))await call(path,manager,{locationId,divisionId});
    assert.equal((await call(path,manager)).filter(mapped).length,1);
  }
  const tasks=await call("/requests/tasks",manager);
  console.log("Authenticated both roles, initial tasks",tasks.length);
  const created=[];
  for(const [index,title] of ["Verifică vitrina frigorifică","Înlocuiește senzorul de acces","Pregătește recepția de marfă","Verifică iluminatul exterior"].entries()){
    const existing=tasks.find(t=>t.title===title);
    const key=randomUUID();
    const payload={kind:"PROBLEM_REPORT",title,description:"Verifică echipamentul și confirmă rezultatul în conversație.",
      assigneeId,locationId,responsibleDivisionId:divisionId,submissionMode:"ASSIGN_DIRECTLY",dueAt:new Date(Date.now()+(index+1)*3600000).toISOString()};
    if(!existing){
      const response=await call("/requests",manager,payload,{"Idempotency-Key":key});
      await call("/requests",manager,payload,{"Idempotency-Key":key});
      assert.ok(response);
    }
    const rows=(await call("/requests/tasks",staff)).filter(t=>t.title===title);
    assert.equal(rows.length,1);
    const task=rows[0];
    created.push(task.id);
    console.log("Task",index+1,task.status);
    if(!existing && index>0){
      const transition=async(action,note)=>call("/requests/tasks/"+task.id+"/transition",staff,{action,note});
      await transition("ACKNOWLEDGE");
      assert.equal((await call("/requests/tasks",staff)).find(t=>t.id===task.id).status,"ACKNOWLEDGED");
      await transition("START");
      if(index===1)await transition("BLOCK","Lipsește senzorul de schimb.");
      if(index===3)await transition("RESOLVE","Am verificat corpurile de iluminat.");
    }
  }
  assert.equal(new Set(created).size,4);
  const second=await login("staff.pub");
  const result=await call("/requests/tasks",second);
  assert.deepEqual(created.map(id=>result.find(t=>t.id===id)?.status),["ASSIGNED","BLOCKED","IN_PROGRESS","RESOLVED"]);
  console.log("Persistent states and idempotent creates verified");
  const threads=[];
  for(const [subject,body] of [["Tura de seară","Recepția se mută la intrarea din curte."],["Documentele pentru recepție","Verificați documentele înainte de descărcare."]]){
    const id=randomUUID(),criteria={all:false,people:[assigneeId],roles:[],locations:[],divisions:[]};
    const preview=await call("/communications/preview",manager,{criteria});
    await call("/communications/"+id+"/draft",manager,{});
    const message={kind:"FIRST",subject,body,media:[],operationId:randomUUID(),
      recipients:{criteria,confirmedAll:false,fingerprint:preview.fingerprint}};
    await call("/communications/"+id+"/messages",manager,message);
    await call("/communications/"+id+"/messages",manager,message);
    threads.push({id,subject,body});
  }
  assert.notEqual(threads[0].id,threads[1].id);
  const next=await login("staff.pub");
  for(const {id,body} of threads){
    const messages=await call("/communications/"+id+"/messages",next);
    assert.equal(JSON.stringify(messages).split(body).length-1,1);
  }
  const thread="/communications/"+threads[0].id+"/messages";
  for(const body of ["Am preluat informarea.","Pregătesc intrarea din curte."]){
    const reply={kind:"REPLY",operationId:randomUUID(),media:[],body};
    await call(thread,next,reply);
    await call(thread,next,reply);
    const messages=await call(thread,manager);
    assert.equal(JSON.stringify(messages).split(body).length-1,1);
  }
  console.log("Two consecutive replies verified after retry");
  console.log("Two separate drafts and recipient readbacks verified, no duplicate message");
}
if(process.argv.includes("--copy-pin")){
  const username=process.argv.at(-1);
  assert.ok(["executive.manager","staff.pub"].includes(username));
  const pin=demoPin(username);
  if(!pin||spawnSync("clip.exe",[],{input:pin,windowsHide:true}).status!==0)throw Error("Clipboard unavailable");
  console.log("Synthetic PIN copied locally.");
}

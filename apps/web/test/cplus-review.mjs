// Test-only, outside src and public. Serves the production build on loopback with an isolated Nest app.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { resolve, join, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, readFileSync, existsSync, statSync, mkdtempSync, mkdirSync } from "node:fs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const dist = resolve(root,"apps/web/dist");
const port = Number(process.argv[2] || 43172);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid preview port");
const origin = "http://127.0.0.1:" + port;
const data = join(root, "data");
mkdirSync(data, {recursive:true});
if(port!==43172 && process.argv.includes("--seed"))throw Error("Fixture requires the designated isolated port");
const control=join(data,"review-"+port+".pid");
if(process.argv.includes("--stop")){
  const pid=readFileSync(control,"utf8");
  if(!/^\d+$/.test(pid))throw Error("Invalid preview instance");
  writeFileSync(control+".stop",pid);
  process.exit(0);
}
if(!readFileSync(join(dist,"index.html"),"utf8").includes('data-brand="report-track"'))throw Error("Commercial build required");
const run = mkdtempSync(join(data, "review-"));
process.chdir(run);
for (const name of Object.keys(process.env)) {
  if (!/^(PATH|SystemRoot|ComSpec|WINDIR|USERPROFILE|TEMP|TMP|LOCALAPPDATA|APPDATA|PATHEXT)$/i.test(name)) delete process.env[name];
}
Object.assign(process.env, {
  NODE_ENV:"test", DATA_STORE:"pglite", API_SCHEMA_POLICY:"apply", PGLITE_DATA_DIR:join(run,"pg"),
  DEMO_USERS_ENABLED:"true", JWT_SECRET:randomBytes(48).toString("base64url"),
  WEB_ORIGIN:origin, BRAND_PROFILE:"report-track", AI_HELP_V3_ENABLED:"false", TZ:"Europe/Bucharest",
});
const req=createRequire(join(root,"apps/api/package.json"));
req("reflect-metadata");
const { NestFactory }=req("@nestjs/core");
const { ValidationPipe }=req("@nestjs/common");
const { AppModule }=req("./dist/app.module.js");
const { ReleaseState }=req("./dist/release/release-state.js");
const release=new ReleaseState();
const app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});
for(const [path,name] of [["database/database.service","DatabaseService"],["push/push-delivery.service","PushDeliveryService"],
  ["attachments/attachment-processing.worker","AttachmentProcessingWorker"],["attachments/attachment-staging-cleanup.worker","AttachmentStagingCleanupWorker"]]){
  app.get(req("./dist/"+path+".js")[name]).attachRelease(release);
}
app.use((request,response,next)=>{
  if(request.headers.host!==new URL(origin).host || (request.headers.origin && request.headers.origin!==origin) ||
    request.headers["sec-fetch-site"]==="cross-site")return response.sendStatus(403);
  if(request.path==="/__cplus-review")return response.type("text").send("commercial-cplus-isolated-test");
  if(request.path.startsWith("/api/v1/"))return next();
  if(request.method!=="GET" && request.method!=="HEAD")return response.sendStatus(405);
  const target=resolve(dist,"."+request.path);
  const file=extname(target) && target.startsWith(dist+sep) ? target : join(dist,"index.html");
  if(!file.startsWith(dist+sep)||!existsSync(file)||!statSync(file).isFile())return response.sendStatus(404);
  response.set("Cache-Control","no-store");
  response.sendFile(file.slice(dist.length+1),{root:dist});
});
app.use(release.admission.bind(release));
app.useGlobalInterceptors(release);
app.setGlobalPrefix("api/v1");
app.useGlobalPipes(new ValidationPipe({forbidNonWhitelisted:true,transform:true,whitelist:true}));
await release.work(()=>app.listen(port,"127.0.0.1"));
release.serve();
writeFileSync(control,String(process.pid));
const watch=setInterval(()=>{
  if(existsSync(control+".stop") && readFileSync(control+".stop","utf8")===String(process.pid))void shutdown();
},500);
let closing=false;
async function shutdown(){
  if(closing)return;
  closing=true;
  clearInterval(watch);
  await release.drain();
  await app.close();
}
process.once("SIGINT",shutdown);
process.once("SIGTERM",shutdown);
if(process.argv.includes("--seed")){
  const {qualify}=await import("./cplus-fixtures.mjs");
  try {await qualify()} catch(error){await shutdown();throw error}
}
console.log("Synthetic local preview",origin);

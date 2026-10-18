import { createServer, type Server } from "node:http";
import { releaseMode } from "./release-state";

/** AppModule is loaded only by the normal callback, never by maintenance boot. */
export async function bootSelected<T>(mode: unknown, port: number, normal: () => Promise<T>, host="0.0.0.0"): Promise<T | Server> {
  if (releaseMode(mode) === "normal") return normal();
  const server=createServer((req,res)=>{
    const live=req.method==="GET" && ["/api/v1/health", "/api/v1/health/live"].includes((req.url??"").split("?")[0]!);
    res.writeHead(live?200:503,{"Content-Type":"application/json","Cache-Control":"no-store","Retry-After":"60"});
    res.end(JSON.stringify(live?{status:"maintenance",ready:false}:{error:"release_maintenance",ready:false,
      message:"Mentenanță în curs. Păstrează identitatea operațiunilor neconfirmate; nu trimite o reatribuire nouă."}));
  });
  await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(port,host,resolve);});
  return server;
}

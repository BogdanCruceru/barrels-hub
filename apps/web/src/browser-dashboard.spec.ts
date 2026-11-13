// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
const html=readFileSync(resolve("../../tools/update-manager-browser/index.html"),"utf8");
function mount() { const doc=new DOMParser().parseFromString(html,"text/html"); document.body.innerHTML=doc.body.innerHTML; const script=doc.querySelector("script")?.textContent; if(!script)throw new Error("missing script"); new Function("document","fetch",script)(document,globalThis.fetch); }
const fixture=(id:string,time:string) => ({instanceId:id,source:"SIMULATED_UNVERIFIED",status:"UNKNOWN",authorizedToDeploy:false,observedAt:time,services:{api:{active:null,latest:{sha:"a".repeat(40)}},web:{active:null,latest:{sha:"b".repeat(40)}}}});
afterEach(()=>{document.body.innerHTML="";vi.restoreAllMocks();});
describe("browser dashboard UI",()=>{
  it("starts blocked and renders three clearly synthetic instances without deployment",async()=>{
    vi.spyOn(globalThis,"fetch").mockImplementation(async input=>({ok:true,json:async()=>fixture(String(input).split('/').pop()!,new Date().toISOString())}) as Response);
    mount(); (document.getElementById("refresh") as HTMLButtonElement).click(); await vi.waitFor(()=>expect(document.getElementById('instances')?.textContent).toContain("SIMULARE NEAUTENTIFICATĂ"));
    for(const label of ["Development/Test","Client Production","Commercial"]) expect(document.body.textContent).toContain(label);
    expect(document.body.textContent).toContain("Deployment activ: UNKNOWN"); expect(document.body.textContent).toContain("API: UNKNOWN; Web: UNKNOWN"); expect(document.body.textContent).toContain("NO DEPLOYMENT EXECUTED");
    expect(document.querySelectorAll('button')).toHaveLength(1);
  });
  it("rejects forged, expired, contradictory and missing data",async()=>{
    vi.spyOn(globalThis,"fetch").mockImplementation(async input=>{const id=String(input).split('/').pop()!; if(id==='commercial')throw new Error('synthetic'); const row=fixture(id,new Date(Date.now()-61000).toISOString()); if(id==='client-production'){row.observedAt=new Date().toISOString();row.instanceId='wrong';} return {ok:true,json:async()=>row} as Response;});
    mount(); (document.getElementById("refresh") as HTMLButtonElement).click(); await vi.waitFor(()=>expect(document.getElementById('instances')?.textContent).toContain("date invalide, contradictorii sau expirate"));
    expect(document.getElementById('instances')?.textContent).toContain("date lipsă sau indisponibile"); expect(document.getElementById('instances')?.textContent).not.toContain("SHA ultim deployment SIMULAT"); expect(document.getElementById('comparison')?.textContent).toContain("API: UNKNOWN; Web: UNKNOWN");
  });
  it("rejects a forged provider claim",async()=>{
    vi.spyOn(globalThis,"fetch").mockImplementation(async input=>({ok:true,json:async()=>({...fixture(String(input).split('/').pop()!,new Date().toISOString()),source:'VERIFIED'})}) as Response);
    mount(); (document.getElementById('refresh') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(document.getElementById('instances')?.textContent).toContain('date invalide, contradictorii sau expirate'));
    expect(document.getElementById('instances')?.textContent).not.toContain('SHA ultim deployment SIMULAT');
  });
});

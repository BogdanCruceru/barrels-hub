// @vitest-environment jsdom
import type { TaskDto, TaskTimelineDto, TaskTimelineEntryDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, checkReleaseCompatibility, supportsTaskTimeline } from "./api";
import { TaskTimeline } from "./TaskTimeline";
import { useTaskTimeline } from "./useTaskTimeline";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, runInAct, type MountedReact } from "./test/mounted-react";

const api = vi.hoisted(() => ({readTaskTimeline:vi.fn(),correctTaskInConversation:vi.fn(),sendTaskConversationMessage:vi.fn(),markInformationRead:vi.fn()}));
vi.mock("./api",async original=>({...await original<typeof import("./api")>(),...api}));
const time = "2026-11-24T10:00:00.000Z";
const task:TaskDto = {id:"task",code:"BT-QA",sourceRequestId:"request",sourceRequestCode:"BR-QA",title:"Test",description:"Test",locationId:"location",assigneeId:"staff",assigneeName:"QA",
  createdAt:time,updatedAt:time,resolvedAt:time,status:"RESOLVED",blockedReviewAt:null};
const own:TaskTimelineEntryDto = {id:"own",kind:"MESSAGE",ownMessage:true,authorName:"Manager",text:"Instrucțiune proprie",at:"2026-11-24T10:00:00.000365Z"};
const official:TaskTimelineEntryDto = {id:"official",kind:"CONTINUE",authorName:"Manager",text:"Indicație oficială",at:time};
const page=(entries:TaskTimelineEntryDto[],access:TaskTimelineDto["access"]="conversation"):TaskTimelineDto=>({entries,access,
  canRequestCorrection:access==="conversation",hasMore:false,oldest:entries[0]?.id??null,newest:entries.at(-1)?.id??null});
let view:MountedReact | undefined, restore:()=>void;
const updated=vi.fn(), normal=vi.fn();
function screen(correction:boolean,open=true){
  return createElement(MemoryRouter,null,createElement(TaskTimeline,{task,token:"test",open,correction,expectedVersion:time,
    onOpen:vi.fn(),onClose:vi.fn(),onNormal:normal,onCorrection:vi.fn(),onUpdated:updated}));
}
function button(label:string){
  const result=[...document.querySelectorAll("button")].find(b=>b.textContent?.trim()===label);
  if(!result)throw new Error("Missing button "+label);
  return result;
}
function setText(s:string){const textarea=document.querySelector<HTMLTextAreaElement>(".task-conversation-composer textarea")!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(textarea,s);
  textarea.dispatchEvent(new Event("input",{bubbles:true}));}
async function submit(){await dispatchEventInAct(document.querySelector("form")!,new Event("submit",{bubbles:true,cancelable:true}));}
beforeEach(()=>{
  restore=enableReactActEnvironment();vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver",class{observe(){} unobserve(){} disconnect(){}});
  vi.stubGlobal("matchMedia",()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
  api.readTaskTimeline.mockReset().mockResolvedValue(page([official,own]));
});
afterEach(async()=>{await view?.unmount();view=undefined;vi.unstubAllGlobals();vi.restoreAllMocks();restore();});

describe("Unified Task timeline",()=>{
  it("pins the same combined command after a lost response and double submit, then returns to normal chat",async()=>{
    let reject!:(e:Error)=>void;
    api.correctTaskInConversation.mockReturnValueOnce(new Promise((_,no)=>reject=no)).mockResolvedValueOnce({...task,status:"IN_PROGRESS"});
    view=await mountReact(screen(true));
    await runInAct(()=>setText("  Verifică garnitura.  "));
    await submit();await submit();
    expect(api.correctTaskInConversation).toHaveBeenCalledTimes(1);
    await runInAct(()=>reject(new Error("Synthetic response lost")));
    await dispatchClick(button("Reîncearcă aceeași trimitere"));
    expect(api.correctTaskInConversation.mock.calls[1]).toEqual(api.correctTaskInConversation.mock.calls[0]);
    expect(api.correctTaskInConversation.mock.calls[0]?.[2]).toMatchObject({expectedTaskUpdatedAt:time,assigneeId:"staff",resolvedAt:time,
      instruction:{mode:"new",text:"Verifică garnitura."}});
    expect(updated).toHaveBeenCalledTimes(1);expect(normal).toHaveBeenCalled();expect(api.sendTaskConversationMessage).not.toHaveBeenCalled();
  });
  it("selects only own eligible messages including sub-millisecond boundaries and previews the complete reason",async()=>{
    api.readTaskTimeline.mockResolvedValue(page([{...own,id:"old",at:time},{...own,id:"executor",ownMessage:undefined},own]));
    view=await mountReact(screen(true));
    await dispatchClick(button("Folosește un mesaj deja trimis"));
    const select=document.querySelector("select")!;
    expect([...select.options].map(o=>o.value)).toEqual(["","own"]);
    expect(button("Trimite și redeschide taskul").disabled).toBe(true);
    await runInAct(()=>{select.value="own";select.dispatchEvent(new Event("change",{bubbles:true}));});
    expect(document.querySelector(".task-reuse-choices p")?.textContent).toContain(own.text);
    api.correctTaskInConversation.mockResolvedValueOnce({...task,status:"IN_PROGRESS"});
    await submit();
    expect(api.correctTaskInConversation.mock.calls[0]?.[2].instruction).toEqual({mode:"reuse",messageId:"own"});
  });
  it("posts ordinary chat separately and never changes the Task",async()=>{
    view=await mountReact(screen(false));
    await runInAct(()=>setText("Doar un mesaj."));await submit();
    expect(api.sendTaskConversationMessage).toHaveBeenCalledWith("test","task",{clientMessageId:expect.any(String),text:"Doar un mesaj."});
    expect(api.correctTaskInConversation).not.toHaveBeenCalled();expect(updated).not.toHaveBeenCalled();
  });
  it("cannot reinsert a late private response after a newer permission decision",async()=>{
    let late!:(p:TaskTimelineDto)=>void;
    view=await mountReact(screen(false));
    api.readTaskTimeline.mockImplementationOnce(()=>new Promise(ok=>late=ok));
    await dispatchEventInAct(window,new Event("focus"));
    api.readTaskTimeline.mockResolvedValue(page([official],"history"));
    await dispatchEventInAct(window,new Event("barrels:task-access-revalidate"));
    await runInAct(()=>late(page([own])));await flushReact();
    expect(document.querySelector<HTMLTextAreaElement>(".task-conversation-composer textarea")).toBeNull();
    expect(document.querySelector(".task-conversation-log")?.textContent).not.toContain(own.text);
    expect(document.querySelector(".task-conversation-log")?.textContent).toContain(official.text);
    api.readTaskTimeline.mockRejectedValueOnce(new ApiError("no access",404));
    await dispatchEventInAct(window,new Event("barrels:task-access-revalidate"));
    expect(document.querySelector(".task-conversation-log")?.textContent).not.toContain(official.text);
    expect(document.body.textContent).toContain("Nu mai ai acces");
  });
  it("requests one detail summary, an on-demand page and a forward cursor at focus, without a timeline timer",async()=>{
    const timer=vi.spyOn(window,"setInterval");
    function Probe({open}:{open:boolean}){useTaskTimeline("task","test",open);return null;}
    view=await mountReact(createElement(Probe,{open:false}));
    expect(api.readTaskTimeline.mock.calls.map(c=>c.slice(2,4))).toEqual([[false,{}]]);
    await view.rerender(createElement(Probe,{open:true}));
    await dispatchEventInAct(window,new Event("focus"));
    expect(api.readTaskTimeline.mock.calls.map(c=>c.slice(2,4))).toEqual([[false,{}],[true,{}],[true,{after:"own"}]]);
    expect(timer).not.toHaveBeenCalled();
  });
  it("enables the new routes only when the API advertises the additive protocol, including after an API rollback",async()=>{
    const protocols={reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1"};
    for(const supported of [false,true,false]){
      vi.stubGlobal("fetch",vi.fn(async()=>Response.json({status:"ready",protocols:{...protocols,...(supported?{taskTimeline:"timeline-correction-v1"}:{})}})));
      expect(await checkReleaseCompatibility()).toBe(true);expect(supportsTaskTimeline()).toBe(supported);
    }
  });
});

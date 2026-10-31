// @vitest-environment jsdom
import { useEffect, useState } from "react";
import type { TaskJustificationContextDto, TaskJustificationDto, ReviewTaskJustificationInput } from "@barrels/contracts";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { TaskJustificationReview } from "./TaskJustificationReview";
import { ApiError } from "./api";
import { dispatchClick,enableReactActEnvironment,flushReact,mountReact,runInAct,type MountedReact } from "./test/mounted-react";

const api=vi.hoisted(()=>({submitTaskJustificationReview:vi.fn(),listTaskJustifications:vi.fn()}));
vi.mock('./api',async original=>({...await original<typeof import('./api')>(),...api}));
const original:TaskJustificationDto={id:'request',assignmentCycleId:'cycle',state:'COMPLETED',createdAt:'2026-10-19T10:00:00Z',completedAt:'2026-10-19T10:01:00Z',
  reason:'Original explanation',canRespond:false,reviewEvents:[],reviewHeadId:null,canReview:true,canClarify:true,canRespondToClarification:false};
const context=(request:TaskJustificationDto):TaskJustificationContextDto=>({assignmentCycleId:'cycle',canCreate:false,requests:[request]});
const received=vi.fn(),denied=vi.fn();
function Harness({initial=original,token='synthetic'}:{initial?:TaskJustificationDto;token?:string}) {
  const [value,setValue]=useState(context(initial));
  useEffect(()=>{setValue(context(initial));},[initial]);
  return value.requests[0] ? <TaskJustificationReview taskId="task" token={token} request={value.requests[0]}
    onUpdated={next=>{received(next);setValue(next);}} onAccessDenied={()=>{denied();setValue({...value,requests:[]});}}/> : null;
}
function receipt(input:ReviewTaskJustificationInput):TaskJustificationContextDto {
  return context({...original,canReview:false,canClarify:input.kind==='ANALYZED',reviewHeadId:input.operationId,
    reviewEvents:[{id:input.operationId,actorId:'actor',actorName:'Synthetic',kind:input.kind,message:'message' in input?input.message:null,
      predecessorId:input.predecessorId,ordinal:'1',createdAt:'2026-10-19T10:02:00Z'}]});
}
let mounted:MountedReact|undefined,reset:()=>void;
beforeEach(()=>{
  vi.resetAllMocks();reset=enableReactActEnvironment();vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});
  api.listTaskJustifications.mockResolvedValue(context(original));
  api.submitTaskJustificationReview.mockImplementation(async(_token,_task,_request,input)=>receipt(input));
});
afterEach(async()=>{await mounted?.unmount();mounted=undefined;reset();vi.unstubAllGlobals();});
async function render(initial=original){mounted=await mountReact(<Harness initial={initial}/>);await flushReact();}
function button(text:string){return [...mounted!.container.querySelectorAll('button')].find(b=>b.textContent===text)!;}
async function fill(text:string){await runInAct(()=>{
  const input=mounted!.container.querySelector('textarea')!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,text);
  input.dispatchEvent(new Event('input',{bubbles:true}));
});}

describe('managerial justification review UX',()=>{
  it('records ANALYZED without acceptance/rejection and preserves the initial response',async()=>{
    await render(); await dispatchClick(button('Marchează analizată'));
    const input=api.submitTaskJustificationReview.mock.calls[0]![3];
    expect(input).toMatchObject({kind:'ANALYZED',predecessorId:null,operationId:expect.any(String)});
    expect(input.message).toBeUndefined();
    expect(received.mock.calls[0]![0].requests[0].reason).toBe('Original explanation');
    expect(mounted!.container.textContent).toContain('Analiza nu reprezintă acceptare sau respingere.');
    expect(button('Marchează analizată')).toBeUndefined();
    expect(button('Solicită clarificări')).toBeDefined();
  });
  it('requires a message and sends the exact reviewed predecessor',async()=>{
    await render({...original,reviewHeadId:'head'});
    expect(button('Solicită clarificări').disabled).toBe(true);
    await fill('  Explain this part  ');await dispatchClick(button('Solicită clarificări'));
    expect(api.submitTaskJustificationReview.mock.calls[0]![3]).toMatchObject({kind:'CLARIFICATION_REQUESTED',message:'Explain this part',predecessorId:'head'});
    expect(mounted!.container.textContent).toContain('Clarificări solicitate');
  });
  it('shows full history and permits only the authorized additional response',async()=>{
    const question=receipt({kind:'CLARIFICATION_REQUESTED',operationId:'question',predecessorId:null,message:'Question'}).requests[0]!;
    await render({...question,canClarify:false,canReview:false,canRespondToClarification:true});
    expect(button('Marchează analizată')).toBeUndefined();
    expect(mounted!.container.textContent).toContain('Question');
    await fill('Additional answer'); await dispatchClick(button('Trimite răspunsul suplimentar'));
    expect(api.submitTaskJustificationReview.mock.calls[0]![3]).toMatchObject({kind:'CLARIFICATION_RESPONDED',predecessorId:'question',message:'Additional answer'});
  });
  it('suppresses double activation and retries exactly the same UUID and payload after uncertainty',async()=>{
    let reject!:(error:Error)=>void;
    api.submitTaskJustificationReview.mockReturnValueOnce(new Promise((_,no)=>{reject=no;}));
    api.listTaskJustifications.mockRejectedValue(new Error('Offline'));
    await render();const analyze=button('Marchează analizată');await dispatchClick(analyze);await dispatchClick(analyze);
    expect(api.submitTaskJustificationReview).toHaveBeenCalledTimes(1);
    const input=api.submitTaskJustificationReview.mock.calls[0]![3];
    await runInAct(()=>reject(new Error('Lost response')));
    await dispatchClick(button('Reîncearcă operația neconfirmată'));
    expect(api.submitTaskJustificationReview.mock.calls[1]![3]).toEqual(input);
    expect(button('Reîncearcă operația neconfirmată')).toBeUndefined();
  });
  it('recognizes a committed operation by its persisted UUID after a lost response',async()=>{
    api.submitTaskJustificationReview.mockImplementationOnce(async(_t,_id,_r,input)=>{
      api.listTaskJustifications.mockResolvedValue(receipt(input));throw new Error('Lost response after commit');
    });
    await render();await dispatchClick(button('Marchează analizată'));
    expect(api.submitTaskJustificationReview).toHaveBeenCalledTimes(1);
    expect(mounted!.container.textContent).toContain('Analizată');
    expect(button('Reîncearcă operația neconfirmată')).toBeUndefined();
  });
  it('does not erase a draft during an unchanged authoritative refresh',async()=>{
    await render();await fill('Draft still in progress');
    await mounted!.rerender(<Harness initial={{...original,reviewEvents:[]}}/>);
    expect(mounted!.container.querySelector('textarea')!.value).toBe('Draft still in progress');
  });
  it('clears private history immediately when the action returns revoked access',async()=>{
    api.submitTaskJustificationReview.mockRejectedValueOnce(new ApiError('Denied',403));
    await render();await dispatchClick(button('Marchează analizată'));
    expect(denied).toHaveBeenCalledTimes(1);expect(mounted!.container.textContent).toBe('');
  });
  it('clears a draft when the predecessor changes to another clarification',async()=>{
    await render();await fill('Draft for old predecessor');
    const question=receipt({kind:'CLARIFICATION_REQUESTED',operationId:'new-question',predecessorId:null,message:'New question'}).requests[0]!;
    await mounted!.rerender(<Harness initial={{...question,canRespondToClarification:true}}/>);
    expect(mounted!.container.querySelector('textarea')!.value).toBe('');
  });
  it('reloads a concurrent winner after conflict and does not retry stale intent automatically',async()=>{
    api.submitTaskJustificationReview.mockRejectedValueOnce(new ApiError('Changed',409));
    api.listTaskJustifications.mockResolvedValue(receipt({kind:'ANALYZED',operationId:'winner',predecessorId:null}));
    await render();await dispatchClick(button('Marchează analizată'));
    expect(api.submitTaskJustificationReview).toHaveBeenCalledTimes(1);
    expect(button('Marchează analizată')).toBeUndefined();
    expect(button('Reîncearcă operația neconfirmată')).toBeUndefined();
  });
  it('ignores a late operation response after account/task component replacement',async()=>{
    let resolve!:(value:TaskJustificationContextDto)=>void;
    api.submitTaskJustificationReview.mockReturnValueOnce(new Promise(yes=>{resolve=yes;}));
    await render();await dispatchClick(button('Marchează analizată'));
    const input=api.submitTaskJustificationReview.mock.calls[0]![3];
    await mounted!.rerender(<Harness key="other" token="other" initial={{...original,canReview:false,canClarify:false}}/>);
    await runInAct(()=>resolve(receipt(input)));
    expect(received).not.toHaveBeenCalled();expect(mounted!.container.textContent).toBe('');
  });
});

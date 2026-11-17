import type { DevtestApprovalStore } from './devtest-approval-store';
import { ApiExecutionCoordinator } from './api-execution-coordinator';
import type { ApiRuntime } from './api-maintenance-runtime';
import type { readApiReleaseOperations } from './api-release-journal';
import { COMMERCIAL_API_BEGIN as profile, apiUuid } from './api-release-profile';
import { hasAssistedSessionBudget } from './api-maintenance-timing';

const confirmationStops = new Set([
  'API_LOCAL_SESSION_REQUIRED','API_CONFIRMATION_BLOCKED','API_CONFIRMATION_EXPIRED',
  'API_NATIVE_RECOVERY_TIME_REQUIRED',
  'API_CONFIRMATION_EVIDENCE_UNAVAILABLE','API_CONFIRMATION_EVIDENCE_CHANGED','API_OPERATION_IN_PROGRESS',
]);

export type ApiControllerContext = { owner: object; valid: () => boolean; expiresAt?:number };
/** Invoked ONLY after the existing local server's peer/session/CSRF checks. */
export class ApiReleaseController {
  private coordinator?: ApiExecutionCoordinator;
  private owner?: object;
  private approvedId?: string;
  private jobs = new Map<string,{pending:boolean;result?:unknown}>();
  private generation=0;
  private revocation=0;
  private closed=false;
  private confirming = false;
  invalidate(){this.generation++;this.owner=undefined;this.approvedId=undefined;this.coordinator=undefined;}
  revoke(){this.revocation++;this.invalidate();}
  close(){this.closed=true;this.revoke();}
  constructor(private readonly options:{runtime:ApiRuntime;store:()=>DevtestApprovalStore;read:()=>ReturnType<typeof readApiReleaseOperations>}){}
  private get(){return this.coordinator??=new ApiExecutionCoordinator(this.options.store().apiOnly(),this.options.runtime)}
  busy(){return this.confirming || [...this.jobs.values()].some(job=>job.pending)}
  async handle(path:string,method:string,headers:Record<string,string|readonly string[]|undefined>,context:ApiControllerContext){
    const response=(status:number,body:unknown)=>({status,body:{scope:'API_ONLY',targetId:profile.targetId,candidate:profile.candidate,authorizedToDeploy:false,...body as object}});
    if(!context.valid())return response(403,{state:'BLOCKED',reason:'API_LOCAL_SESSION_REQUIRED'});
    const action=/^\/api-release\/(pending|prepare|enable-journal|confirm|install|result|reconcile|continue-dispatch|supersede-review|supersede)(?:\?id=([a-f0-9-]{36}))?$/.exec(path);
    if(!action)return response(404,{state:'BLOCKED',reason:'API_ROUTE_INVALID'});
    const name=action[1],id=action[2];
    if((['pending','prepare','result','supersede-review'].includes(name!)?'GET':'POST')!==method)return response(405,{state:'BLOCKED',reason:'API_METHOD_INVALID'});
    if(name==='pending'){
      const state=this.options.read();return response(200,{...state,operations:state.operations.filter(op=>op.status!=='VERIFIED_SUCCESS'&&op.administrativeDisposition!=='UNKNOWN_SUPERSEDED'),mode:this.options.runtime.mode});
    }
    if(name==='result'){
      if(!apiUuid(id))return response(400,{reason:'API_OPERATION_ID_REQUIRED'});
      const operation=this.options.read().operations.find(op=>op.id===id),job=this.jobs.get(id);
      if(!operation)return response(404,{state:'BLOCKED',reason:'API_OPERATION_MISSING'});
      const operatorStep=job?.pending&&context.owner===this.owner&&this.approvedId===id?this.options.runtime.operatorStep?.(id)??null:null;
      return response(200,job?.result??{state:job?.pending?'RUNNING':'RECONCILIATION_REQUIRED',id,operation,mode:this.options.runtime.mode,
        ...(operatorStep?{operatorStep}:{})});
    }
    if(this.busy()){
      if(name==='reconcile'&&id&&this.jobs.get(id)?.pending)return response(202,{state:'RUNNING',id});
      return response(409,{state:'BLOCKED',reason:'API_OPERATION_IN_PROGRESS'});
    }
    if(['prepare','confirm','install'].includes(name!)&&this.options.runtime.assistedCommandMs!==undefined&&
      !hasAssistedSessionBudget(context.expiresAt))return response(200,{state:'BLOCKED',reason:'API_ASSISTED_SESSION_TOO_SHORT',
        stops:['API_ASSISTED_SESSION_TOO_SHORT'],assisted:true});
    if(name==='enable-journal'){
      if(headers['x-update-manager-api-consent']!=='ENABLE_API_JOURNAL_V1')return response(403,{state:'BLOCKED',reason:'API_JOURNAL_CONFIRMATION_REQUIRED'});
      this.options.store().apiOnly().enable('ENABLE_API_JOURNAL_V1');return response(200,{state:'JOURNAL_ENABLED',installation:'NOT_STARTED'});
    }
    if(!this.options.read().available)return response(409,{state:'BLOCKED',reason:'API_JOURNAL_UPGRADE_REQUIRED'});
    if(name==='supersede-review'){
      if(!apiUuid(id))return response(400,{state:'BLOCKED',reason:'API_OPERATION_ID_REQUIRED'});
      this.owner=context.owner;this.approvedId=undefined;
      return response(200,await this.get().reviewSupersession(id,context.valid));
    }
    if(name==='supersede'){
      const review=headers['x-update-manager-review'],consent=headers['x-update-manager-api-consent'];
      if(context.owner!==this.owner||typeof review!=='string'||typeof consent!=='string')return response(403,{state:'BLOCKED',reason:'API_RECOVERY_CONFIRMATION_REQUIRED'});
      try{
        const result=this.get().confirmSupersession(review,consent,context.valid);if(result.id)this.jobs.delete(result.id);
        return response(200,result);
      }catch(error){
        const allowed=['API_SUPERSESSION_REVIEW_INVALID','API_SUPERSESSION_REVIEW_EXPIRED','API_RECOVERY_CONFIRMATION_REQUIRED','API_SUPERSESSION_JOURNAL_BLOCKED'];
        const reason=error instanceof Error&&allowed.includes(error.message)?error.message:'API_SUPERSESSION_JOURNAL_BLOCKED';
        return response(409,{state:'BLOCKED',reason});
      }
    }
    if(name==='prepare'){
      this.owner=context.owner;this.approvedId=undefined;
      const generation=this.generation;return response(200,await this.get().prepare(()=>context.valid()&&generation===this.generation,context.expiresAt));
    }
    if(name==='confirm'){
      if(context.owner!==this.owner)return response(403,{state:'BLOCKED',reason:'API_REVIEW_SESSION_MISMATCH'});
      const review=headers['x-update-manager-review'],consent=headers['x-update-manager-api-consent'];
      if(typeof review!=='string'||typeof consent!=='string')return response(403,{state:'BLOCKED',reason:'API_CONFIRMATION_REQUIRED'});
      const generation = this.generation;
      this.confirming = true;
      try {
        const valid = () => context.valid() && generation === this.generation && context.owner === this.owner;
        const operation = await this.get().confirm(review,consent,valid,Date.now(),context.expiresAt);
        this.approvedId = operation.id;
        return response(200,{state:'PREPARED_NOT_EXECUTED',id:operation.id,windowEnds:operation.windowEnds,mode:this.options.runtime.mode});
      } catch (error) {
        const reason = error instanceof Error && confirmationStops.has(error.message)
          ? error.message : 'API_CONFIRMATION_JOURNAL_UNVERIFIED';
        return response(409,{state:'BLOCKED',reason});
      } finally { this.confirming = false; }
    }
    if(!apiUuid(id))return response(400,{state:'BLOCKED',reason:'API_OPERATION_ID_REQUIRED'});
    if(name==='install'&&(context.owner!==this.owner||id!==this.approvedId))return response(403,{state:'BLOCKED',reason:'API_WINDOW_CONFIRMATION_REQUIRED'});
    const operation=this.options.read().operations.find(op=>op.id===id);
    if(!operation)return response(404,{state:'BLOCKED',reason:'API_OPERATION_MISSING'});
    if(name==='continue-dispatch'&&(headers['x-update-manager-api-consent']!=='API_CONTINUE_DISPATCH_ONLY'||
       !Number.isSafeInteger(context.expiresAt)||context.expiresAt!<=Date.now()))return response(403,{state:'BLOCKED',reason:'API_CONFIRMATION_REQUIRED'});
    const coordinator=this.get();
    const job:{pending:boolean;result?:unknown}={pending:true};this.jobs.set(id,job);
    const generation=this.generation,valid=()=>context.valid()&&generation===this.generation;
    const revocation=this.revocation,observing=()=>!this.closed;
    const work=name==='install'?coordinator.execute(id,valid,context.expiresAt,observing,()=>revocation===this.revocation):
      name==='continue-dispatch'?coordinator.continueNativeDispatch(id,valid,context.expiresAt!,observing):
      coordinator.reconcile(id,valid,observing);
    void work.then(result=>{job.result=result;job.pending=false},()=>{job.result={state:'RECONCILIATION_REQUIRED',reason:'API_JOURNAL_OR_OPERATION_UNCERTAIN',id};job.pending=false});
    return response(202,{state:'RUNNING',id,mode:this.options.runtime.mode});
  }
}

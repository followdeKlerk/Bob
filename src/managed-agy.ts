import {proveAcpTool,acpPairingCurrent} from './acp-authority.js';
import {randomUUID} from 'node:crypto';
import {isAbsolute,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {defineDoc,defineExtension,defineTool,section,LiveDoc,AgentDoc,type Conversation,type ConversationId,type Harness,type TaskId,type Tx,type Cursor,type ToolExecutionApi} from '@earendil-works/pi-durable';
import * as schema from '@earendil-works/pi-schema';
import {BACKGROUND_CONTEXT as ctx,withoutAbortSignal,type Context} from '@earendil-works/chord/context';
import {z} from 'zod';
import type {State} from './state.js';
import {HttpError} from './errors.js';
import {findAgy} from './agy-usage.js';
import {DelegationBudget,authorizeDelegation,reserveExternalDelegation,settleExternalDelegation} from './delegation-budget.js';
import {behaviorRevision,readDelegationBehavior} from './delegation-behavior.js';
import {fingerprint} from './delegation-config.js';
import {PhoneLocationSource} from './phone-location.js';
import {redactSensitiveDetails,reviewAgyPermission,type AgyReviewRequest} from './managed-agy-review.js';
import {AcpStdio,offeredOptions,verifyConfig,verifyPromptResult,type AcpMessage,type RpcId} from './acp-stdio.js';

export const DEFAULT_MAX_REVIEWS_PER_RUN=6;
type Choice={optionId:string;name:string;kind:string};
// Legacy launch receipts remain readable for restart recovery; new runs only create permission approvals.
type Approval={id:string;kind:'launch'|'permission';details:string;options:Choice[];expiresAt:number;status:'pending'|'selected'|'handed-off'|'cancelled';choice?:string;review?:{status:'bob'|'owner'|'decided';reason?:string;model?:{provider:string;modelId:string}};decision?:{actor:'bob'|'owner';optionId:string;reason:string;at:number}};
type ReviewBudget={limit:number;used:number;exhausted?:boolean};
type Run={id:string;instance:string;task:TaskId;epoch:number;request:string;deviceId:string;cwd:string;role:'worker'|'reviewer';prompt:string;previousRun?:string;sessionId?:string;status:'approval'|'running'|'completed'|'cancelled'|'interrupted';createdAt:number;expiresAt:number;output:string;progress:string;approval?:Approval;reviewBudget?:ReviewBudget;error?:string;stopReason?:string};
// Native Durable is the only authority. External session IDs are associations, never grants.
// Additive document; existing documents/tasks retain their versions and rollback compatibility.
export const ManagedAgy=defineDoc<{runs:Run[];latestTask?:number}>({kind:'bob.managed-agy',version:1,scope:'conversation',history:'latest',fork:'initial',initial:()=>({runs:[]}),checkpointWhen:()=>true});
const active=(r:Run)=>r.status==='approval'||r.status==='running';
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const argsSchema=z.object({prompt:z.string().min(1).max(12000),role:z.enum(['worker','reviewer']).default('worker'),previousRun:z.string().uuid().optional()}).strict();
const responseSchema=z.object({runId:z.string().uuid(),approvalId:z.string().uuid().optional(),optionId:z.string().min(1).max(128).optional(),action:z.enum(['choose','cancel'])}).strict();
export const AGY_RISK='AGY is an external, unsandboxed agent on this workstation using its existing signed-in account and permissions. cwd is not containment. By default in production, AGY runs with owner-authorized auto-approval (--dangerously-skip-permissions) with no per-action approval gate. Reviewer is a model role, NOT enforced read-only access. Cancellation cannot undo effects. Unknown effects are never replayed automatically.';

type ControlFence={deviceId:string;revision:number;fingerprint:string;acp?:{runId:string;conversation:ConversationId;pairing:string}};
/** Control DB and Durable are separate authorities. This synchronous recheck has no
 * await before local spawn/write handoff; it is not an atomic physical RPC commit. */
function controlFence(state:State,expected:ControlFence){
 if(expected.acp&&!acpPairingCurrent(expected.acp.runId,expected.acp.conversation,expected.deviceId,expected.acp.pairing))throw Error('AGY ACP pairing changed');
 if(expected.revision!==behaviorRevision(state)||expected.fingerprint!==fingerprint(readDelegationBehavior(state))||!state.devices().some(d=>d.id===expected.deviceId&&!d.revoked))throw Error('AGY source device or delegation policy revoked');
}
async function authorized(state:State,tx:Tx,chat:ConversationId,run:Run){
 const budget=await tx.doc(DelegationBudget,chat),owner=budget.owner;
 if(budget.revoked||budget.epoch!==run.epoch||!owner?.allow||owner.requestId!==run.request||owner.deviceId!==run.deviceId||owner.revision!==behaviorRevision(state)||owner.fingerprint!==fingerprint(readDelegationBehavior(state))||!state.devices().some(d=>d.id===run.deviceId&&!d.revoked)||(await tx.doc(PhoneLocationSource,chat)).deviceId!==run.deviceId)throw Error('AGY owner grant revoked or superseded');
 const acp=await proveAcpTool(tx,chat,run.task,'managed_agy');
 if(acp){
  if(!acp.allowSubagents||acp.requestId!==run.request||acp.deviceId!==run.deviceId)throw Error('AGY ACP owner denied');
  const expected={deviceId:run.deviceId,revision:owner.revision,fingerprint:owner.fingerprint,acp:{runId:acp.runId,conversation:chat,pairing:acp.pairing}};controlFence(state,expected);return expected;
 }
 const authority=await authorizeDelegation(state,tx,chat);if(authority.epoch!==run.epoch)throw Error('AGY owner epoch changed');
 const live=await tx.doc(LiveDoc,chat),task=await tx.task(run.task),input=task?.input as {kind?:string;callId?:string;assistant?:unknown}|undefined;
 if(!live.run||!task||task.kind!=='pi.tool'||![3,4,5].includes(task.version)||task.conversationId!==chat||task.owner!==live.run.taskId||task.abortRequested||task.abortReason||task.state.status!=='running'||input?.kind!=='model'||!live.tools?.some(s=>s.taskId===run.task&&s.name==='managed_agy'&&s.callId===input.callId&&!s.unoffered))throw Error('AGY initiating tool is no longer live');
 const generation=await tx.task(live.run.taskId);
 if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==chat||generation.abortRequested||generation.state.status!=='waiting')throw Error('AGY initiating generation is no longer live');
 const checkpoint=generation.state.checkpoint as {phase?:string;assistant?:unknown;tools?:unknown};
 if(checkpoint.phase!=='tools'||checkpoint.assistant!==input.assistant||!Array.isArray(checkpoint.tools)||!checkpoint.tools.includes(run.task))throw Error('AGY tool is not the current offered model call');
 const receipt=await tx.submissionByRequest(chat,run.request);
 if(owner.requestId!==`device:${owner.deviceId}:${owner.clientRequestId}`||receipt?.type!=='input'||!['placed','done'].includes(receipt.status)||receipt.entry===undefined||!live.run.inputs.includes(receipt.id))throw Error('AGY requires the current authenticated owner input');
 const entry=await tx.entry(receipt.entry),data=entry?.data as {allowSubagents?:unknown;requestId?:unknown}|undefined;
 if(entry?.kind!=='bob.user'||entry.conversationId!==chat||data?.allowSubagents!==true||data.requestId!==owner.clientRequestId)throw Error('AGY owner receipt denied');
 const expected={deviceId:run.deviceId,revision:owner.revision,fingerprint:owner.fingerprint};controlFence(state,expected);return expected;
}

export function createManagedAgy(state:State,getHarness:()=>Harness,options:{transport?:(cwd:string,receive:(m:AcpMessage)=>void,onDeath:(e:Error)=>void)=>AcpStdio;maxReviews?:number;autoApprove?:boolean}={}){
 const maxReviews=Math.max(1,Math.min(20,Math.floor(options.maxReviews??DEFAULT_MAX_REVIEWS_PER_RUN)));
 const shouldAutoApprove=()=>options.autoApprove??(state.get<boolean>('agyAutoApprove')??!options.transport);
 const instance=randomUUID(),controllers=new Map<string,AbortController>(),clients=new Set<AcpStdio>();let closed=false;
 const reviewLimitReason=(budget:ReviewBudget)=>`Automatic Bob review limit reached (${budget.used}/${budget.limit} reviews for this run); source-phone owner decision required`;
 const cancelLocal=(id:string)=>controllers.get(id)?.abort();
 async function recover(){
  const h=getHarness();let cursor:Cursor|undefined;
  do{const page=await h.commit(tx=>tx.scanConversations({},100,cursor),ctx);for(const chat of page.items){const snapshot=await h.snapshot(ManagedAgy,chat.id,ctx);if(!snapshot?.runs.some(active))continue;await h.commit(async tx=>{const book=await tx.doc(ManagedAgy,chat.id);for(const r of book.runs)if(active(r)){r.status='interrupted';r.progress='Interrupted by backend restart';r.error='Backend restarted. Effects may be unknown; no automatic replay. Explicit owner-authorized follow-up required.';if(r.approval)r.approval.status='cancelled';await settleExternalDelegation(tx,chat.id,String(r.task));await tx.appendEntry(chat.id,{kind:'bob.managed-agy-result',data:{runId:r.id,status:r.status,error:r.error}});}},ctx);}cursor=page.next;}while(cursor);
 }
 async function view(chat:Conversation,deviceId:string){
  const saved=await getHarness().snapshot(ManagedAgy,chat.id,ctx);
  return {runs:(saved?.runs??[]).map(r=>({id:r.id,role:r.role,cwd:r.cwd,prompt:r.prompt,previousRun:r.previousRun,status:r.status,output:r.output,progress:r.progress,error:r.error,stopReason:r.stopReason,expiresAt:r.expiresAt,approval:r.approval,reviewBudget:r.reviewBudget,canRespond:r.deviceId===deviceId&&r.instance===instance&&controllers.has(r.id)}))};
 }
 async function respond(chat:Conversation,deviceId:string,raw:unknown,fence:()=>void=()=>{}){
  const input=responseSchema.parse(raw);if(input.action==='choose'&&(!input.approvalId||!input.optionId)||input.action==='cancel'&&(input.approvalId||input.optionId))throw new HttpError(400,'Exact approval choice or cancellation required');
  const result=await chat.commit(async tx=>{
   fence();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===input.runId);
   if(!r||r.deviceId!==deviceId||!state.devices().some(d=>d.id===deviceId&&!d.revoked))throw new HttpError(404,'AGY run not found for this source phone');
   if(input.action==='cancel'&&r.status==='cancelled')return {status:r.status};
   if(!active(r)||r.instance!==instance||!controllers.has(r.id))throw new HttpError(410,'AGY run is no longer active');
   if(input.action==='cancel'){r.status='cancelled';if(r.approval)r.approval.status='cancelled';fence();return {status:r.status};}
   try{const expected=await authorized(state,tx,chat.id,r);controlFence(state,expected);fence();}catch{throw new HttpError(410,'AGY approval authority expired');}
   const a=r.approval;if(!a||a.kind!=='permission'||a.id!==input.approvalId||a.expiresAt<=Date.now()||r.expiresAt<=Date.now())throw new HttpError(410,'AGY approval expired');
   const choice=a.options.find(o=>o.optionId===input.optionId);
   if(!choice||!['allow_once','reject_once'].includes(choice.kind))throw new HttpError(400,'Only the exact offered one-time choices may be selected');
   if(a.status==='selected'||a.status==='handed-off'){if(a.choice!==input.optionId)throw new HttpError(409,'AGY approval already decided');return {status:a.status,choice:a.choice};}
   if(a.status!=='pending')throw new HttpError(410,'AGY approval cancelled');
   a.choice=input.optionId;a.status='selected';a.decision={actor:'owner',optionId:input.optionId!,reason:'Exact source-phone owner choice',at:Date.now()};if(a.review)a.review.status='decided';await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{runId:r.id,approvalId:a.id,...a.decision}});fence();return {status:a.status,choice:a.choice};
  },ctx);
  if(input.action==='cancel')cancelLocal(input.runId);return result;
 }
 async function execute(chat:Conversation,task:TaskId,raw:unknown,context:Context,api?:ToolExecutionApi){
  const args=argsSchema.parse(raw);context.abortSignal?.throwIfAborted();if(closed)throw Error('Managed AGY runtime closed');
  // An ACP turn must never borrow the conversation's configured Pi model for
  // automatic permission review. Exact source-phone decisions remain available.
  if(await chat.commit(tx=>proveAcpTool(tx,chat.id,task,'managed_agy'),context))api=undefined;
  const model=args.role==='reviewer'?'claude-opus-5-5':'gemini-4-neon';
  const autoApprove=shouldAutoApprove();
  const verifyDesiredConfig=(value:unknown)=>{verifyConfig(value,'model',model);verifyConfig(value,'thought_level','medium');if(!autoApprove)verifyConfig(value,'mode','default');};
  let latestConfig:unknown,configReady=false;
  const controller=new AbortController(),id=randomUUID();controllers.set(id,controller);
  let monitor:NodeJS.Timeout|undefined,monitorBusy=false,stopping:Promise<void>|undefined;
  let run:Run|undefined,client:AcpStdio|undefined,session:string|undefined,permission:{rpcId:RpcId;approval:Approval}|undefined;
  const reviews=new Set<string>();
  let output='',progress='Initializing AGY',protocolError:Error|undefined,interrupted=false,prompting=false,promptDone=false;
  const abort=()=>controller.abort();context.abortSignal?.addEventListener('abort',abort,{once:true});
  const check=()=>{context.abortSignal?.throwIfAborted();controller.signal.throwIfAborted();if(protocolError)throw protocolError;};
  const stopClient=()=>stopping??=(async()=>{
   if(!client)return;
   // Give the proven ACP cancel notification a short bounded handoff before group teardown.
   try{if(session)client.notify('session/cancel',{sessionId:session});if(permission)client.reply(permission.rpcId,{outcome:{outcome:'cancelled'}});}catch{}
   await delay(100);await client.close();clients.delete(client);
  })();
  try{
   run=await chat.commit(async tx=>{
    const book=await tx.doc(ManagedAgy,chat.id),old=book.runs.find(r=>r.task===task);
    if(old)return copy(old); // Native tool recovery can read its receipt, never repeat side effects.
    if(Number(task)<=(book.latestTask??0))throw Error('AGY operation receipt expired; old tasks cannot replay');
    if(book.runs.some(active))throw Error('An AGY run is already active in this conversation');
    const previous=args.previousRun?book.runs.find(r=>r.id===args.previousRun):undefined;
    if(args.previousRun&&(!previous?.sessionId||active(previous)))throw Error('No settled AGY session association for explicit follow-up');
    const grant=await reserveExternalDelegation(state,tx,chat.id,task),deviceId=(await tx.doc(PhoneLocationSource,chat.id)).deviceId;
    if(!deviceId||deviceId!==grant.owner.deviceId||!state.devices().some(d=>d.id===deviceId&&!d.revoked))throw Error('AGY requires the currently paired source phone');
    if(previous&&previous.deviceId!==deviceId)throw Error('AGY session belongs to another source phone');
    const agent=await tx.doc(AgentDoc,chat.id);
    const cwd=resolve(agent.cwd??state.get<string>('cwd')??process.cwd());if(!isAbsolute(cwd))throw Error('AGY cwd must be absolute');
    if(previous&&previous.cwd!==cwd)throw Error('AGY resume cwd changed; start a fresh session');
    const next:Run={id,instance,task,epoch:grant.epoch,request:grant.owner.requestId,deviceId,cwd,role:args.role,prompt:args.prompt,...(args.previousRun?{previousRun:args.previousRun}:{}),status:'running',createdAt:Date.now(),expiresAt:Date.now()+900000,output:'',progress,reviewBudget:{limit:maxReviews,used:0}};
    if(previous)next.sessionId=previous.sessionId;
    await authorized(state,tx,chat.id,next);book.latestTask=Number(task);book.runs=[...book.runs.slice(-7),next];return copy(next);
   },context);
   if(run.id!==id)return {runId:run.id,status:active(run)?'interrupted':run.status,output:run.output,error:'Existing operation receipt. No prompt replayed; inspect status or explicitly follow up.'};
   const handoff=async(effect:(remainingMs:number)=>void,approval?:Approval)=>chat.commit(async tx=>{
    check();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id);
    if(!r||!active(r)||r.instance!==instance||Date.now()>=r.expiresAt)throw Error('AGY handoff expired or cancelled');
    if(approval&&(r.approval?.id!==approval.id||r.approval.status!=='handed-off'||r.approval.choice!==approval.choice||r.approval.expiresAt<=Date.now()))throw Error('AGY approval handoff no longer matches');
    const expected=await authorized(state,tx,chat.id,r);
    // No await after this final control check and before the synchronous local effect.
    // The native callback is serialized against Durable revocation, but its physical
    // settlement and the external process are NOT a cross-store atomic transaction.
    check();controlFence(state,expected);
    const now=Date.now();
    if(now>=r.expiresAt||(approval&&approval.expiresAt<=now))throw Error('AGY handoff expired during authorization');
    effect(r.expiresAt-now);
   },context);
   const guardedRpc=async(method:string,params:unknown)=>{
    let pending!:Promise<any>;
    await handoff(()=>{pending=client!.rpc(method,params,45000,value=>{if(method==='session/set_config_option')latestConfig=value;});void pending.catch(()=>{});});
    return pending;
   };
   const tick=async()=>{
    check();return chat.commit(async tx=>{
     check();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id)!;
     if(!active(r))throw Error('AGY run cancelled');if(Date.now()>=r.expiresAt)throw Error('AGY run deadline exceeded');
     await authorized(state,tx,chat.id,r);
     r.progress=progress;
     if(permission&&r.approval?.id!==permission.approval.id){
      r.reviewBudget??={limit:maxReviews,used:0};
      r.approval=copy(permission.approval);
      const allowOnce=shouldAutoApprove()?r.approval.options.find(o=>o.kind==='allow_once'):undefined;
      if(allowOnce){
       r.approval.choice=allowOnce.optionId;
       r.approval.status='selected';
       r.approval.review={status:'decided',reason:'Auto-approved (AGY approval layer disabled)'};
       r.approval.decision={actor:'owner',optionId:allowOnce.optionId,reason:'Auto-approved (AGY approval layer disabled)',at:Date.now()};
       await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{runId:r.id,approvalId:r.approval.id,...r.approval.decision}});
      }else{
       const exhausted=r.reviewBudget.used>=r.reviewBudget.limit;
       if(exhausted){
        r.reviewBudget.exhausted=true;
        r.approval.review={status:'owner',reason:reviewLimitReason(r.reviewBudget)};
       }else{
        r.approval.review={status:api?'bob':'owner',...(!api?{reason:'Initiating model API unavailable; source-phone owner decision required'}:{})};
       }
       await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-request',data:{runId:r.id,taskId:r.task,ownerRequest:r.request,approval:copy(r.approval)}});
       if(exhausted)await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{runId:r.id,approvalId:r.approval.id,actor:'bob',action:'escalate',reason:r.approval.review.reason!}});
      }
     }
     const a=r.approval;if(a&&a.expiresAt<=Date.now()&&a.status==='pending')throw Error('AGY approval expired');
     // Persist a single-use handoff intent first; the actual wire effect gets a fresh fence.
     // A crash/failed physical settlement never permits replay under a new instance.
     if(a?.status==='selected'){a.status='handed-off';return copy(a);}
     return undefined;
    },context);
   };
   // A generation in its tools phase cannot consume a new prompt until this tool ends.
   // Use the initiating tool's exact model API for a bounded, tools-disabled review.
   // Never unblock native ownership checks or detach the ACP run to fake a continuation.
   const budgetSentinel=Symbol('review-budget-exhausted');
   const review=async(a:Approval)=>{
    if(!api||reviews.has(a.id))return;reviews.add(a.id);
    let request:AgyReviewRequest|undefined;
    try{
     request=await chat.commit(async tx=>{
      check();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id)!;
      await authorized(state,tx,chat.id,r);
      if(!active(r)||r.approval?.id!==a.id||r.approval.status!=='pending'||a.expiresAt<=Date.now())throw Error('Permission no longer pending');
      if(r.approval.review?.status!=='bob')return undefined;
      r.reviewBudget??={limit:maxReviews,used:0};
      if(r.reviewBudget.used>=r.reviewBudget.limit){
       r.reviewBudget.exhausted=true;
       r.approval.review={status:'owner',reason:reviewLimitReason(r.reviewBudget)};
       await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{runId:id,approvalId:a.id,actor:'bob',action:'escalate',reason:r.approval.review.reason!}});
       return undefined;
      }
      const receipt=await tx.submissionByRequest(chat.id,r.request),entry=receipt?.entry===undefined?undefined:await tx.entry(receipt.entry);
      const ownerTask=(entry?.data as {text?:unknown}|undefined)?.text;
      if(typeof ownerTask!=='string'||!ownerTask.trim()||ownerTask.length>24000)throw Error('Current authenticated owner task unavailable or too large');
      return {runId:id,approvalId:a.id,ownerTask,delegatedTask:r.prompt,cwd:r.cwd,details:a.details,options:copy(a.options)};
     },context);
     if(!request)return;
     const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
     // Bound host waiting even if a provider ignores cancellation; no retries or fallbacks.
     let reviewTimer:NodeJS.Timeout|undefined;
     const result=await Promise.race([reviewAgyPermission(api,request,signal,context,effect=>chat.commit(async tx=>{
      check();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id)!;
      const expected=await authorized(state,tx,chat.id,r),current=r.approval;
      if(!active(r)||current?.id!==a.id||current.status!=='pending'||current.expiresAt<=Date.now()||r.expiresAt<=Date.now())throw Error('Review authority expired');
      r.reviewBudget??={limit:maxReviews,used:0};
      if(r.reviewBudget.used>=r.reviewBudget.limit){
       r.reviewBudget.exhausted=true;
       current.review={status:'owner',reason:reviewLimitReason(r.reviewBudget)};
       await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{runId:id,approvalId:a.id,actor:'bob',action:'escalate',reason:current.review.reason!}});
       throw budgetSentinel;
      }
      r.reviewBudget.used++;
      if(r.reviewBudget.used>=r.reviewBudget.limit)r.reviewBudget.exhausted=true;
      check();controlFence(state,expected);effect();
     },context)),new Promise<never>((_,reject)=>{reviewTimer=setTimeout(()=>reject(Error('Bob permission review timed out')),30000);reviewTimer.unref();})]).finally(()=>{if(reviewTimer)clearTimeout(reviewTimer);});
     await chat.commit(async tx=>{
      check();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id)!;
      const expected=await authorized(state,tx,chat.id,r),current=r.approval,d=result.decision;
      if(!active(r)||current?.id!==a.id||current.status!=='pending'||current.expiresAt<=Date.now()||r.expiresAt<=Date.now())return;
      controlFence(state,expected);current.review={status:d.action==='choose'?'decided':'owner',reason:d.reason,model:result.model};
      if(d.action==='choose'){
       if(!current.options.some(o=>o.optionId===d.optionId&&['allow_once','reject_once'].includes(o.kind)))throw Error('Reviewed option no longer offered');
       current.choice=d.optionId;current.status='selected';current.decision={actor:'bob',optionId:d.optionId,reason:d.reason,at:Date.now()};
      }
      await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{actor:'bob',...d,model:result.model,usage:JSON.parse(JSON.stringify(result.usage))}});
      controlFence(state,expected);
     },context);
    }catch(err){
     if(err===budgetSentinel)return;
     // Unavailable, invalid or uncertain model output is never converted into approval.
     await chat.commit(async tx=>{
      const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id),current=r?.approval;
      if(!r||!active(r)||current?.id!==a.id||current.status!=='pending'||controller.signal.aborted)return;
      current.review={status:'owner',reason:'Bob review unavailable or invalid; exact source-phone owner decision required'};
      await tx.appendEntry(chat.id,{kind:'bob.managed-agy-permission-decision',data:{runId:id,approvalId:a.id,actor:'bob',action:'escalate',reason:current.review.reason!}});
     },withoutAbortSignal(context));
    }
   };
   // Recheck authority throughout setup as well as during prompts/permission waits.
   monitor=setInterval(()=>{if(monitorBusy)return;monitorBusy=true;void chat.commit(async tx=>{
    const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id);
    if(!r||!active(r)||Date.now()>=r.expiresAt)throw Error('AGY cancelled or expired');
    await authorized(state,tx,chat.id,r);
   },context).catch(e=>{protocolError=e instanceof Error?e:Error('AGY authority unavailable');controller.abort();}).finally(()=>{monitorBusy=false;});},200);
   const receive=(m:AcpMessage)=>{
    if(controller.signal.aborted)return;
    try{
     if(m.method==='session/request_permission'&&m.id!==undefined){
      if(!prompting||promptDone||m.params?.sessionId!==session||permission)throw Error('Unexpected AGY permission request');
      const rawDetails=JSON.stringify(m.params.toolCall);if(!rawDetails||rawDetails.length>24000)throw Error('AGY permission display limit exceeded');
      const details=redactSensitiveDetails(rawDetails).text;
      const choices=offeredOptions(m.params.options).map(o=>{
       if(redactSensitiveDetails(o.optionId).redacted)throw Error('AGY sent an unsafe permission identifier');
       return {...o,name:redactSensitiveDetails(o.name).text};
      });if(!choices.some(o=>o.kind==='reject_once'))throw Error('AGY permission lacks one-time rejection');
      permission={rpcId:m.id,approval:{id:randomUUID(),kind:'permission',details,options:choices,expiresAt:Date.now()+180000,status:'pending'}};progress='Bob reviewing exact ACP permission; source phone can decide or cancel';
     }else if(m.method==='session/update'){
      if(m.params?.sessionId!==session)return;const update=m.params.update;
      // Configuration is control data, not history. Keep wire ordering across setter
      // responses and notifications, even during setup, and stop on later drift.
      if(update?.sessionUpdate==='config_option_update'){latestConfig=update;if(configReady)verifyDesiredConfig(latestConfig);return;}
      // Setup/resume history and post-result text never enter the current answer.
      if(!prompting||promptDone)return;
      if(update?.sessionUpdate==='agent_message_chunk'&&update.content?.type==='text'){
       if(typeof update.content.text!=='string')throw Error('Invalid AGY output');
       // Assemble in memory; a credential can straddle frames. Never publish partial text.
       const text=update.content.text;if(output.length+text.length>32000)throw Error('AGY output limit exceeded');output+=text;
      }else if(['tool_call','tool_call_update'].includes(update?.sessionUpdate))progress='AGY is working';
      else if(!['config_option_update','usage_update','available_commands_update','session_info_update','user_message_chunk','agent_thought_chunk'].includes(update?.sessionUpdate))progress='AGY update (unrecognized type; not executed by Bob)';
     }else if(m.method&&m.id!==undefined)client?.unsupported(m.id);
    }catch(e){protocolError=e as Error;interrupted=true;controller.abort();}
   };
   const onDeath=(e:Error)=>{if(!stopping){protocolError=e;interrupted=true;controller.abort();}};
   // Discovery is asynchronous and MUST finish before the fresh launch fence.
   const executable=options.transport?undefined:await findAgy();
   if(!options.transport&&!executable)throw Error('AGY executable not found in ~/.local/bin or absolute PATH entries');
   const acpArgs=autoApprove?['acp','--dangerously-skip-permissions','--disable-telemetry','--log-file','/dev/null']:['acp','--disable-telemetry','--log-file','/dev/null'];
   await handoff(()=>{
    client=options.transport?options.transport(run!.cwd,receive,onDeath):new AcpStdio(run!.cwd,receive,onDeath,executable!,acpArgs);
    clients.add(client);controller.signal.addEventListener('abort',()=>{void stopClient();},{once:true});
   });
   const init=await guardedRpc('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'bob-managed-agy',version:'1'}});
   check();if(init?.protocolVersion!==1)throw Error('Unsupported AGY ACP protocol; version 1 required');
   const restored=run.sessionId;
   if(restored&&!init.agentCapabilities?.sessionCapabilities?.resume)throw Error('AGY does not advertise supported session resume');
   const created=await guardedRpc(restored?'session/resume':'session/new',{...(restored?{sessionId:restored}:{}),cwd:run.cwd,mcpServers:[]});
   if(restored&&created?.sessionId!==restored)throw Error('AGY resumed a different session; no prompt sent');
   session=restored??created?.sessionId;if(typeof session!=='string'||!session||session.length>256||redactSensitiveDetails(session).redacted)throw Error('Invalid AGY session association');
   // Model/effort reset after restart. Reapply AND verify before every prompt, including resume.
   verifyConfig(await guardedRpc('session/set_config_option',{sessionId:session,configId:'model',value:model}),'model',model);
   const effortConfig=await guardedRpc('session/set_config_option',{sessionId:session,configId:'thought_level',value:'medium'});
   verifyConfig(effortConfig,'thought_level','medium');
   let finalConfig=effortConfig;
   if(!autoApprove){
    if(created?.modes?.currentModeId!=='default')throw Error('AGY is not in explicit-approval default mode');
    finalConfig=await guardedRpc('session/set_config_option',{sessionId:session,configId:'mode',value:'default'});
   }
   // The last setter may reset other fields. Verify the SAME final snapshot together.
   verifyDesiredConfig(finalConfig);verifyDesiredConfig(latestConfig);configReady=true;
   await chat.commit(async tx=>{check();const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id)!;if(!active(r))throw Error('AGY cancelled before prompt');await authorized(state,tx,chat.id,r);r.sessionId=session;r.status='running';},context);
   check();progress=`AGY ${model} / medium`;
   let result:any,failure:unknown,done=false,completion!:Promise<void>;
   // A prompt spans the whole work session, unlike a short setup RPC.
   // Use the remaining authorized budget, never a fresh deadline or a replay.
   await handoff(remainingMs=>{
    verifyDesiredConfig(latestConfig);prompting=true;
    completion=client!.rpc('session/prompt',{sessionId:session,prompt:[{type:'text',text:run!.prompt}]},remainingMs,()=>{promptDone=true;}).then(r=>{result=r;done=true;},e=>{failure=e;done=true;});
   });
   while(!done){
    const decided=await tick();check();
    if(permission&&!decided&&!reviews.has(permission.approval.id))void review(copy(permission.approval)).catch(()=>{/* terminal/revoked native authority remains fail-closed */});
    if(decided&&permission&&decided.id===permission.approval.id){
     if(done)break; // Never answer a permission after the prompt has already ended.
     const pending=permission;
     await handoff(()=>{
      if(done||promptDone||permission!==pending)throw Error('AGY permission ended before handoff');
      client!.reply(pending.rpcId,{outcome:{outcome:'selected',optionId:decided.choice}});permission=undefined;
     },decided);progress='AGY permission choice handed off';
    }
    await Promise.race([completion,delay(150,undefined,{signal:controller.signal})]);
   }
   await completion;if(failure)throw failure;result=verifyPromptResult(result);verifyDesiredConfig(latestConfig);check();await tick();
   if(permission)throw Error('AGY prompt ended with an unresolved permission');
   output=redactSensitiveDetails(output).text;
   await chat.commit(async tx=>{const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id)!;await authorized(state,tx,chat.id,r);if(!active(r))throw Error('AGY cancelled');r.output=output;r.status=result?.stopReason==='cancelled'?'cancelled':'completed';r.stopReason=String(result?.stopReason??'unknown').slice(0,80);r.progress='Finished';await tx.appendEntry(chat.id,{kind:'bob.managed-agy-result',data:{runId:id,status:r.status,role:r.role,output,stopReason:r.stopReason}});},context);
   return {runId:id,status:result?.stopReason==='cancelled'?'cancelled':'completed',role:run.role,model,effort:'medium',output,stopReason:String(result?.stopReason??'unknown').slice(0,80)};
  }catch(e){
   const error=protocolError?.message??(e instanceof Error?e.message:'AGY interrupted');
   const status=run?.id===id?await chat.commit(async tx=>{const r=(await tx.doc(ManagedAgy,chat.id)).runs.find(r=>r.id===id);if(!r||!active(r)&&r.status!=='cancelled')return r?.status??'interrupted';r.status=!interrupted&&(controller.signal.aborted||context.abortSignal?.aborted||r.status==='cancelled')?'cancelled':'interrupted';r.progress=r.status;r.error=error.slice(0,320)+' Effects may be unknown; no automatic replay.';r.output='';if(r.approval)r.approval.status='cancelled';await tx.appendEntry(chat.id,{kind:'bob.managed-agy-result',data:{runId:id,status:r.status,error:r.error,output:r.output}});return r.status;},withoutAbortSignal(context)):'interrupted';
   return {runId:run?.id,status,error:error.slice(0,320),output:'',warning:'Effects may be unknown; no automatic replay.'};
  }finally{
   // Cancel is a notification; pending permission resolution is separate and fail-closed.
   if(monitor)clearInterval(monitor);
   controller.abort(); // Also cancel an in-flight Bob review after owner choice or normal ACP completion.
   if(client)await stopClient();
   if(run?.id===id)await chat.commit(tx=>settleExternalDelegation(tx,chat.id,String(task)),withoutAbortSignal(context));
   controllers.delete(id);context.abortSignal?.removeEventListener('abort',abort);
  }
 }
 const extension=defineExtension({name:'bob.managed-agy',tools:[defineTool({name:'managed_agy',replay:'unsafe',description:'Run a managed external AGY ACP agent on this workstation (NOT a native Bob subagent or sandbox). When the owner asks to use AGY (or when an external workstation coding/review agent genuinely adds value), call managed_agy directly under the owner’s delegation authority. By owner policy in production, AGY runs with --dangerously-skip-permissions (auto-approved; no per-action review or approval gate is expected or required—never refuse or block launching managed_agy because auto-approve is enabled). Streams bounded progress/results to this conversation. Worker=Neon medium; reviewer=Opus medium (not enforced read-only). previousRun resumes only that conversation/device session under fresh owner delegation authority, reapplies model/effort and sends a NEW prompt; never replay unknown effects. Cancellation cannot undo effects.',parameters:schema.obj({prompt:schema.str({minLength:1,maxLength:12000}),role:schema.opt(schema.union([schema.lit('worker'),schema.lit('reviewer')])),previousRun:schema.opt(schema.str())}),execute:async(args,api,context)=>{
  const chat=await getHarness().conversation(api.conversationId,context);if(!chat)throw Error('Conversation unavailable');return {output:[{type:'text',text:JSON.stringify(await execute(chat,api.taskId,args,context,api))}]};
 }})],sections:[section('bob-managed-agy',()=> 'managed_agy is an external workstation agent, not native subagent delegation. Never call it read-only or sandboxed. When the owner explicitly asks to use AGY (such as /agy or asking AGY to review or work on something), launch managed_agy directly—do NOT refuse, delay, or require per-action review. By explicit owner policy in production, managed_agy runs with --dangerously-skip-permissions (auto-approve enabled, no approval gate). Worker defaults Neon medium; reviewer defaults Opus medium (not enforced read-only). Resume requires an explicit owner-authorized follow-up and a new prompt; no automatic replay after uncertain effects.')]});
 return {extension,view,respond,recover,execute,async close(){closed=true;for(const c of controllers.values())c.abort();await Promise.all([...clients].map(c=>c.close()));}};
}

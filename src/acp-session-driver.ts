import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {AcpStdio,offeredOptions,verifyPromptResult,type AcpMessage} from './acp-stdio.js';
import {AcpActivityLog} from './acp-activity-log.js';
import {
 ACP_IDLE_TURN_TIMEOUT_MS,
 ACP_MCP_LIST_LIMIT_MS,
 ACP_PROBE_INIT_TIMEOUT_MS,
 ACP_PROBE_MAX_MODELS,
 ACP_PROBE_MODEL_STEP_TIMEOUT_MS,
 ACP_PROBE_SESSION_TIMEOUT_MS,
 ACP_PROBE_SWEEP_BUDGET_MS,
 ACP_SETUP_TIMEOUT_MS,
 ACP_TURN_TIMEOUT_MS,
 type AcpRuntimePolicy,
 sessionOriginFor,
} from './acp-runtime-policy.js';
import type {RuntimeActivityStep,RuntimePlan,RuntimeRunState,RuntimeRunStatus,RuntimeSessionOrigin} from './chat-runtime-contracts.js';
import type {RuntimeModelCatalog,RuntimeModelOption,RuntimeThinkingOption} from './chat-runtime.js';
import type {LocalMcpTools} from './local-mcp-bridge.js';
import type {WarmAcpHandlers,WarmAcpSession} from './acp-warm-pool.js';
import type {ConversationId} from '@earendil-works/pi-durable';

/** A dropped or malformed ACP pipe. Distinct from an owner cancel. */
export class AcpProtocolError extends Error{}

export type AcpMailbox={
 servers():{type:'http';name:string;url:string;headers:[{name:'Authorization';value:string}]}[];
 listedWithin(since:number,limit:number):boolean;
 waitForList(since:number,limit:number,signal:AbortSignal):Promise<void>;
 dropped(since:number,limit:number):boolean;
 renew():void;
 hasActiveCalls?():boolean;
 suspend?():void;
 rebind?(extra:LocalMcpTools,drain?:()=>Promise<void>):void;
 close():void;
 drain():Promise<void>;
};

export type AcpPromptBlock={type:'text';text:string}|{type:'image';mimeType:string;data:string};

export type AcpSessionSuccess={
 stopReason:string;
 status:RuntimeRunStatus;
 finalText:string;
 redactedOutput:string;
 steps:RuntimeActivityStep[];
 plan?:RuntimePlan;
 context?:AcpActivityLog['context'];
 sessionOrigin?:RuntimeSessionOrigin;
 rolloverReason?:string;
 nativeCompaction?:RuntimeRunState['nativeCompaction'];
 sessionId:string;
 resumed:boolean;
 appliedModelId?:string;
 appliedThinkingLevel?:string;
};

type Redact=(text:string)=>{text:string;redacted:boolean};
type ParsedSelectEntry={value:string;name:string;description?:string};
type ParsedSelectConfig={id:string;category?:string;currentValue?:string;options:ParsedSelectEntry[]};
const THINKING_DISPLAY_LABELS:Record<string,string>={
 off:'Off',auto:'Auto',none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Maximum',
};

function flattenSelectEntries(raw:unknown):ParsedSelectEntry[]{
 if(!Array.isArray(raw))return [];
 const out:ParsedSelectEntry[]=[];
 const seen=new Set<string>();
 const pushEntry=(item:any)=>{
  if(!item||typeof item!=='object')return;
  if(typeof item.value!=='string'||!item.value||item.value.length>256)return;
  if(seen.has(item.value))return;
  seen.add(item.value);
  const name=typeof item.name==='string'&&item.name.trim()?item.name.trim():item.value;
  const description=typeof item.description==='string'&&item.description.trim()?item.description.trim():undefined;
  out.push({value:item.value,name,...(description?{description}:{})});
 };
 for(const item of raw){
  if(item&&typeof item==='object'&&Array.isArray((item as any).options)){
   for(const nested of (item as any).options)pushEntry(nested);
  }else pushEntry(item);
 }
 return out;
}

export function findConfigOption(configOptions:unknown,kind:'model'|'thinking'):ParsedSelectConfig|undefined{
 if(!Array.isArray(configOptions))return undefined;
 const match=(o:any)=>{
  if(!o||typeof o!=='object'||o.type!=='select'||typeof o.id!=='string'||!o.id)return false;
  if(kind==='model')return o.category==='model'||o.id==='model';
  return o.category==='thought_level'||o.category==='reasoning_effort'||o.id==='thought_level'||o.id==='thinking';
 };
 const found=configOptions.find(match);
 if(!found)return undefined;
 return {
  id:found.id,
  category:typeof found.category==='string'?found.category:undefined,
  currentValue:typeof found.currentValue==='string'&&found.currentValue?found.currentValue:undefined,
  options:flattenSelectEntries(found.options),
 };
}

function formatThinkingLabel(value:string,name?:string):string{
 const trimmed=name?.trim();
 if(trimmed&&trimmed.toLowerCase()!==value.toLowerCase())return trimmed;
 return THINKING_DISPLAY_LABELS[value.toLowerCase()]??trimmed??value;
}

function toThinkingOptions(option:ParsedSelectConfig|undefined):{thinkingLevels:RuntimeThinkingOption[];defaultThinkingLevel?:string}{
 if(!option||!option.options.length)return {thinkingLevels:[]};
 const thinkingLevels=option.options.map(entry=>({value:entry.value,label:formatThinkingLabel(entry.value,entry.name)}));
 const defaultThinkingLevel=option.currentValue&&thinkingLevels.some(level=>level.value===option.currentValue)?option.currentValue:thinkingLevels[0]?.value;
 return {thinkingLevels,...(defaultThinkingLevel?{defaultThinkingLevel}:{})};
}

function verifyConfigOption(configOptions:unknown,kind:'model'|'thinking',expectedValue:string):boolean{
 const option=findConfigOption(configOptions,kind);
 if(!option)return false;
 return option.currentValue===expectedValue&&option.options.some(entry=>entry.value===expectedValue);
}

export async function probeAcpCatalog(input:{
 policy:AcpRuntimePolicy;
 executable?:string;
 transport?:(cwd:string,receive:(message:AcpMessage)=>void,onDeath:(error:Error)=>void)=>AcpStdio;
 track:(client:AcpStdio)=>void;
 untrack:(client:AcpStdio)=>void;
}):Promise<RuntimeModelCatalog>{
 const runtime=input.policy.id;
 const probeDir=await mkdtemp(join(tmpdir(),`bob-acp-probe-${runtime}-`));
 let client:AcpStdio|undefined;
 let sessionId:string|undefined;
 let canCloseSession=false;
 let deathError:Error|undefined;
 let closing=false;
 try{
  const receive=(message:AcpMessage)=>{
   if(message.method==='session/request_permission'&&message.id!==undefined){
    try{client?.reply(message.id,{outcome:{outcome:'cancelled'}});}catch{}
    return;
   }
   if(message.method&&message.id!==undefined){
    try{client?.unsupported(message.id);}catch{}
   }
  };
  const onDeath=(error:Error)=>{if(!closing)deathError=error;};
  client=input.transport
   ?input.transport(probeDir,receive,onDeath)
   :new AcpStdio(probeDir,receive,onDeath,input.executable!,[...input.policy.probeArgs]);
  input.track(client);
  const init=await client.rpc('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'bob-chat-runtime-probe',version:'1'}},ACP_PROBE_INIT_TIMEOUT_MS);
  if(deathError)throw deathError;
  if(init?.protocolVersion!==1)throw Error(`Unsupported ${input.policy.name} ACP protocol version`);
  canCloseSession=!!init.agentCapabilities?.sessionCapabilities?.close;
  const created=await client.rpc('session/new',{cwd:probeDir,mcpServers:[]},ACP_PROBE_SESSION_TIMEOUT_MS);
  if(deathError)throw deathError;
  sessionId=typeof created?.sessionId==='string'&&created.sessionId?created.sessionId:undefined;
  const modelOpt=findConfigOption(created?.configOptions,'model');
  const initialThinkingOpt=findConfigOption(created?.configOptions,'thinking');
  const initialThinking=toThinkingOptions(initialThinkingOpt);
  const models:RuntimeModelOption[]=[];
  let thinkingConfigId=initialThinkingOpt?.id;
  if(modelOpt&&modelOpt.options.length){
   const sweepDeadline=Date.now()+ACP_PROBE_SWEEP_BUDGET_MS;
   for(const entry of modelOpt.options.slice(0,ACP_PROBE_MAX_MODELS)){
    if(entry.value===modelOpt.currentValue){
     models.push({id:entry.value,name:entry.name,...(entry.description?{description:entry.description}:{}),...initialThinking});
     continue;
    }
    let probedThinking:{thinkingLevels:RuntimeThinkingOption[];defaultThinkingLevel?:string}={thinkingLevels:[]};
    const remaining=sweepDeadline-Date.now();
    if(sessionId&&remaining>150&&!deathError){
     try{
      const updated=await client.rpc('session/set_config_option',{sessionId,configId:modelOpt.id,value:entry.value},Math.min(ACP_PROBE_MODEL_STEP_TIMEOUT_MS,remaining));
      const effortOpt=findConfigOption(updated?.configOptions,'thinking');
      if(effortOpt&&!thinkingConfigId)thinkingConfigId=effortOpt.id;
      probedThinking=toThinkingOptions(effortOpt);
     }catch{/* Leave unsupported/unprobed thinking options empty rather than faking levels. */}
    }
    models.push({id:entry.value,name:entry.name,...(entry.description?{description:entry.description}:{}),...probedThinking});
   }
   return {runtime,...(modelOpt.currentValue?{defaultModelId:modelOpt.currentValue}:{}),...(initialThinking.defaultThinkingLevel?{defaultThinkingLevel:initialThinking.defaultThinkingLevel}:{}),modelConfigId:modelOpt.id,...(thinkingConfigId?{thinkingConfigId}:{}),models};
  }
  const rawModels=Array.isArray(created?.models?.availableModels)?created.models.availableModels:[];
  const seen=new Set<string>();
  for(const item of rawModels){
   const id=typeof item?.modelId==='string'?item.modelId:typeof item?.id==='string'?item.id:'';
   if(!id||id.length>256||seen.has(id))continue;
   seen.add(id);
   const name=typeof item?.name==='string'&&item.name.trim()?item.name.trim():id;
   models.push({id,name,thinkingLevels:[]});
  }
  const fallbackDefault=typeof created?.models?.currentModelId==='string'&&created.models.currentModelId?created.models.currentModelId:undefined;
  return {runtime,...(fallbackDefault?{defaultModelId:fallbackDefault}:{}),models};
 }finally{
  closing=true;
  if(client){
   if(sessionId&&canCloseSession)await client.rpc('session/close',{sessionId},1000).catch(()=>{});
   await client.close().catch(()=>{});
   input.untrack(client);
  }
  await rm(probeDir,{recursive:true,force:true}).catch(()=>{});
 }
}

const SAFE_SESSION_ID=/^[A-Za-z0-9._-]+$/;
const MAX_TRANSCRIPT_SCAN_BYTES=16*1024*1024;
const SUBAGENT_TRANSCRIPT_URI=/file:\/\/\/[^\s"'\\]+\/\.system_generated\/logs\/transcript\.jsonl/g;

/**
 * AGY does not emit parent ACP `session/update` frames while waiting for native
 * `invoke_subagent` helpers. Before firing the idle timeout, check whether the
 * parent session transcript or any subagent transcript referenced in it was
 * modified within the idle window.
 */
export async function hasRecentAgySubagentActivity(
 sessionId:string,
 windowMs:number,
 brainRoot=join(homedir(),'.gemini','antigravity-cli','brain'),
 now=Date.now(),
):Promise<boolean>{
 if(!SAFE_SESSION_ID.test(sessionId)||windowMs<=0)return false;
 const root=resolve(brainRoot);
 const cutoff=now-windowMs;
 const parentPath=join(root,sessionId,'.system_generated','logs','transcript.jsonl');
 let parentStat;
 try{parentStat=await stat(parentPath);}catch{return false;}
 if(parentStat.mtimeMs>=cutoff)return true;
 if(parentStat.size<=0||parentStat.size>MAX_TRANSCRIPT_SCAN_BYTES)return false;
 let raw:string;
 try{raw=await readFile(parentPath,'utf8');}catch{return false;}
 const subagentPaths=new Set<string>();
 for(const match of raw.matchAll(SUBAGENT_TRANSCRIPT_URI)){
  try{
   const resolved=resolve(fileURLToPath(match[0]));
   if(resolved!==parentPath&&resolved.startsWith(root+sep))subagentPaths.add(resolved);
  }catch{}
 }
 for(const subPath of subagentPaths){
  try{
   const subStat=await stat(subPath);
   if(subStat.mtimeMs>=cutoff)return true;
  }catch{}
 }
 return false;
}

export async function driveAcpSession(input:{
 chatId?:ConversationId;
 policy:AcpRuntimePolicy;
 cwd:string;
 executable?:string;
 signal:AbortSignal;
 abort:()=>void;
 log:AcpActivityLog;
 redact:Redact;
 savedSession?:{sessionId:string};
 choice?:{modelId?:string;thinkingLevel?:string};
 rolloverReason?:string;
 warmSession?:WarmAcpSession;
 rebindMailbox?:(client:AcpStdio,mailbox:AcpMailbox)=>Promise<AcpMailbox>;
 parkWarm?:(session:WarmAcpSession)=>boolean;
 transport?:(receive:(message:AcpMessage)=>void,onDeath:(error:Error)=>void)=>AcpStdio;
 track:(client:AcpStdio)=>void;
 untrack:(client:AcpStdio)=>void;
 check:()=>void;
 attachMailbox:(client:AcpStdio)=>Promise<AcpMailbox|undefined>;
 preparePrompt:(info:{resumed:boolean;images:boolean})=>Promise<{handoff?:string;blocks:AcpPromptBlock[]}>;
 bindPrompt:(active:()=>boolean)=>void;
 promptActive:()=>boolean;
}):Promise<AcpSessionSuccess>{
 const {policy,log}=input;
 let client:AcpStdio|undefined;
 let mailbox:AcpMailbox|undefined;
 let sessionId:string|undefined;
 let stopping=false;
 let keepWarm=false;
 let warmAdopted=false;
 let stopOnce:Promise<void>|undefined;
 let protocolError:AcpProtocolError|undefined;
 let clientDead=false;
 let setHandlers:((handlers:WarmAcpHandlers)=>void)|undefined;
 let deadCheck:(()=>boolean) = ()=>clientDead;
 const abortTurn=()=>{try{input.abort();}catch{/* Already aborted. */}};
 const stopClient=()=>{
  stopping=true;
  return stopOnce??=(async()=>{
   mailbox?.close();
   if(!client)return;
   try{if(sessionId&&!deadCheck())client.notify('session/cancel',{sessionId});}catch{}
   await delay(100);
   await client.close();
   input.untrack(client);
  })();
 };
 const onAbort=()=>{if(!keepWarm)void stopClient();};
 const receive=(message:AcpMessage)=>{
  if(input.signal.aborted)return;
  try{
   if(message.method==='session/request_permission'&&message.id!==undefined){
    if(!log.prompting||log.promptDone||message.params?.sessionId!==sessionId)throw Error('Unexpected ACP permission request');
    input.check();
    const choices=offeredOptions(message.params.options);
    const allow=choices.find(option=>option.kind==='allow_once')??choices.find(option=>option.kind==='allow_always');
    if(!allow){client?.reply(message.id,{outcome:{outcome:'cancelled'}});return;}
    client?.reply(message.id,{outcome:{outcome:'selected',optionId:allow.optionId}});
    log.progress='Working…';
    log.note();
    return;
   }
   if(policy.nativeCompaction&&(message.method==='_omp/compaction/start'||message.method==='_omp/compaction/end')){
    if(message.id!==undefined||!log.prompting||log.promptDone||message.params?.sessionId!==sessionId)return;
    if(message.method==='_omp/compaction/start')log.setCompaction('started');
    else if(message.params?.aborted===true||message.params?.willRetry===true||message.params?.skipped||message.params?.errorMessage)log.setCompaction('not-completed');
    else log.setCompaction('finished');
    return;
   }
   if(message.method==='session/update'){
    if(message.params?.sessionId!==sessionId||!log.prompting||log.promptDone)return;
    log.ingest(message.params.update,sessionId!,policy.id);
    return;
   }
   if(message.method&&message.id!==undefined)client?.unsupported(message.id);
  }catch(error){
   protocolError=error instanceof AcpProtocolError?error:new AcpProtocolError(error instanceof Error?error.message:'ACP protocol failure');
   abortTurn();
  }
 };
 const onDeath=(error:Error)=>{
  clientDead=true;
  if(!stopping){
   protocolError=new AcpProtocolError(error.message);
   abortTurn();
  }
 };
 const guard=()=>{
  if(protocolError)throw protocolError;
  input.check();
 };
 try{
  input.check();
  let resumed=false;
  let supportsImages=false;
  let sessionConfigOptions:unknown;
  let sessionModels:any;
  let applied:{modelId?:string;thinkingLevel?:string;sessionConfigOptions?:unknown;sessionModels?:any};
  input.signal.addEventListener('abort',onAbort,{once:true});
  if(input.warmSession&&!input.warmSession.dead()){
   const warm=input.warmSession;
   warmAdopted=true;
   client=warm.client;
   mailbox=warm.mailbox;
   sessionId=warm.sessionId;
   supportsImages=warm.supportsImages;
   sessionConfigOptions=warm.sessionConfigOptions;
   sessionModels=warm.sessionModels;
   setHandlers=warm.setHandlers;
   deadCheck=warm.dead;
   resumed=true;
   warm.setHandlers({receive,onDeath});
   if(mailbox&&input.rebindMailbox){
    mailbox=await input.rebindMailbox(client,mailbox);
    guard();
   }
   const needsChoice=(input.choice?.modelId&&input.choice.modelId!==warm.appliedModelId)||(input.choice?.thinkingLevel&&input.choice.thinkingLevel!==warm.appliedThinkingLevel);
   if(needsChoice){
    applied=await applyChoice(client,policy,sessionId,sessionConfigOptions,sessionModels,input.choice,true,guard);
    sessionConfigOptions=applied.sessionConfigOptions;
    sessionModels=applied.sessionModels;
   }else{
    applied={modelId:warm.appliedModelId,thinkingLevel:warm.appliedThinkingLevel,sessionConfigOptions,sessionModels};
   }
  }else{
   if(input.warmSession)void input.warmSession.close().catch(()=>{});
   let activeHandlers:WarmAcpHandlers={receive,onDeath};
   setHandlers=handlers=>{activeHandlers=handlers;};
   const dispatchReceive=(message:AcpMessage)=>activeHandlers.receive(message);
   const dispatchDeath=(error:Error)=>{clientDead=true;activeHandlers.onDeath(error);};
   client=input.transport
    ?input.transport(dispatchReceive,dispatchDeath)
    :new AcpStdio(input.cwd,dispatchReceive,dispatchDeath,input.executable!,[...policy.launchArgs]);
   input.track(client);
   log.progress='Connecting…';
   await log.flushNow();
   const init=await client.rpc('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'bob-chat-runtime',version:'1'}},ACP_SETUP_TIMEOUT_MS);
   guard();
   if(init?.protocolVersion!==1)throw new AcpProtocolError(`Unsupported ${policy.name} ACP protocol version`);
   supportsImages=init.agentCapabilities?.promptCapabilities?.image===true;
   mailbox=await input.attachMailbox(client);
   guard();
   const canResume=!!init.agentCapabilities?.sessionCapabilities?.resume;
   const canLoad=!!init.agentCapabilities?.loadSession;
   if(!input.rolloverReason&&input.savedSession&&(canResume||canLoad)){
    try{
     const method=canResume?'session/resume':'session/load';
     const attachingAt=Date.now();
     const loaded=await client.rpc(method,{sessionId:input.savedSession.sessionId,cwd:input.cwd,mcpServers:mailbox?.servers()??[]},ACP_SETUP_TIMEOUT_MS);
     guard();
     const loadedId=typeof loaded?.sessionId==='string'?loaded.sessionId:input.savedSession.sessionId;
     if(loadedId===input.savedSession.sessionId&&policy.resumeRequiresMailboxList&&mailbox){
      if(!mailbox.listedWithin(attachingAt,ACP_MCP_LIST_LIMIT_MS)){
       await mailbox.waitForList(attachingAt,ACP_MCP_LIST_LIMIT_MS,input.signal);
       guard();
       if(mailbox.dropped(attachingAt,ACP_MCP_LIST_LIMIT_MS))throw Error('AGY did not reattach the Bob mailbox');
      }
     }
     if(loadedId===input.savedSession.sessionId){
      sessionId=input.savedSession.sessionId;
      sessionConfigOptions=loaded?.configOptions;
      sessionModels=loaded?.models;
      resumed=true;
     }
    }catch{
     guard();
     mailbox?.renew();
    }
   }
   if(!resumed){
    const created=await client.rpc('session/new',{cwd:input.cwd,mcpServers:mailbox?.servers()??[]},ACP_SETUP_TIMEOUT_MS);
    guard();
    const createdId=created?.sessionId;
    if(typeof createdId!=='string'||!createdId||createdId.length>256||input.redact(createdId).redacted){
     throw new AcpProtocolError(`Invalid ${policy.name} session identifier`);
    }
    sessionId=createdId;
    sessionConfigOptions=created?.configOptions;
    sessionModels=created?.models;
   }
   applied=await applyChoice(client,policy,sessionId!,sessionConfigOptions,sessionModels,input.choice,resumed,guard);
   sessionConfigOptions=applied.sessionConfigOptions;
   sessionModels=applied.sessionModels;
  }
  log.contextModelId=applied.modelId;
  const prepared=await input.preparePrompt({resumed,images:supportsImages});
  log.sessionOrigin=sessionOriginFor(resumed,prepared.handoff);
  await log.flushNow();
  log.progress='Thinking…';
  await log.flushNow();
  guard();
  log.beginPrompt();
  input.bindPrompt(()=>log.prompting&&!log.promptDone&&input.promptActive());
  const rawResult=await client.rpc('session/prompt',{sessionId,prompt:prepared.blocks},ACP_TURN_TIMEOUT_MS,()=>log.finishPrompt(),{
   idleTimeoutMs:ACP_IDLE_TURN_TIMEOUT_MS,
   isActive:async()=>{
    if(log.hasRunningTool()||mailbox?.hasActiveCalls?.())return true;
    if(policy.id==='agy'&&sessionId)return hasRecentAgySubagentActivity(sessionId,ACP_IDLE_TURN_TIMEOUT_MS);
    return false;
   },
  });
  guard();
  const result=verifyPromptResult(rawResult);
  const redactedOutput=result.stopReason==='cancelled'?'':log.redactedOutput();
  const cancelled=result.stopReason==='cancelled';
  const partial=result.stopReason==='max_tokens'||result.stopReason==='max_turn_requests';
  const refused=result.stopReason==='refusal';
  const status:RuntimeRunStatus=cancelled?'cancelled':partial?'partial':refused?'refused':'completed';
  const canPark=status==='completed'&&!!input.parkWarm&&input.chatId!==undefined&&!!client&&!!sessionId&&!!setHandlers&&!protocolError&&!input.signal.aborted&&!deadCheck();
  if(canPark){
   mailbox?.suspend?.();
   await mailbox?.drain();
   guard();
   const warmClient=client!;
   const warmMailbox=mailbox;
   const warmSessionId=sessionId!;
   const warmClose=async()=>{
    warmMailbox?.close();
    await warmClient.close().catch(()=>{});
    input.untrack(warmClient);
   };
   keepWarm=input.parkWarm!({
    chatId:input.chatId!,
    runtime:policy.id,
    cwd:input.cwd,
    sessionId:warmSessionId,
    client:warmClient,
    mailbox:warmMailbox,
    supportsImages,
    sessionConfigOptions,
    sessionModels,
    appliedModelId:applied.modelId,
    appliedThinkingLevel:applied.thinkingLevel,
    setHandlers:setHandlers!,
    dead:deadCheck,
    close:warmClose,
   });
  }
  if(!keepWarm){
   mailbox?.close();
   await mailbox?.drain();
   guard();
  }
  const finalText=partial||refused?redactedOutput:redactedOutput||(cancelled?`${policy.name} turn was cancelled.`:`${policy.name} completed without text output.`);
  return {
   stopReason:result.stopReason,status,finalText,redactedOutput,steps:log.settledActivity(status),plan:log.plan,context:log.context,
   sessionOrigin:log.sessionOrigin,rolloverReason:log.rolloverReason,nativeCompaction:log.nativeCompaction,sessionId:sessionId!,resumed,
   appliedModelId:applied.modelId,appliedThinkingLevel:applied.thinkingLevel,
  };
 }catch(error){
  if(protocolError)throw protocolError;
  throw error;
 }finally{
  input.signal.removeEventListener('abort',onAbort);
  // Settlement belongs to the host and must not wait for process-group teardown.
  log.stopPublishing();
  if(input.warmSession&&!warmAdopted)void input.warmSession.close().catch(()=>{});
  if(!keepWarm)void stopClient().catch(()=>{});
 }
}

async function applyChoice(client:AcpStdio,policy:AcpRuntimePolicy,sessionId:string,sessionConfigOptions:unknown,sessionModels:any,choice:{modelId?:string;thinkingLevel?:string}|undefined,resumed:boolean,guard:()=>void){
 if(choice?.modelId||choice?.thinkingLevel){
  if(choice.modelId){
   const modelOpt=findConfigOption(sessionConfigOptions,'model');
   if(modelOpt){
    if(modelOpt.currentValue!==choice.modelId){
     const updated=await client.rpc('session/set_config_option',{sessionId,configId:modelOpt.id,value:choice.modelId},ACP_SETUP_TIMEOUT_MS);
     guard();
     sessionConfigOptions=updated?.configOptions??sessionConfigOptions;
    }
    if(!verifyConfigOption(sessionConfigOptions,'model',choice.modelId))throw new AcpProtocolError(`${policy.name} did not confirm requested model "${choice.modelId}"`);
   }else if(resumed){
    const updated=await client.rpc('session/set_config_option',{sessionId,configId:'model',value:choice.modelId},ACP_SETUP_TIMEOUT_MS);
    guard();
    sessionConfigOptions=updated?.configOptions??sessionConfigOptions;
    if(!verifyConfigOption(sessionConfigOptions,'model',choice.modelId))throw new AcpProtocolError(`${policy.name} did not confirm requested model "${choice.modelId}"`);
   }else if(Array.isArray(sessionModels?.availableModels)){
    if(!sessionModels.availableModels.some((model:any)=>(model?.modelId??model?.id)===choice.modelId))throw new AcpProtocolError(`${policy.name} does not offer model "${choice.modelId}"`);
    if(sessionModels.currentModelId!==choice.modelId){
     await client.rpc('session/set_model',{sessionId,modelId:choice.modelId},ACP_SETUP_TIMEOUT_MS);
     guard();
     sessionModels={...sessionModels,currentModelId:choice.modelId};
    }
   }else throw new AcpProtocolError(`${policy.name} did not expose model configuration for "${choice.modelId}"`);
  }
  if(choice.thinkingLevel){
   const effortOpt=findConfigOption(sessionConfigOptions,'thinking');
   if(effortOpt){
    if(!effortOpt.options.some(option=>option.value===choice.thinkingLevel))throw new AcpProtocolError(`${policy.name} model does not support thinking effort "${choice.thinkingLevel}"`);
    if(effortOpt.currentValue!==choice.thinkingLevel){
     const updated=await client.rpc('session/set_config_option',{sessionId,configId:effortOpt.id,value:choice.thinkingLevel},ACP_SETUP_TIMEOUT_MS);
     guard();
     sessionConfigOptions=updated?.configOptions??sessionConfigOptions;
    }
   }else if(resumed){
    const updated=await client.rpc('session/set_config_option',{sessionId,configId:policy.resumedThinkingConfigId,value:choice.thinkingLevel},ACP_SETUP_TIMEOUT_MS);
    guard();
    sessionConfigOptions=updated?.configOptions??sessionConfigOptions;
   }else throw new AcpProtocolError(`${policy.name} model does not support thinking effort "${choice.thinkingLevel}"`);
  }
  if(choice.modelId&&Array.isArray(sessionConfigOptions)&&!verifyConfigOption(sessionConfigOptions,'model',choice.modelId)){
   throw new AcpProtocolError(`${policy.name} active model did not match requested "${choice.modelId}" before prompt`);
  }
  if(choice.thinkingLevel&&!verifyConfigOption(sessionConfigOptions,'thinking',choice.thinkingLevel)){
   throw new AcpProtocolError(`${policy.name} active thinking effort did not match requested "${choice.thinkingLevel}" before prompt`);
  }
 }
 const modelId=choice?.modelId??findConfigOption(sessionConfigOptions,'model')?.currentValue??(typeof sessionModels?.currentModelId==='string'?sessionModels.currentModelId:undefined);
 const thinkingLevel=choice?.thinkingLevel??findConfigOption(sessionConfigOptions,'thinking')?.currentValue;
 return {modelId,thinkingLevel,sessionConfigOptions,sessionModels};
}

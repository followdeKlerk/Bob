import {replyAssociation,type ReplyEntry} from './chat-replies';
import {liveStatuses} from './live-status';
import {replyText} from './reply-text';
import {toolPresentation,toolResultPreview,toolText} from './tool-presentation';
import type {LinkedResult} from './tool-results';
import type {RuntimeRunState} from '../../src/chat-runtime-contracts';

export type TurnStep={id:string;kind:'update'|'tool'|'agent'|'reasoning';text:string;subtitle?:string;detail?:string;status?:'running'|'completed'|'failed'|'waiting'|'cancelled'|'unknown';at?:number};
export type TurnActivity={id:string;taskId?:number;steps:TurnStep[];running:boolean;startedAt?:number;endedAt?:number;label?:string;partial?:boolean};
export const isStatusStep=(step:TurnStep):boolean=>/:status:(?:generation|compaction|run)$/.test(step.id);
export function actionStepCount(steps:readonly TurnStep[]):number{
 let count=0;
 for(const step of steps)if(!isStatusStep(step)&&step.kind!=='reasoning')count++;
 return count;
}
function failureLabel(reason:unknown):string{
 if(reason==='aborted'||reason==='reset')return 'Stopped';
 if(reason==='model_error'||reason==='faulted'||reason==='no_model')return 'Failed';
 return 'Run ended';
}
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const object=(v:any):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const time=(v:unknown):number|undefined=>typeof v==='number'&&Number.isFinite(v)&&v>0?v:typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)>0?Date.parse(v):undefined;
// Same timestamp precedence as transcript-layout, without importing React Native.
function timestamp(e:ReplyEntry):number|undefined{
 const r=e as ReplyEntry&{createdAt?:unknown;timestamp?:unknown;at?:unknown};
 return [r.createdAt,r.timestamp,r.at,(r.model?.[0] as any)?.timestamp].map(time).find(v=>v!==undefined);
}
const secretPattern=/(?:api[_ -]?key|password|authorization|access[_ -]?token|secret)["']?\s*[:=]|\bBearer\s|-----BEGIN .*PRIVATE KEY/i;
/** Only public text blocks, never serialized calls or credential-bearing text. */
function publicText(value:unknown):string|undefined{
 const text=replyText(value).trim();
 if(!text||/<\/?(?:think|thinking|analysis|reasoning|tool_call|tool_result)\b/i.test(text)||secretPattern.test(text))return undefined;
 return text.length>600?text.slice(0,600)+'…':text;
}
function safeExcerpt(value:string|undefined,max=160):string|undefined{
 const trimmed=value?.replace(/\s+/g,' ').trim();
 if(!trimmed||secretPattern.test(trimmed))return undefined;
 return trimmed.length>max?trimmed.slice(0,max)+'…':trimmed;
}
function safeDetail(value:string|undefined,max=2400):string|undefined{
 const trimmed=value?.trim();
 if(!trimmed||secretPattern.test(trimmed))return undefined;
 return trimmed.length>max?trimmed.slice(0,max)+'\n…':trimmed;
}
function formatToolStep(name:unknown,args:unknown,result?:LinkedResult,slot?:any):{text:string;subtitle?:string;detail?:string}{
 const rawName=typeof name==='string'&&name.trim()?name:'Tool';
 const serializedArgs=args!==undefined?typeof args==='string'?args:JSON.stringify(args):'';
 const presented=serializedArgs?toolPresentation(rawName,serializedArgs):{title:action(name)};
 const title=presented.title&&presented.title!=='Tool output'&&presented.title!=='Tool result'?presented.title:action(name);
 const subtitle=safeExcerpt(presented.command??presented.detail,120);
 const detailParts:string[]=[];
 if(presented.command){
  const cmd=safeDetail(presented.command,1200);
  if(cmd)detailParts.push(presented.detail?`${presented.detail}\n$ ${cmd}`:`$ ${cmd}`);
 }else if(serializedArgs&&serializedArgs!=='{}'){
  const prettyArgs=safeDetail(typeof args==='string'?args:JSON.stringify(args,null,2),1200);
  if(prettyArgs)detailParts.push(prettyArgs);
 }
 const rawOutput=result?.content!==undefined?toolText(result.content):typeof slot?.output==='string'?slot.output:undefined;
 const outputPreview=rawOutput?safeDetail(toolResultPreview(rawOutput,result?.isError===true)??rawOutput,1200):undefined;
 if(outputPreview)detailParts.push(outputPreview);
 return {text:title,subtitle,detail:detailParts.length?detailParts.join('\n\n'):undefined};
}
const labels:Record<string,string>={read:'Read file',write:'Write file',edit:'Edit file',bash:'Run command',codemode:'Run tool script',parallel:'Run tools',web_search:'Search the web',browser:'Use browser',send_file:'Attach file',render_visual:'Create visual',skills_list:'Find skills',skill_view:'Read skill',peer:'Contact agent',subagent:'Delegate work',self_update:'Manage update',phone_location:'Check phone location',request_diagnostics:'Request diagnostics',notes:'Manage notes',todos:'Update task list'};
function action(name:unknown):string{
 if(typeof name!=='string')return 'Use tool';
 // Unknown names may themselves contain arbitrary model/provider text. Do not echo them.
 return labels[name.replace(/^(?:functions|multi_tool_use)\./,'')]??'Use tool';
}
function state(status:unknown,error=false,active=false):TurnStep['status']{
 if(status==='cancelled'||status==='aborted')return 'cancelled';
 if(error||status==='failed'||status==='error')return 'failed';
 if(status==='done'||status==='ok'||status==='completed')return 'completed';
 if(status==='waiting'||status==='sleeping'||status==='pending')return active?'waiting':'unknown';
 return status==='running'&&active?'running':'unknown';
}
function finalText(e:ReplyEntry):boolean{
 return e.kind==='pi.assistant'&&!!e.model?.some(m=>m.role==='assistant'&&!['error','aborted'].includes(m.stopReason??'')&&!!replyText(m.content).trim()&&!(Array.isArray(m.content)&&m.content.some(b=>b?.type==='toolCall')));
}
type Group={first?:number;answer?:ReplyEntry;task?:number;native:boolean;entries:ReplyEntry[]};

export type RuntimeActivitySource=Pick<RuntimeRunState,'id'|'status'|'startedAt'|'activity'|'progress'>;
function runtimeTurn(id:string,source:Pick<RuntimeActivitySource,'startedAt'|'activity'|'status'>,endedAt?:number,progress?:string):TurnActivity{
 const running=source.status==='running';
 const steps:TurnStep[]=(source.activity??[]).map(step=>({...step,id:`acp-step:${step.id}`}));
 const label=running?(steps.length?undefined:progress)
  :source.status==='cancelled'?'Stopped':source.status==='failed'?'Failed':source.status==='interrupted'?'Interrupted':undefined;
 return {id:`turn:acp:${id}`,steps,running,startedAt:source.startedAt,endedAt,label};
}

/** Read-only, conversation-scoped projection. Pass linked.rawEntries (ascending),
 * NOT linked.entries (which removes result rows). Native settlement ranges win;
 * exact task fallback is deliberately partial and never joins adjacent turns.
 * IDs prefer run.first/mobileReply.first, surviving generation task handoffs.
 * Without first, a proven same generation task yields a stable task key.
 *
 * Live dependencies: run.{first,taskId,afterRun,yield}, runFailure.{first,taskId,
 * reason}, tools/nestedTools (slot identity/status/parent linkage/summary only),
 * generation.{retry,deferred,message.content toolCall IDs/names}, compactions
 * and compactionFailure presence/retry. Generation prose, timestamps, args,
 * outputs and reasoning are intentionally not consumed. A memoized narrow live
 * projection can therefore ignore every streamed answer/thinking token.
 * `live` also retains an explicitly failed/cancelled run (running:false); it is
 * never attached to the preceding answer. afterRun is not a still-writing answer.
 */
export function buildTurnActivities(entries:readonly ReplyEntry[],results:ReadonlyMap<string,LinkedResult>,live?:any,runtime?:RuntimeActivitySource):{byAnswer:Map<number,TurnActivity>;live?:TurnActivity;ownedEntryIds:Set<number>}{
 const byAnswer=new Map<number,TurnActivity>(),groups:Group[]=[],byId=new Map(entries.map(e=>[e.id,e])),ownedEntryIds=new Set<number>();
 for(const answer of entries){
  if(answer.kind==='bob.runtime-assistant'&&object(answer.data)&&typeof answer.data.runId==='string'&&Array.isArray(answer.data.activity)&&answer.data.activity.length){
   byAnswer.set(answer.id,runtimeTurn(answer.data.runId,answer.data as unknown as RuntimeActivitySource,timestamp(answer)));
  }
  if(!finalText(answer))continue;
  const assoc=replyAssociation(answer);
  if(assoc&&assoc.answer!==answer.id)continue;
  if(answer.mobileReply!==undefined&&!assoc)continue;
  const task=positive(answer.byTaskId)?answer.byTaskId:undefined;
  groups.push({first:assoc?.first,answer,task,native:!!assoc,entries:[]});
 }
 // Reject ambiguous native intervals, even if a malformed fixture bypassed the backend.
 const valid=groups.filter(g=>!g.native||!groups.some(other=>other!==g&&other.native&&g.first!<=other.answer!.id&&other.first!<=g.answer!.id));
 for(const e of entries){
  const assoc=replyAssociation(e);
  for(const g of valid){
   if(g.native){
    if(e.id<g.first!||e.id>g.answer!.id)continue;
    if(e.mobileReply!==undefined&&(!assoc||assoc.first!==g.first||assoc.answer!==g.answer!.id))continue;
   }else{
    if(!g.task||e.byTaskId!==g.task||e.id>g.answer!.id||e.mobileReply!==undefined)continue;
    // A task mapping to multiple putative answers is not reliable turn evidence.
    if(valid.filter(other=>!other.native&&other.task===g.task).length!==1)continue;
   }
   g.entries.push(e);
  }
 }
 const run=object(live?.run)?live.run:undefined,failure=!run&&object(live?.runFailure)?live.runFailure:undefined;
 const control=run??failure;
 let current:Group|undefined;
 if(control){
  const first=positive(control.first)?control.first:undefined,task=positive(control.taskId)?control.taskId:undefined;
  if(first||task){
   current={first,task,native:!!first,entries:entries.filter(e=>{
    // Completed ranges, including the answer during afterRun, belong only to history.
    if(valid.some(g=>g.entries.includes(e)))return false;
    if(e.mobileReply!==undefined)return false;
    return first?e.id>=first:e.byTaskId===task;
   })};
  }
 }
 function project(g:Group,active:boolean):TurnActivity{
  const id=g.first?`turn:first:${g.first}`:g.task?`turn:task:${g.task}`:`turn:answer:${g.answer!.id}`;
  const steps:TurnStep[]=[],seen=new Set<string>();
  const add=(s:TurnStep)=>{if(!seen.has(s.id)){seen.add(s.id);steps.push(s);}};
  const tool=(callId:string,name:unknown,at?:number,slot?:any,args?:unknown)=>{
   const result=results.get(callId);
   // Stored results take precedence, but an unfinished historical slot is unknown,
   // not magically completed because an answer or idle state exists.
   const status=state(result?.status??slot?.status,result?.isError===true,active);
   const formatted=formatToolStep(name,args??slot?.arguments,result,slot);
   add({id:`tool:${callId}`,kind:'tool',text:formatted.text,subtitle:formatted.subtitle,detail:formatted.detail,status,at});
   for(const row of result?.nested?.rows??[]){
    const nestedFmt=formatToolStep(row.name,row.args);
    const dur=typeof row.durationMs==='number'&&Number.isFinite(row.durationMs)&&row.durationMs>=0?`Duration: ${row.durationMs} ms`:undefined;
    const preview=safeDetail(row.preview,800);
    const detail=[dur,nestedFmt.detail,preview].filter(Boolean).join('\n\n')||undefined;
    add({id:`tool:${callId}:nested:${result!.nested!.source}:${row.id}`,kind:'tool',text:nestedFmt.text,subtitle:nestedFmt.subtitle,status:state(row.status,false,active),detail});
   }
  };
  for(const e of g.entries){
   const at=timestamp(e);
   if(e.kind==='bob.subagent-report'){
    const name=typeof (e.data as any)?.name==='string'?(e.data as any).name.trim():'';
    if(g.native)add({id:`agent:report:${e.id}`,kind:'agent',text:name?`Agent report · ${name}`:'Agent report received',status:'completed',at});
    continue;
   }
   if(e.kind!=='pi.assistant')continue;
   let hasToolOrThinking=false;
   for(const [index,m] of (e.model??[]).entries()){
    if(m.role!=='assistant')continue;
    if(e.id!==g.answer?.id){const text=publicText(m.content);if(text)add({id:`update:${e.id}:${index}`,kind:'update',text,status:m.stopReason==='aborted'?'cancelled':m.stopReason==='error'?'failed':'completed',at});}
    if(Array.isArray(m.content)){
     const thinking=m.content.filter((b:any)=>b?.type==='thinking'&&typeof b.thinking==='string'&&b.thinking.trim()).map((b:any)=>b.thinking.trim()).join('\n\n');
     if(thinking){
      hasToolOrThinking=true;
      const body=safeDetail(thinking,2400);
      if(body)add({id:`reasoning:${e.id}:${index}`,kind:'reasoning',text:'Reasoning',subtitle:safeExcerpt(thinking,100),detail:body,status:'completed',at});
     }
     for(const b of m.content)if(b?.type==='toolCall'&&typeof b.id==='string'&&b.id){hasToolOrThinking=true;tool(b.id,b.name,at,undefined,b.arguments);}
    }
   }
   if(hasToolOrThinking&&g.native)ownedEntryIds.add(e.id);
  }
  if(g===current&&active){
   const blocks=live?.generation?.message?.content;
   if(Array.isArray(blocks))for(const b of blocks)if(b?.type==='toolCall'&&typeof b.id==='string'&&b.id)tool(b.id,b.name,undefined,undefined,b.arguments);
   // Current-round slots are official identities, even if their generation was
   // evicted from this history window. Never associate by tool name.
   for(const slot of Array.isArray(live?.tools)?live.tools:[])if(typeof slot?.callId==='string'&&slot.callId)tool(slot.callId,slot.name,undefined,slot,slot.arguments);
   // Native parent task IDs certify nested lineage; do not infer call-ID prefixes.
   const parents=new Map<string,number>();
   for(const slot of Array.isArray(live?.tools)?live.tools:[])if(typeof slot?.callId==='string'&&positive(slot.taskId))parents.set(slot.callId,slot.taskId);
   for(const slot of Array.isArray(live?.nestedTools)?live.nestedTools:[]){
    if(!object(slot)||typeof slot.callId!=='string'||!slot.callId||!positive(slot.taskId)||!positive(slot.parentTaskId)||typeof slot.parentCallId!=='string'||parents.has(slot.callId)||parents.get(slot.parentCallId)!==slot.parentTaskId)continue;
    parents.set(slot.callId,slot.taskId);
    // LinkedResult live rows already use these IDs. Prefer native slots here so
    // waiting/sleeping and done-without-summary remain accurately represented.
    const nestedId=`tool:${slot.callId}`;
    const linked=steps.find(s=>s.id.endsWith(`:nested:live:${slot.callId}`));
    if(linked){steps.splice(steps.indexOf(linked),1);}
    const nestedFmt=formatToolStep(slot.name,slot.arguments,undefined,slot);
    add({id:nestedId,kind:'tool',text:nestedFmt.text,subtitle:nestedFmt.subtitle,detail:nestedFmt.detail,status:slot.status==='done'&&!slot.summary?'unknown':state(slot.status,slot.summary?.isError===true,true)});
   }
  }
  if(g===current){
   for(const s of liveStatuses(live))add({id:`${id}:status:${s.key}`,kind:'update',text:s.text,status:failure?(failure.reason==='aborted'||failure.reason==='reset'?'cancelled':'failed'):s.tone==='failure'?'failed':'waiting'});
  }
  const start=g.first?byId.get(g.first):undefined;
  const startedAt=start?timestamp(start):undefined,endedAt=g.answer?timestamp(g.answer):undefined;
  const partial=!g.native||!start||steps.some(s=>s.status==='unknown');
  return {id,...(g.task?{taskId:g.task}:{}),steps,running:active,startedAt,endedAt:endedAt!==undefined&&(startedAt===undefined||endedAt>=startedAt)?endedAt:undefined,partial:partial||undefined,label:failure&&g===current?failureLabel(failure.reason):undefined};
 }
 for(const g of valid)byAnswer.set(g.answer!.id,project(g,false));
 // An afterRun/yield snapshot may already have the recorded answer. Do not render
 // a second active timeline for that same turn, or move its existing summary.
 const answered=current&&valid.some(g=>(current!.first&&g.first===current!.first)||(!current!.first&&current!.task&&g.task===current!.task));
 const external=runtime?.status==='running'&&!entries.some(entry=>entry.kind==='bob.runtime-assistant'&&object(entry.data)&&entry.data.runId===runtime.id)
  ?runtimeTurn(runtime.id,runtime,undefined,runtime.progress):undefined;
 return {byAnswer,ownedEntryIds,live:external??(current&&!answered?project(current,!!run&&!run.afterRun&&!run.yield):undefined)};
}

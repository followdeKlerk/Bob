import type {ExternalRuntimeId,RuntimeActivityStep,RuntimeContextCount,RuntimePlan,RuntimeRunState,RuntimeRunStatus,RuntimeSessionOrigin} from './chat-runtime-contracts.js';

const MAX_OUTPUT_CHARS=256_000;
const MAX_ACTIVITY_STEPS=128;
const MAX_PLAN_ENTRIES=20;
const MAX_PLAN_TEXT_INPUT=4_000;
const MAX_COMMENTARY_PREVIEW_CHARS=2_400;
const PROGRESS_INTERVAL_MS=350;
const TOOL_LABEL_CHARS=480;

export const ACP_OUTPUT_CHAR_LIMIT=MAX_OUTPUT_CHARS;

export type AcpActivitySnapshot={
 progress:string;
 activity:RuntimeActivityStep[];
 plan?:RuntimePlan;
 context?:RuntimeContextCount;
 sessionOrigin?:RuntimeSessionOrigin;
 rolloverReason?:string;
 nativeCompaction?:RuntimeRunState['nativeCompaction'];
};

type Redact=(text:string)=>{text:string;redacted:boolean};

function splitsSurrogatePair(text:string,index:number):boolean{
 if(index<=0||index>=text.length)return false;
 const before=text.charCodeAt(index-1),after=text.charCodeAt(index);
 return before>=0xd800&&before<=0xdbff&&after>=0xdc00&&after<=0xdfff;
}

function clipText(text:string,limit:number):string{
 if(text.length<=limit)return text;
 const cut=Math.max(1,limit-1);
 return `${text.slice(0,splitsSurrogatePair(text,cut)?cut-1:cut)}…`;
}

/** In-memory ACP activity. Reply text stays here until a verified stopReason. */
export class AcpActivityLog{
 progress:string;
 rolloverReason?:string;
 sessionOrigin?:RuntimeSessionOrigin;
 context?:RuntimeContextCount;
 plan?:RuntimePlan;
 nativeCompaction?:RuntimeRunState['nativeCompaction'];
 contextModelId?:string;
 output='';
 outputTruncated=false;
 prompting=false;
 promptDone=false;
 private activity:RuntimeActivityStep[]=[];
 private nextStepId=1;
 private tools=new Map<string,RuntimeActivityStep>();
 private commentary=new Map<number,string>();
 private commentaryLength=0;
 private commentaryTruncated=false;
 private reasoning?:RuntimeActivityStep;
 private timer?:NodeJS.Timeout;
 private lastFlush=0;
 private suppressed=false;
 constructor(private redact:Redact,private onPublish:(snapshot:AcpActivitySnapshot)=>void|Promise<void>,initialProgress:string,rolloverReason?:string){
  this.progress=initialProgress;
  this.rolloverReason=rolloverReason;
 }
 beginPrompt(){this.prompting=true;}
 finishPrompt(){this.promptDone=true;}
 hasRunningTool():boolean{
  for(const step of this.tools.values()){
   if(step.status==='running'||step.status==='waiting')return true;
  }
  return false;
 }
 stopPublishing(){this.suppressed=true;clearTimeout(this.timer);this.timer=undefined;}
 private addStep(kind:RuntimeActivityStep['kind'],text:string,status:RuntimeActivityStep['status']){
  if(this.activity.length>=MAX_ACTIVITY_STEPS){
   const evict=this.activity.findIndex(step=>step.status!=='running'&&step.status!=='waiting');
   if(evict<0)return;
   const [removed]=this.activity.splice(evict,1);
   if(removed)this.commentary.delete(removed.id);
  }
  const step={id:this.nextStepId++,kind,text,status};
  this.activity.push(step);
  return step;
 }
 private finishReasoning(){
  if(this.reasoning?.status==='running')this.reasoning.status='completed';
  this.reasoning=undefined;
 }
 snapshot():AcpActivitySnapshot{
  return {
   progress:this.progress,
   activity:this.activity.map(step=>({...step})),
   ...(this.plan?{plan:{entries:this.plan.entries.map(entry=>({...entry})),truncated:this.plan.truncated}}:{}),
   ...(this.context?{context:{...this.context}}:{}),
   ...(this.sessionOrigin?{sessionOrigin:this.sessionOrigin}:{}),
   ...(this.rolloverReason?{rolloverReason:this.rolloverReason}:{}),
   ...(this.nativeCompaction?{nativeCompaction:this.nativeCompaction}:{}),
  };
 }
 flushNow(){
  clearTimeout(this.timer);
  this.timer=undefined;
  if(this.suppressed||this.promptDone)return;
  this.lastFlush=Date.now();
  return this.onPublish(this.snapshot());
 }
 note(){
  const remaining=PROGRESS_INTERVAL_MS-(Date.now()-this.lastFlush);
  if(remaining<=0)this.flushNow();
  else this.timer??=setTimeout(()=>this.flushNow(),remaining);
 }
 /** ACP session/update. Invalid plans are ignored. Invalid text fails the pipe. */
 ingest(update:any,sessionId:string,runtime:ExternalRuntimeId){
  if(update?.sessionUpdate==='agent_message_chunk'&&update.content?.type==='text'){
   if(typeof update.content.text!=='string')throw Error('Invalid ACP text chunk');
   const chunk=update.content.text;
   if(!this.outputTruncated){
    if(this.output.length+chunk.length>MAX_OUTPUT_CHARS){
     const remaining=MAX_OUTPUT_CHARS-this.output.length;
     if(remaining>0)this.output+=chunk.slice(0,remaining);
     this.outputTruncated=true;
    }else{
     this.output+=chunk;
    }
   }
   this.finishReasoning();
   this.progress='Replying…';
   this.note();
   return;
  }
  if(update?.sessionUpdate==='agent_thought_chunk'&&update.content?.type==='text'){
   const text=update.content.text;
   if(typeof text!=='string'||!text)return;
   if(!this.reasoning&&/\S/u.test(text))this.reasoning=this.addStep('reasoning','Reasoning','running');
   if(!this.commentaryTruncated){
    if(this.reasoning&&this.commentaryLength+text.length<=MAX_OUTPUT_CHARS){
     this.commentary.set(this.reasoning.id,(this.commentary.get(this.reasoning.id)??'')+text);
     this.commentaryLength+=text.length;
    }else if(this.reasoning||/\S/u.test(text)){this.commentary.clear();this.commentaryTruncated=true;}
   }
   this.progress='Thinking…';
   this.note();
   return;
  }
  if(update?.sessionUpdate==='plan'&&Array.isArray(update.entries)){
   const entries:RuntimePlan['entries']=[];
   for(const entry of update.entries.slice(0,MAX_PLAN_ENTRIES)){
    if(!entry||typeof entry.content!=='string'||!entry.content.trim()||
      !['high','medium','low'].includes(entry.priority)||
      !['pending','in_progress','completed'].includes(entry.status))return;
    const text=entry.content.length>MAX_PLAN_TEXT_INPUT?'Plan item too long to display':
     clipText(this.redact(entry.content).text.replace(/\s+/gu,' ').trim(),240);
    entries.push({text,status:entry.status});
   }
   this.plan=entries.length?{entries,truncated:update.entries.length>MAX_PLAN_ENTRIES}:undefined;
   this.note();
   return;
  }
  if(update?.sessionUpdate==='tool_call'||update?.sessionUpdate==='tool_call_update'){
   if(update.sessionUpdate==='tool_call')this.finishReasoning();
   const title=typeof update.title==='string'&&update.title.trim()||typeof update.name==='string'&&update.name.trim()||undefined;
   const callId=typeof update.toolCallId==='string'&&update.toolCallId.length<=256?update.toolCallId:undefined;
   let step=callId?this.tools.get(callId):undefined;
   const label=title?clipText(this.redact(title.replace(/\s+/gu,' ')).text,TOOL_LABEL_CHARS):undefined;
   if(!step&&(callId||update.sessionUpdate==='tool_call')){
    step=this.addStep('tool',label??'Use tool','waiting');
    if(step&&callId)this.tools.set(callId,step);
   }
   if(step){
    if(label)step.text=label;
    switch(update.status){
     case 'pending':step.status='waiting';break;
     case 'in_progress':step.status='running';break;
     case 'completed':case 'failed':case 'cancelled':step.status=update.status;break;
    }
   }
   this.progress='Working…';
   this.note();
   return;
  }
  if(update?.sessionUpdate==='usage_update'){
   const count=readContextCount(update);
   if(count&&sessionId){
    this.context={...count,sessionId,runtime,...(this.contextModelId?{modelId:this.contextModelId}:{})};
    this.flushNow();
   }
  }
 }
 setCompaction(kind:'started'|'finished'|'not-completed'){
  this.nativeCompaction=kind;
  this.progress=kind==='started'?'Compacting context…':kind==='finished'?'Context compacted':'Compaction did not complete';
  this.note();
 }
 settledActivity(status:RuntimeRunStatus):RuntimeActivityStep[]{
  const details=new Map<number,string>();
  if(status==='completed'&&!this.commentaryTruncated){
   const raw=[...this.commentary.entries()];
   const redacted=raw.map(([id,text])=>[id,this.redact(text).text] as const);
   if(this.redact(raw.map(([,text])=>text).join('')).text===redacted.map(([,text])=>text).join('')){
    let remaining=MAX_COMMENTARY_PREVIEW_CHARS;
    for(const [id,text] of redacted){
     const detail=text.trim().slice(0,remaining);
     if(detail){details.set(id,detail);remaining-=detail.length;}
    }
   }
  }
  return this.activity.map(step=>({
   ...step,
   status:step.status==='running'||step.status==='waiting'
    ?status==='cancelled'?'cancelled':step.kind==='reasoning'&&status==='completed'?'completed':'unknown'
    :step.status,
   ...(details.has(step.id)?{detail:details.get(step.id)}:{}),
  }));
 }
 redactedOutput():string{
  const raw=this.redact(this.output).text.trim();
  return raw&&this.outputTruncated?`${raw}\n\n[Output truncated at ${MAX_OUTPUT_CHARS.toLocaleString()} characters.]`:raw;
 }
}

function readContextCount(update:any):{used:number;size:number}|undefined{
 if(update?.sessionUpdate!=='usage_update')return;
 const used=update.used,size=update.size;
 if(typeof used!=='number'||typeof size!=='number'||!Number.isSafeInteger(used)||!Number.isSafeInteger(size)||used<0||size<1)return;
 return {used,size};
}

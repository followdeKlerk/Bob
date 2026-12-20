import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Keyboard} from 'react-native';
import type {ReplyEntry} from './chat-replies';
import type {LinkedResult} from './tool-results';
import {buildTurnActivities,type RuntimeActivitySource,type TurnActivity} from './turn-activity';

const isObject=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;

/** Narrow live projection matching buildTurnActivities/liveStatuses dependencies.
 * Ignores streamed answer/thinking prose, tool arguments/outputs, and timestamps
 * so unrelated streaming tokens never rebuild the timeline. */
export function projectTimelineLive(live:any){
 if(!isObject(live))return undefined;
 const run=isObject(live.run)?{
  first:positive(live.run.first)?live.run.first:undefined,
  taskId:positive(live.run.taskId)?live.run.taskId:undefined,
  afterRun:Boolean(live.run.afterRun)||undefined,
  yield:Boolean(live.run.yield)||undefined,
 }:undefined;
 const runFailure=!run&&isObject(live.runFailure)?{
  first:positive(live.runFailure.first)?live.runFailure.first:undefined,
  taskId:positive(live.runFailure.taskId)?live.runFailure.taskId:undefined,
  reason:typeof live.runFailure.reason==='string'?live.runFailure.reason:undefined,
 }:undefined;
 const rawBlocks=live.generation?.message?.content;
 const toolCalls=Array.isArray(rawBlocks)
  ?rawBlocks.filter((b:any)=>b?.type==='toolCall'&&typeof b.id==='string'&&b.id).map((b:any)=>({type:'toolCall' as const,id:b.id as string,name:typeof b.name==='string'?b.name:undefined}))
  :[];
 const generation=isObject(live.generation)&&(live.generation.retry||live.generation.deferred||toolCalls.length)?{
  retry:Boolean(live.generation.retry)||undefined,
  deferred:Boolean(live.generation.deferred)||undefined,
  ...(toolCalls.length?{message:{content:toolCalls}}:{}),
 }:undefined;
 const tools=Array.isArray(live.tools)
  ?live.tools.filter((slot:any)=>isObject(slot)&&typeof slot.callId==='string'&&slot.callId).map((slot:any)=>({
   callId:slot.callId as string,
   name:typeof slot.name==='string'?slot.name:undefined,
   status:typeof slot.status==='string'?slot.status:undefined,
   taskId:positive(slot.taskId)?slot.taskId:undefined,
  }))
  :undefined;
 const nestedTools=Array.isArray(live.nestedTools)
  ?live.nestedTools.filter((slot:any)=>isObject(slot)&&typeof slot.callId==='string'&&positive(slot.taskId)).map((slot:any)=>({
   callId:slot.callId as string,
   taskId:slot.taskId as number,
   parentCallId:typeof slot.parentCallId==='string'?slot.parentCallId:undefined,
   parentTaskId:positive(slot.parentTaskId)?slot.parentTaskId:undefined,
   name:typeof slot.name==='string'?slot.name:undefined,
   status:typeof slot.status==='string'?slot.status:undefined,
   summary:slot.summary?{isError:slot.summary.isError===true}:undefined,
  }))
  :undefined;
 const compactions=Array.isArray(live.compactions)&&live.compactions.length>0
  ?[{retry:live.compactions.some((item:any)=>isObject(item)&&Boolean(item.retry))}]
  :undefined;
 const compactionFailure=Boolean(live.compactionFailure)||undefined;
 if(!run&&!runFailure&&!generation&&!tools?.length&&!nestedTools?.length&&!compactions&&!compactionFailure)return undefined;
 return {run,runFailure,generation,tools:tools?.length?tools:undefined,nestedTools:nestedTools?.length?nestedTools:undefined,compactions,compactionFailure};
}

const SYNC_GRACE_MS=1500;
type Selection={scope:string;id:string;taskId?:number};

function resolveTurn(timeline:ReturnType<typeof buildTurnActivities>,id:string,taskId?:number):TurnActivity|undefined{
 if(timeline.live?.id===id)return timeline.live;
 for(const activity of timeline.byAnswer.values())if(activity.id===id)return activity;
 if(!positive(taskId))return undefined;
 const targetFirst=id.startsWith('turn:first:')?id:undefined;
 const matches:TurnActivity[]=[];
 if(timeline.live?.taskId===taskId)matches.push(timeline.live);
 for(const activity of timeline.byAnswer.values())if(activity.taskId===taskId)matches.push(activity);
 if(matches.length!==1)return undefined;
 const match=matches[0];
 if(targetFirst&&match.id.startsWith('turn:first:')&&match.id!==targetFirst)return undefined;
 return match;
}

// Keep selection outside virtualized rows. A live row can disappear briefly while
// its answer commits; resolve by turn identity (or confirmed unique taskId in the
// same scope when no first match exists), never by position or another task.
export function useTurnTimeline(scope:string,visible:boolean,entries:readonly ReplyEntry[],results:ReadonlyMap<string,LinkedResult>,live:any,runtime?:RuntimeActivitySource){
 const [selection,setSelection]=useState<Selection>();
 const projectedLive=projectTimelineLive(live);
 const liveKey=projectedLive?JSON.stringify(projectedLive):'';
 const stableLive=useMemo(()=>liveKey?JSON.parse(liveKey):undefined,[liveKey]);
 const runtimeKey=runtime?.status==='running'?JSON.stringify({id:runtime.id,status:runtime.status,startedAt:runtime.startedAt,activity:runtime.activity,plan:runtime.plan,progress:runtime.progress,stopReason:runtime.stopReason,context:runtime.context,sessionOrigin:runtime.sessionOrigin,rolloverReason:runtime.rolloverReason,nativeCompaction:runtime.nativeCompaction}):'';
 const stableRuntime=useMemo(()=>runtimeKey?JSON.parse(runtimeKey):undefined,[runtimeKey]);
 const timeline=useMemo(()=>buildTurnActivities(entries,results,stableLive,stableRuntime),[entries,results,stableLive,stableRuntime]);
 const timelineRef=useRef(timeline);
 timelineRef.current=timeline;
 const lastSnapshotRef=useRef<{scope:string;id:string;activity:TurnActivity}|undefined>(undefined);

 const openTurn=useCallback((id:string)=>{
  if(!visible)return;
  const match=resolveTurn(timelineRef.current,id);
  if(!match)return;
  Keyboard.dismiss();
  lastSnapshotRef.current={scope,id:match.id,activity:match};
  setSelection({scope,id:match.id,taskId:match.taskId});
 },[scope,visible]);

 const closeTurn=useCallback(()=>{
  lastSnapshotRef.current=undefined;
  setSelection(undefined);
 },[]);

 const activeSelection=visible&&selection?.scope===scope?selection:undefined;
 const resolved=useMemo(
  ()=>activeSelection?resolveTurn(timeline,activeSelection.id,activeSelection.taskId):undefined,
  [activeSelection,timeline],
 );
 const cached=activeSelection&&lastSnapshotRef.current?.scope===scope&&lastSnapshotRef.current.id===activeSelection.id
  ?lastSnapshotRef.current.activity
  :undefined;
 const syncing=!!activeSelection&&!resolved&&!!cached?.running&&!timeline.live;
 const selected=resolved??(syncing?cached:undefined);

 useLayoutEffect(()=>{
  if(selection&&(!visible||selection.scope!==scope)){
   lastSnapshotRef.current=undefined;
   setSelection(undefined);
   return;
  }
  if(!activeSelection)return;
  if(resolved){
   lastSnapshotRef.current={scope,id:resolved.id,activity:resolved};
   const nextTaskId=resolved.taskId??activeSelection.taskId;
   if(resolved.id!==activeSelection.id||nextTaskId!==activeSelection.taskId){
    setSelection({scope,id:resolved.id,taskId:nextTaskId});
   }
   return;
  }
  if(!syncing){
   lastSnapshotRef.current=undefined;
   setSelection(undefined);
  }
 },[selection,activeSelection,visible,scope,resolved,syncing]);

 useEffect(()=>{
  if(!syncing)return;
  const timer=setTimeout(()=>{
   lastSnapshotRef.current=undefined;
   setSelection(undefined);
  },SYNC_GRACE_MS);
  return()=>clearTimeout(timer);
 },[syncing,activeSelection?.scope,activeSelection?.id]);

 return {...timeline,selected,openTurn,closeTurn};
}

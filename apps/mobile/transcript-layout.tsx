import React,{createContext,useContext,useMemo,useRef} from 'react';
import {View} from 'react-native';
import {type ReplyEntry} from './chat-replies';
import type {ImageAttachmentRow} from './image-attachment-rows';
import {chatEntryGap,hasVisibleChatContent,isRecordedToolGeneration} from './chat-presentation';
import {CHAT_CONTENT_GAP} from './tool-presentation';
import type {ToolEntry,ToolMessage} from './tool-results';

const keyedRows=new WeakMap<ReplyEntry,ReplyEntry>();
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const validGenerationEntry=(entry:ReplyEntry)=>entry.kind==='pi.assistant'&&positive(entry.byTaskId)&&!!entry.model?.some(message=>message.role==='assistant'&&!['aborted','error'].includes((message as ToolMessage&{stopReason?:string}).stopReason??''));

export function entryTimestamp(entry:unknown):number|undefined{
 if(!entry||typeof entry!=='object')return undefined;
 const record=entry as {createdAt?:unknown;timestamp?:unknown;at?:unknown;model?:{timestamp?:unknown}[]};
 const candidates=[record.createdAt,record.timestamp,record.at,record.model?.[0]?.timestamp];
 for(const raw of candidates){
  if(typeof raw==='number'&&Number.isFinite(raw)&&raw>0)return raw;
  if(typeof raw==='string'&&raw){const parsed=Date.parse(raw);if(Number.isFinite(parsed)&&parsed>0)return parsed;}
 }
 return undefined;
}

function calendarDay(date:Date){
 return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
}

export function formatChatDateLabel(timestamp:number,now=new Date()):string{
 const date=new Date(timestamp);
 const diff=calendarDay(now)-calendarDay(date);
 if(diff===0)return 'Today';
 if(diff===1)return 'Yesterday';
 return date.toLocaleDateString(undefined,{day:'numeric',month:'short',...(date.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}

export type BaseTranscriptLayout={
 entries:ImageAttachmentRow[];
 newestByTask:Map<number,number>;
 gaps:Map<number,number>;
 dates:Map<number,string>;
 lastSeenDay:number|undefined;
};
type LiveLayoutCaches={
 gap?:{baseGaps:Map<number,number>;id:number;gap:number;map:Map<number,number>};
 date?:{baseDates:Map<number,string>;id:number;label:string;map:Map<number,string>};
};

/** Precompute stable inverted historical entries, generation keys, gaps and date
 * dividers once per history change so live tokens only overlay index 0. */
export function buildBaseTranscriptLayout(output:readonly ImageAttachmentRow[]):BaseTranscriptLayout{
 // output is already in inverted display order (index 0 = newest).
 const newestByTask=new Map<number,number>();
 for(let index=output.length-1;index>=0;index--){
  const entry=output[index]!;
  if(validGenerationEntry(entry))newestByTask.set(entry.byTaskId!,entry.id);
 }
 const entries:ImageAttachmentRow[]=output.map(entry=>{
  if(!validGenerationEntry(entry)||newestByTask.get(entry.byTaskId!)!==entry.id)return entry;
  const cached=keyedRows.get(entry);if(cached)return cached as ImageAttachmentRow;
  const value={...entry,displayKey:`generation:${entry.byTaskId}`};keyedRows.set(entry,value);return value as ImageAttachmentRow;
 });
 const gaps=new Map<number,number>();
 for(let index=0;index<entries.length;index++){
  const entry=entries[index]!,next=entries[index+1];
  gaps.set(entry.id,entry.inlineSurfaceId||next?.inlineSurfaceId?CHAT_CONTENT_GAP:chatEntryGap(entry,next));
 }
 // In an inverted list, entries[entries.length - 1] is the chronologically oldest message.
 // Track lastSeenDay chronologically so timestamp-less rows (e.g. Hindsight) don't emit duplicate dividers.
 const dates=new Map<number,string>();
 const now=new Date();
 let lastSeenDay:number|undefined;
 for(let index=entries.length-1;index>=0;index--){
  const currentTs=entryTimestamp(entries[index]);
  if(currentTs===undefined)continue;
  const currentDay=calendarDay(new Date(currentTs));
  if(lastSeenDay===undefined||currentDay!==lastSeenDay){
   dates.set(entries[index]!.id,formatChatDateLabel(currentTs,now));
   lastSeenDay=currentDay;
  }
 }
 return {entries,newestByTask,gaps,dates,lastSeenDay};
}

/** Overlay live generation on top of a precomputed base layout without recomputing
 * historical keys, gaps or date dividers (returns base.entries in O(1) when idle,
 * or shallow-prepends the single live row onto base.entries when streaming). */
export function applyLiveTranscriptOverlay(base:BaseTranscriptLayout,raw:readonly ReplyEntry[],live:any,caches?:LiveLayoutCaches){
 const message=live?.generation?.message,task=live?.run?.taskId;
 const hasToolCalls=Array.isArray(message?.content)&&message.content.some((block:any)=>block?.type==='toolCall'&&typeof block.id==='string'&&block.id);
 if(!message||!live?.run||(hasToolCalls&&isRecordedToolGeneration(raw as ToolEntry[],message.content))){
  return {entries:base.entries,gaps:base.gaps,dates:base.dates,legacyLive:false};
 }
 if(!positive(task))return {entries:base.entries,gaps:base.gaps,dates:base.dates,legacyLive:true};
 if(base.newestByTask.has(task))return {entries:base.entries,gaps:base.gaps,dates:base.dates,legacyLive:false};
 const liveEntry:ImageAttachmentRow={id:-task,byTaskId:task,kind:'bob.live-response',model:[{...message,role:'assistant'}],displayKey:`generation:${task}`,liveResponse:true};
 if(!hasVisibleChatContent(liveEntry))return {entries:base.entries,gaps:base.gaps,dates:base.dates,legacyLive:false};

 const entries:ImageAttachmentRow[]=[liveEntry,...base.entries];
 const next=base.entries[0];
 const liveGap=next?.inlineSurfaceId?CHAT_CONTENT_GAP:chatEntryGap(liveEntry,next);
 let gaps=base.gaps;
 if(caches?.gap&&caches.gap.baseGaps===base.gaps&&caches.gap.id===liveEntry.id&&caches.gap.gap===liveGap){
  gaps=caches.gap.map;
 }else{
  gaps=new Map(base.gaps);
  gaps.set(liveEntry.id,liveGap);
  if(caches)caches.gap={baseGaps:base.gaps,id:liveEntry.id,gap:liveGap,map:gaps};
 }

 let dates=base.dates;
 const liveTs=entryTimestamp(liveEntry);
 if(liveTs!==undefined){
  const liveDay=calendarDay(new Date(liveTs));
  if(base.lastSeenDay===undefined||liveDay!==base.lastSeenDay){
   const label=formatChatDateLabel(liveTs,new Date());
   if(caches?.date&&caches.date.baseDates===base.dates&&caches.date.id===liveEntry.id&&caches.date.label===label){
    dates=caches.date.map;
   }else{
    dates=new Map(base.dates);
    dates.set(liveEntry.id,label);
    if(caches)caches.date={baseDates:base.dates,id:liveEntry.id,label,map:dates};
   }
  }
 }
 return {entries,gaps,dates,legacyLive:false};
}

/** Keep list data and spacing stable through unrelated composer/keyboard updates.
 * Generation changes still flow immediately; never throttle or delay new text.
 * Historical entries, gaps and date dividers stay memoized across live tokens so
 * FlatList does not invalidate renderItem or separators on every streaming delta. */
export function useTranscriptLayout(output:readonly ImageAttachmentRow[],raw:readonly ReplyEntry[],live:any){
 const base=useMemo(()=>buildBaseTranscriptLayout(output),[output]);
 const caches=useRef<LiveLayoutCaches>({});
 return useMemo(()=>applyLiveTranscriptOverlay(base,raw,live,caches.current),[base,raw,live]);
}
const GapContext=createContext<ReadonlyMap<number,number>>(new Map());
export const TranscriptGaps=GapContext.Provider;
/** A stable component type prevents FlatList remounting all visible separators
 * on each app render. Context updates spacing without replacing native views. */
export function TranscriptSeparator({leadingItem}:{leadingItem?:ReplyEntry}){
 const gaps=useContext(GapContext);
 return <View testID="chat-entry-separator" style={{height:leadingItem?gaps.get(leadingItem.id)??CHAT_CONTENT_GAP:CHAT_CONTENT_GAP}}/>;
}

import React,{createContext,useContext,useMemo} from 'react';
import {View} from 'react-native';
import {withLiveResponse,type ReplyEntry} from './chat-replies';
import type {ImageAttachmentRow} from './image-attachment-rows';
import {chatEntryGap} from './chat-presentation';
import {CHAT_CONTENT_GAP} from './tool-presentation';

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

/** Keep list data and spacing stable through unrelated composer/keyboard updates.
 * Generation changes still flow immediately; never throttle or delay new text. */
export function useTranscriptLayout(output:readonly ImageAttachmentRow[],raw:readonly ReplyEntry[],live:Parameters<typeof withLiveResponse>[2]){
 return useMemo(()=>{
  const response=withLiveResponse([...output].reverse(),raw,live);
  const entries=response.entries.reverse() as ImageAttachmentRow[];
  // Separators receive only the leading row in the inverted display order.
  const gaps=new Map(entries.map((entry,index)=>{
   const next=entries[index+1];
   return [entry.id,entry.inlineSurfaceId||next?.inlineSurfaceId?CHAT_CONTENT_GAP:chatEntryGap(entry,next)];
  }));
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
  return {entries,gaps,dates,legacyLive:response.legacyLive};
 },[output,raw,live]);
}
const GapContext=createContext<ReadonlyMap<number,number>>(new Map());
export const TranscriptGaps=GapContext.Provider;
/** A stable component type prevents FlatList remounting all visible separators
 * on each app render. Context updates spacing without replacing native views. */
export function TranscriptSeparator({leadingItem}:{leadingItem?:ReplyEntry}){
 const gaps=useContext(GapContext);
 return <View testID="chat-entry-separator" style={{height:leadingItem?gaps.get(leadingItem.id)??CHAT_CONTENT_GAP:CHAT_CONTENT_GAP}}/>;
}

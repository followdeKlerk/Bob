import AsyncStorage from '@react-native-async-storage/async-storage';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {AgentSession} from './use-agent-overview';

const STORAGE_PREFIX='bob:reply-seen:v1:';
const MAX_STORED_ENTRIES=200;

type ReplySeenStore={
 seededAt:number;
 seen:Record<string,number>;
};

const memoryStores=new Map<string,ReplySeenStore>();

function storageKey(scopeKey:string):string{
 return `${STORAGE_PREFIX}${scopeKey}`;
}

function pruneStore(store:ReplySeenStore):ReplySeenStore{
 const entries=Object.entries(store.seen);
 if(entries.length<=MAX_STORED_ENTRIES)return store;
 entries.sort((a,b)=>b[1]-a[1]);
 return {seededAt:store.seededAt,seen:Object.fromEntries(entries.slice(0,MAX_STORED_ENTRIES))};
}

function parseStore(raw:string|null):ReplySeenStore|undefined{
 if(!raw)return undefined;
 try{
  const parsed=JSON.parse(raw) as unknown;
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return undefined;
  const record=parsed as {seededAt?:unknown;seen?:unknown};
  if(typeof record.seededAt!=='number'||!Number.isFinite(record.seededAt)||record.seededAt<=0)return undefined;
  if(!record.seen||typeof record.seen!=='object'||Array.isArray(record.seen))return undefined;
  const seen:Record<string,number>={};
  for(const [key,value] of Object.entries(record.seen as Record<string,unknown>)){
   if(typeof value==='number'&&Number.isFinite(value)&&value>0)seen[key]=value;
  }
  return pruneStore({seededAt:record.seededAt,seen});
 }catch{
  return undefined;
 }
}

/** Tracks the latest assistant reply timestamp seen by the user per conversation.
 * Existing replies present on first load are seeded as seen so upgrading does not
 * light up historical chats; any newer reply marks that chat unread until opened. */
export function useReplySeen(
 scopeKey:string|undefined,
 sessions:readonly AgentSession[],
 activeConversationId?:number,
 activeChatVisible=false,
){
 const scope=scopeKey?.trim()||'';
 const [store,setStore]=useState<ReplySeenStore|undefined>(()=>scope?memoryStores.get(scope):undefined);
 const [loadedScope,setLoadedScope]=useState<string>(()=>(scope&&memoryStores.has(scope)?scope:''));
 const storeRef=useRef(store);
 storeRef.current=store;

 const persist=useCallback((targetScope:string,next:ReplySeenStore)=>{
  const pruned=pruneStore(next);
  memoryStores.set(targetScope,pruned);
  storeRef.current=pruned;
  setStore(pruned);
  void AsyncStorage.setItem(storageKey(targetScope),JSON.stringify(pruned)).catch(()=>{});
 },[]);

 useEffect(()=>{
  if(!scope){
   setStore(undefined);
   setLoadedScope('');
   return;
  }
  const existing=memoryStores.get(scope);
  if(existing){
   setStore(existing);
   setLoadedScope(scope);
   return;
  }
  let cancelled=false;
  setStore(undefined);
  setLoadedScope('');
  void AsyncStorage.getItem(storageKey(scope)).then(raw=>{
   if(cancelled)return;
   const parsed=parseStore(raw);
   if(parsed){
    memoryStores.set(scope,parsed);
    setStore(parsed);
   }
   setLoadedScope(scope);
  },()=>{
   if(!cancelled)setLoadedScope(scope);
  });
  return()=>{cancelled=true;};
 },[scope]);

 // Seed once when the first sessions arrive for a scope that has no persisted state yet.
 useEffect(()=>{
  if(!scope||loadedScope!==scope||storeRef.current||!sessions.length)return;
  const now=Date.now();
  const seen:Record<string,number>={};
  for(const session of sessions){
   const replyAt=session.presentation?.replyUpdatedAt;
   if(replyAt)seen[String(session.conversationId)]=replyAt;
  }
  persist(scope,{seededAt:now,seen});
 },[scope,loadedScope,sessions,persist]);

 const markSeen=useCallback((conversationId:number,replyUpdatedAt?:number)=>{
  if(!scope||!Number.isSafeInteger(conversationId)||conversationId<=0)return;
  const key=String(conversationId);
  const current=storeRef.current??{seededAt:Date.now(),seen:{}};
  const nextTimestamp=Math.max(Date.now(),replyUpdatedAt??0,current.seen[key]??0);
  if(current.seen[key]===nextTimestamp)return;
  persist(scope,{seededAt:current.seededAt,seen:{...current.seen,[key]:nextTimestamp}});
 },[scope,persist]);

 // Automatically mark the currently visible chat as seen whenever it is open or receives a reply.
 useEffect(()=>{
  if(!scope||!activeChatVisible||!activeConversationId)return;
  const session=sessions.find(item=>item.conversationId===activeConversationId);
  markSeen(activeConversationId,session?.presentation?.replyUpdatedAt);
 },[scope,activeChatVisible,activeConversationId,sessions,markSeen]);

 const hasUnreadReply=useCallback((conversationId:number|undefined,replyUpdatedAt:number|undefined):boolean=>{
  if(!scope||!conversationId||!replyUpdatedAt||!store)return false;
  if(activeChatVisible&&activeConversationId===conversationId)return false;
  const seenAt=store.seen[String(conversationId)];
  if(seenAt!==undefined)return replyUpdatedAt>seenAt;
  return replyUpdatedAt>store.seededAt;
 },[scope,store,activeChatVisible,activeConversationId]);

 return {hasUnreadReply,markSeen};
}

export function clearReplySeenMemory(){
 memoryStores.clear();
}

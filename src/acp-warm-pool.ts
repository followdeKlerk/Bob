import type {ConversationId} from '@earendil-works/pi-durable';
import type {AcpMessage,AcpStdio} from './acp-stdio.js';
import type {AcpMailbox} from './acp-session-driver.js';
import type {ExternalRuntimeId} from './chat-runtime-contracts.js';

export const DEFAULT_WARM_IDLE_MS=10*60_000;
export const DEFAULT_WARM_MAX_SESSIONS=3;

export type WarmAcpHandlers={
 receive:(message:AcpMessage)=>void;
 onDeath:(error:Error)=>void;
};

export type WarmAcpSession={
 chatId:ConversationId;
 runtime:ExternalRuntimeId;
 cwd:string;
 sessionId:string;
 client:AcpStdio;
 mailbox?:AcpMailbox;
 supportsImages:boolean;
 sessionConfigOptions:unknown;
 sessionModels:any;
 appliedModelId?:string;
 appliedThinkingLevel?:string;
 setHandlers:(handlers:WarmAcpHandlers)=>void;
 dead:()=>boolean;
 close:()=>Promise<void>;
};

export type WarmAcpPoolOptions={
 enabled?:boolean;
 idleMs?:number;
 maxSessions?:number;
};

type ParkedEntry={
 session:WarmAcpSession;
 timer:NodeJS.Timeout;
};

export function createWarmAcpPool(options:WarmAcpPoolOptions={}){
 const enabled=options.enabled===true;
 const idleMs=Math.max(100,options.idleMs??DEFAULT_WARM_IDLE_MS);
 const maxSessions=Math.max(1,options.maxSessions??DEFAULT_WARM_MAX_SESSIONS);
 const entries=new Map<ConversationId,ParkedEntry>();
 let closed=false;

 async function evict(chatId:ConversationId,runtime?:ExternalRuntimeId):Promise<void>{
  const entry=entries.get(chatId);
  if(!entry)return;
  if(runtime&&entry.session.runtime!==runtime)return;
  entries.delete(chatId);
  clearTimeout(entry.timer);
  await entry.session.close().catch(()=>{});
 }

 function hasMatch(chatId:ConversationId,runtime:ExternalRuntimeId,cwd:string,sessionId?:string):boolean{
  if(!enabled||closed)return false;
  const entry=entries.get(chatId);
  if(!entry||entry.session.dead())return false;
  if(entry.session.runtime!==runtime||entry.session.cwd!==cwd)return false;
  if(sessionId!==undefined&&entry.session.sessionId!==sessionId)return false;
  return true;
 }

 function acquire(chatId:ConversationId,runtime:ExternalRuntimeId,cwd:string,sessionId:string):WarmAcpSession|undefined{
  if(!enabled||closed)return undefined;
  const entry=entries.get(chatId);
  if(!entry)return undefined;
  entries.delete(chatId);
  clearTimeout(entry.timer);
  const {session}=entry;
  if(!session.dead()&&session.runtime===runtime&&session.cwd===cwd&&session.sessionId===sessionId){
   return session;
  }
  void session.close().catch(()=>{});
  return undefined;
 }

 function park(session:WarmAcpSession):boolean{
  if(!enabled||closed||session.dead()){
   void session.close().catch(()=>{});
   return false;
  }
  const existing=entries.get(session.chatId);
  if(existing){
   entries.delete(session.chatId);
   clearTimeout(existing.timer);
   void existing.session.close().catch(()=>{});
  }
  while(entries.size>=maxSessions){
   const oldest=entries.entries().next().value as [ConversationId,ParkedEntry]|undefined;
   if(!oldest)break;
   entries.delete(oldest[0]);
   clearTimeout(oldest[1].timer);
   void oldest[1].session.close().catch(()=>{});
  }
  const evictThis=()=>{
   const current=entries.get(session.chatId);
   if(current?.session!==session)return;
   entries.delete(session.chatId);
   clearTimeout(current.timer);
   void session.close().catch(()=>{});
  };
  session.setHandlers({
   receive:message=>{
    if(message.method==='session/request_permission'&&message.id!==undefined){
     try{session.client.reply(message.id,{outcome:{outcome:'cancelled'}});}catch{}
     evictThis();
     return;
    }
    if(message.method&&message.id!==undefined){
     try{session.client.unsupported(message.id);}catch{}
     evictThis();
    }
   },
   onDeath:()=>{evictThis();},
  });
  const timer=setTimeout(evictThis,idleMs);
  timer.unref();
  entries.set(session.chatId,{session,timer});
  return true;
 }

 async function closeAll():Promise<void>{
  closed=true;
  const parked=[...entries.values()];
  entries.clear();
  for(const entry of parked)clearTimeout(entry.timer);
  await Promise.all(parked.map(entry=>entry.session.close().catch(()=>{})));
 }

 return {
  enabled,
  get size(){return entries.size;},
  hasMatch,
  acquire,
  park,
  evict,
  closeAll,
 };
}

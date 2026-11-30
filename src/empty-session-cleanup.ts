import {randomUUID} from 'node:crypto';
import {defineDoc,InboxDoc,LiveDoc,type ConversationId,type Harness,type Tx} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {ChatMeta,Questions,Todos} from './documents.js';
import {SessionUI} from './session-controls.js';

// Additive provenance, minted only by the two interactive creation paths. No
// migration/backfill: an old conversation can never become cleanup-eligible.
export const NewSession=defineDoc<{receipt:string;deviceId:string;state:'new'|'kept'|'cleaned'}>({
 kind:'bob.new-session',version:1,scope:'conversation',history:'latest',fork:'initial',
 initial:()=>({receipt:'',deviceId:'',state:'kept'}),checkpointWhen:()=>true,
});
export async function markNewSession(tx:Tx,id:ConversationId,deviceId:string){
 const value=await tx.doc(NewSession,id),receipt=randomUUID();
 value.receipt=receipt;value.deviceId=deviceId;value.state='new';
 return receipt;
}

/** Retain BEFORE an external operation starts, not after its eventual admission.
 * If cleanup won the transaction race, restore only OUR automatic trash. This
 * does not bypass admission, alter explicit trash, or rewrite chat history. */
export async function keepNewSession(h:Harness,id:ConversationId){
 if(!(await h.snapshot(NewSession,id,ctx))?.receipt)return;
 return h.commit(async tx=>{
  const value=await tx.doc(NewSession,id);
  if(!value.receipt||value.state==='kept')return;
  const restored=value.state==='cleaned';
  if(restored)(await tx.doc(SessionUI,id)).trashed=false;
  value.state='kept';
  if(restored)return {id,meta:{...JSON.parse(JSON.stringify(await tx.doc(ChatMeta,id))),...await tx.doc(SessionUI,id)}};
 },ctx);
}

export async function cleanupNewSession(h:Harness,id:ConversationId,deviceId:string,receipt:string){
 // A missing/unreadable provenance document is never permission to trash.
 const known=await h.snapshot(NewSession,id,ctx);
 if(!known?.receipt||known.receipt!==receipt||known.deviceId!==deviceId)return {deleted:false};
 return h.commit(async tx=>{
  const value=await tx.doc(NewSession,id);
  if(value.receipt!==receipt||value.deviceId!==deviceId||value.state!=='new')return {deleted:false};
  const record=await tx.conversation(id);
  if(!record||record.owner||record.parent)return {deleted:false};
  const flags=await tx.doc(SessionUI,id);
  if(flags.trashed||flags.archived||flags.pinned)return {deleted:false};
  // Scan unfiltered native history, not the mobile projection or a first-page
  // role heuristic. Files, tool results, reports and unknown entries all retain
  // the session, just as any user/assistant message (even empty text) does.
  const entries=await tx.scanEntries({conversationId:id},1);
  const tasks=await tx.scanTasks({conversationId:id},1);
  const children=await tx.scanConversations({ownerConversationId:id},1);
  if(entries.items.length||entries.next||tasks.items.length||tasks.next||children.items.length||children.next)return {deleted:false};
  if((await tx.doc(LiveDoc,id)).run||(await tx.doc(InboxDoc,id)).items.length)return {deleted:false};
  if((await tx.doc(Todos,id)).items.length||(await tx.doc(Questions,id)).pending)return {deleted:false};
  const meta=await tx.doc(ChatMeta,id);
  value.state='cleaned';flags.trashed=true;flags.archived=false;flags.pinned=false;
  return {id,meta:{...JSON.parse(JSON.stringify(meta)),...flags},deleted:true,recoverable:true};
 },ctx);
}

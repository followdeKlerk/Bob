import {proveAcpMailboxCall} from './acp-authority.js';
import {randomUUID} from 'node:crypto';
import {
 configure,
 defineDoc,
 defineExtension,
 defineTask,
 defineTool,
 LiveDoc,
 type ConversationId,
 type Harness,
 type SubmissionId,
 type Tx,
} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT,withAbortSignal,withoutAbortSignal,type Context} from '@earendil-works/chord/context';
import type {Models} from '@earendil-works/pi-ai/models';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai/models';
import * as schema from '@earendil-works/pi-schema';
import {z} from 'zod';
import {AgentProfiles,type AgentProfile} from './agent-profiles.js';
import {AgentStartSnapshot} from './agent-profile-start.js';
import {ChatMeta} from './documents.js';
import {Configure} from './contracts.js';
import {isRetiredProvider,retiredInTransaction} from './retired-chat-profile.js';
import {SessionUI} from './session-controls.js';
import {conversationAgentStatus} from './agent-overview.js';
import {ChatRuntime,type ExternalRuntimeId,type createChatRuntime} from './chat-runtime.js';
import type {State} from './state.js';

export type MailboxDeliveryState='asked'|'working'|'replied'|'failed';

export type MailboxMessage={
 id:string;
 senderAgentKey:string;
 senderName:string;
 senderConversationId:number;
 recipientAgentKeys:string[];
 text:string;
 replyToMessageId:string|null;
 expectsReply:boolean;
 createdAt:number;
};

export type MailboxDelivery={
 id:string;
 messageId:string;
 senderAgentKey:string;
 senderName:string;
 senderConversationId:number;
 recipientAgentKey:string;
 recipientName:string;
 recipientConversationId:number;
 expectsReply:boolean;
 state:MailboxDeliveryState;
 replyMessageId?:string;
 preview?:string;
 error?:string;
 createdAt:number;
 updatedAt:number;
};

export type AgentExchangeEntryData={
 direction:'outgoing'|'incoming';
 messageId:string;
 replyToMessageId:string|null;
 expectsReply:boolean;
 senderAgentKey:string;
 senderName:string;
 senderConversationId:number;
 recipients:{
  agentKey:string;
  name:string;
  conversationId:number;
  deliveryId:string;
  state:MailboxDeliveryState;
 }[];
 preview:string;
 createdAt:number;
};

export type AwaitingReplyRow={
 deliveryId:string;
 messageId:string;
 agentKey:string;
 agentName:string;
 conversationId:number;
 state:MailboxDeliveryState;
 preview?:string;
 error?:string;
 updatedAt:number;
};

type MailboxDocState={
 messages:Record<string,MailboxMessage>;
 deliveries:Record<string,MailboxDelivery>;
 idempotency:Record<string,string>;
 dismissedByChat:Record<string,number>;
};

export const AgentMailbox=defineDoc<MailboxDocState>({
 kind:'bob.agent-mailbox',
 version:1,
 scope:'conversation',
 history:'latest',
 fork:'initial',
 initial:()=>({messages:{},deliveries:{},idempotency:{},dismissedByChat:{}}),
 checkpointWhen:()=>true,
});

const MAX_RECIPIENTS=8;
const MAX_STORED_MESSAGES=500;
const MAX_STORED_DELIVERIES=1000;
const MAX_IDEMPOTENCY=500;
const PREVIEW_LIMIT=180;
const RELAY_TEXT_LIMIT=6000;

export function makePreview(text:string,limit=PREVIEW_LIMIT):string {
 const normalized=text.replace(/\s+/g,' ').trim();
 if(!normalized)return '';
 const chars=Array.from(normalized);
 return chars.length>limit?`${chars.slice(0,limit-1).join('')}…`:normalized;
}

/** Cycle-safe walk of replyToMessageId links to identify the chain's root sender. */
export function chainOriginAgentKey(messages:Record<string,MailboxMessage>,messageId:string|null):string|undefined {
 const visited=new Set<string>();
 let current=messageId;
 let origin:string|undefined;
 while(current&&!visited.has(current)){
  visited.add(current);
  const msg=messages[current];
  if(!msg)break;
  origin=msg.senderAgentKey;
  current=msg.replyToMessageId;
 }
 return origin;
}

/** Resolves either a canonical messageId or a deliveryId to its messageId. */
export function resolveReplyMessageId(doc:MailboxDocState,ref:string|null|undefined):string|null {
 const trimmed=ref?.trim();
 if(!trimmed)return null;
 if(doc.messages[trimmed])return trimmed;
 const delivery=doc.deliveries[trimmed];
 if(delivery&&doc.messages[delivery.messageId])return delivery.messageId;
 return null;
}

export function frameIncomingMailboxMessage(params:{
 senderName:string;
 senderAgentKey:string;
 messageId:string;
 replyToMessageId:string|null;
 expectsReply:boolean;
 text:string;
}):string {
 const replyLine=params.replyToMessageId?`\nReplying to message: ${params.replyToMessageId}`:'';
 if(params.expectsReply){
  return [
   `[Agent message from ${params.senderName} | agentId: ${params.senderAgentKey} | messageId: ${params.messageId}]${replyLine}`,
   params.text,
   `[OpenBot-style handoff] Complete the request, then reply to ${params.senderName} using send_agent_message with recipientAgentIds=["${params.senderAgentKey}"], replyToMessageId="${params.messageId}", expectsReply=false.`,
  ].join('\n\n');
 }
 return [
  `[Agent update from ${params.senderName} | agentId: ${params.senderAgentKey} | messageId: ${params.messageId}]${replyLine}`,
  params.text,
  `[OpenBot-style handoff] This update needs no reply or acknowledgement back to ${params.senderName}. Use it to continue or inform the user naturally.`,
 ].join('\n\n');
}

function pruneMailbox(doc:MailboxDocState){
 const msgKeys=Object.keys(doc.messages);
 if(msgKeys.length>MAX_STORED_MESSAGES){
  msgKeys
   .sort((a,b)=>(doc.messages[a]?.createdAt??0)-(doc.messages[b]?.createdAt??0))
   .slice(0,msgKeys.length-MAX_STORED_MESSAGES)
   .forEach(k=>{delete doc.messages[k];});
 }
 const delKeys=Object.keys(doc.deliveries);
 if(delKeys.length>MAX_STORED_DELIVERIES){
  delKeys
   .sort((a,b)=>(doc.deliveries[a]?.createdAt??0)-(doc.deliveries[b]?.createdAt??0))
   .slice(0,delKeys.length-MAX_STORED_DELIVERIES)
   .forEach(k=>{delete doc.deliveries[k];});
 }
 const idemKeys=Object.keys(doc.idempotency);
 if(idemKeys.length>MAX_IDEMPOTENCY){
  idemKeys.slice(0,idemKeys.length-MAX_IDEMPOTENCY).forEach(k=>{delete doc.idempotency[k];});
 }
}

async function resolveConversationIdentity(tx:Tx,conversationId:ConversationId):Promise<{key:string;name:string;builtin:boolean}> {
 const snapshot=(await tx.doc(AgentStartSnapshot,conversationId)).profile;
 if(snapshot)return {key:snapshot.id,name:snapshot.name,builtin:false};
 return {key:'bob',name:'Bob',builtin:true};
}

/** Finds an agent's singular active persistent root chat, or creates one on demand. */
async function findOrCreateAgentChat(
 tx:Tx,
 state:State,
 models:Models,
 libraryId:ConversationId,
 targetKey:string,
 profile:AgentProfile|null,
):Promise<ConversationId> {
 let cursor:import('@earendil-works/pi-durable').Cursor|undefined;
 for(let batch=0;batch<6;batch++){
  const page=await tx.scanConversations({order:'descending'},50,cursor);
  for(const record of page.items){
   if(record.id===libraryId||record.owner)continue;
   const ui=await tx.doc(SessionUI,record.id);
   if(ui.trashed||ui.archived)continue;
   if(await retiredInTransaction(tx,record.id))continue;
   const snap=(await tx.doc(AgentStartSnapshot,record.id)).profile;
   if(targetKey==='bob'){
    if(!snap)return record.id;
   }else if(snap?.id===targetKey){
    return record.id;
   }
  }
  cursor=page.next;
  if(!cursor)break;
 }
 const selected=profile?.route
  ?{provider:profile.route.provider,modelId:profile.route.model}
  :state.get<{provider:string;modelId:string}>('model');
 if(selected&&isRetiredProvider(selected.provider))throw Error('Agent model provider is retired');
 const defaultThinking=Configure.shape.thinkingLevel.parse(state.get('thinkingLevel'));
 const supported=selected?models.getModel(selected.provider,selected.modelId):undefined;
 const thinking=profile?.route?.reasoning??(defaultThinking&&supported&&getSupportedThinkingLevels(supported).includes(defaultThinking)?defaultThinking:undefined);
 const created=await tx.createConversation({ownership:{kind:'ownerless'}});
 await configure(tx,created.id,{
  ...(selected?{model:selected}:{}),
  ...(thinking?{thinkingLevel:thinking}:{}),
  cwd:state.get('cwd'),
  ...(profile?.instructions?{instructions:profile.instructions}:{}),
 });
 (await tx.doc(ChatMeta,created.id)).title=profile?profile.name:'Bob';
 if(profile)(await tx.doc(AgentStartSnapshot,created.id)).profile=JSON.parse(JSON.stringify(profile));
 return created.id;
}

function extractEntryText(entry:{model?:readonly {role?:string;content?:unknown}[]}):string {
 if(!entry.model?.length)return '';
 const parts:string[]=[];
 for(const m of entry.model){
  if(m.role!=='assistant')continue;
  if(typeof m.content==='string'&&m.content.trim()){parts.push(m.content.trim());continue;}
  if(Array.isArray(m.content)){
   for(const block of m.content){
    if(block&&typeof block==='object'&&'type' in block&&block.type==='text'&&'text' in block&&typeof block.text==='string'&&block.text.trim()){
     parts.push(block.text.trim());
    }
   }
  }
 }
 return parts.join('\n').trim();
}

type WatcherInput={
 libraryId:ConversationId;
 deliveryId:string;
 messageId:string;
 submissionId:SubmissionId;
 externalRunId?:string;
 senderConversationId:ConversationId;
 senderAgentKey:string;
 senderName:string;
 recipientConversationId:ConversationId;
 recipientAgentKey:string;
 recipientName:string;
};

type WatcherCheckpoint={phase:'watch'};

type MailboxChatRuntime=Pick<ReturnType<typeof createChatRuntime>,'submitMailboxTurn'>;

function createMailboxDeliveryWatcher(getHarness:()=>Harness,getChatRuntime?:()=>MailboxChatRuntime|undefined){
 return defineTask<WatcherInput,WatcherCheckpoint,null>({
  name:'bob.mailbox-delivery-watcher',
  version:1,
  initial:()=>({phase:'watch'}),
  phases:{
   watch:async(task,runtime,context)=>{
    const input=task.input;
    const recipientChat=await runtime.conversation(input.recipientConversationId,context);
    const senderChat=await runtime.conversation(input.senderConversationId,context);
    if(!recipientChat||!senderChat){
     await runtime.commit(async tx=>{
      const mailbox=await tx.doc(AgentMailbox,input.libraryId);
      const del=mailbox.deliveries[input.deliveryId];
      if(del&&del.state!=='replied'){
       del.state='failed';
       del.error='Conversation unavailable';
       del.updatedAt=runtime.now();
      }
      return {status:'terminal',outcome:{status:'completed',result:null}};
     },context);
     return;
    }

    type Decision={done:false;sleepMs:number}|{done:true;status:'already'|'relay'}|{done:true;status:'failed';error:string};
    let decision={done:true,status:'already'} as Decision;
    await runtime.commit(async tx=>{
     const mailbox=await tx.doc(AgentMailbox,input.libraryId);
     const del=mailbox.deliveries[input.deliveryId];
     if(!del||del.state==='replied'||del.state==='failed'){
      decision={done:true,status:'already'};
      return {status:'terminal',outcome:{status:'completed',result:null}};
     }
     if(input.externalRunId){
      const rtDoc=await tx.doc(ChatRuntime,input.recipientConversationId);
      if(rtDoc.activeRun?.id===input.externalRunId&&rtDoc.activeRun.status==='running'){
       if(del.state!=='working'){del.state='working';del.updatedAt=runtime.now();}
       decision={done:false,sleepMs:100};
       return {status:'sleeping',until:runtime.now()+100,checkpoint:{phase:'watch'}};
      }
      if(rtDoc.lastRun?.id===input.externalRunId){
       if(rtDoc.lastRun.status!=='completed'){
        del.state='failed';
        del.error=rtDoc.lastRun.error??`Agent run ended with status ${rtDoc.lastRun.status}`;
        del.updatedAt=runtime.now();
        decision={done:true,status:'failed',error:del.error};
        return undefined;
       }
      }else if(rtDoc.activeRun?.status==='running'){
       decision={done:false,sleepMs:100};
       return {status:'sleeping',until:runtime.now()+100,checkpoint:{phase:'watch'}};
      }else{
       del.state='failed';
       del.error='External runtime stopped before completing';
       del.updatedAt=runtime.now();
       decision={done:true,status:'failed',error:del.error};
       return undefined;
      }
     }else{
      const receipt=await tx.submission(input.submissionId);
      if(!receipt){
       del.state='failed';
       del.error='Delivery receipt missing';
       del.updatedAt=runtime.now();
       decision={done:true,status:'failed',error:'Delivery receipt missing'};
       return undefined;
      }
      if(receipt.status==='queued'){
       decision={done:false,sleepMs:50};
       return {status:'sleeping',until:runtime.now()+50,checkpoint:{phase:'watch'}};
      }
      if(receipt.status==='placed'){
       if(del.state!=='working'){del.state='working';del.updatedAt=runtime.now();}
       decision={done:false,sleepMs:100};
       return {status:'sleeping',until:runtime.now()+100,checkpoint:{phase:'watch'}};
      }
      if(receipt.status!=='done'){
       del.state='failed';
       del.error=`Delivery ended with status ${receipt.status}`;
       del.updatedAt=runtime.now();
       decision={done:true,status:'failed',error:del.error};
       return undefined;
      }
     }
     const explicitReply=Object.values(mailbox.messages).find(
      m=>m.replyToMessageId===input.messageId&&m.senderAgentKey===input.recipientAgentKey,
     );
     if(explicitReply){
      del.state='replied';
      del.replyMessageId=explicitReply.id;
      del.preview=makePreview(explicitReply.text);
      del.updatedAt=runtime.now();
      decision={done:true,status:'already'};
      return {status:'terminal',outcome:{status:'completed',result:null}};
     }
     if(chainOriginAgentKey(mailbox.messages,input.messageId)===input.recipientAgentKey){
      del.state='replied';
      del.updatedAt=runtime.now();
      decision={done:true,status:'already'};
      return {status:'terminal',outcome:{status:'completed',result:null}};
     }
     decision={done:true,status:'relay'};
     return undefined;
    },context);

    if(!decision.done||decision.status==='already')return;
    const settled=decision;

    let relayText='';
    if(settled.status==='relay'){
     const fullRecipient=await getHarness().conversation(input.recipientConversationId,context);
     const recent=await fullRecipient?.entries({order:'descending'},12,undefined,context);
     for(const entry of recent?.items??[]){
      if(entry.kind==='bob.agent-exchange'){
       const data=entry.data as Partial<AgentExchangeEntryData>|undefined;
       if(data?.messageId===input.messageId)break;
      }
      const extracted=extractEntryText(entry);
      if(extracted){relayText=extracted.slice(0,RELAY_TEXT_LIMIT);break;}
     }
    }

    let externalRelay:{runtime:ExternalRuntimeId;text:string;requestId:string;entry:{kind:string;data:AgentExchangeEntryData}}|undefined;
    await runtime.commit(async tx=>{
     const mailbox=await tx.doc(AgentMailbox,input.libraryId);
     const del=mailbox.deliveries[input.deliveryId];
     const now=runtime.now();
     if(!del||del.state==='replied'){
      return {status:'terminal',outcome:{status:'completed',result:null}};
     }
     const senderRuntime=(await tx.doc(ChatRuntime,input.senderConversationId)).runtime;
     const useExternalSender=(senderRuntime==='agy'||senderRuntime==='omp')&&Boolean(getChatRuntime?.());
     if(settled.status==='relay'&&relayText){
      const replyId=randomUUID();
      const replyDeliveryId=randomUUID();
      mailbox.messages[replyId]={
       id:replyId,
       senderAgentKey:input.recipientAgentKey,
       senderName:input.recipientName,
       senderConversationId:input.recipientConversationId,
       recipientAgentKeys:[input.senderAgentKey],
       text:relayText,
       replyToMessageId:input.messageId,
       expectsReply:false,
       createdAt:now,
      };
      mailbox.deliveries[replyDeliveryId]={
       id:replyDeliveryId,
       messageId:replyId,
       senderAgentKey:input.recipientAgentKey,
       senderName:input.recipientName,
       senderConversationId:input.recipientConversationId,
       recipientAgentKey:input.senderAgentKey,
       recipientName:input.senderName,
       recipientConversationId:input.senderConversationId,
       expectsReply:false,
       state:'replied',
       preview:makePreview(relayText),
       createdAt:now,
       updatedAt:now,
      };
      del.state='replied';
      del.replyMessageId=replyId;
      del.preview=makePreview(relayText);
      del.updatedAt=now;
      pruneMailbox(mailbox);
      const exchangeEntry:AgentExchangeEntryData={
       direction:'incoming',
       messageId:replyId,
       replyToMessageId:input.messageId,
       expectsReply:false,
       senderAgentKey:input.recipientAgentKey,
       senderName:input.recipientName,
       senderConversationId:input.recipientConversationId,
       recipients:[{
        agentKey:input.senderAgentKey,
        name:input.senderName,
        conversationId:input.senderConversationId,
        deliveryId:replyDeliveryId,
        state:'replied',
       }],
       preview:makePreview(relayText),
       createdAt:now,
      };
      const framed=frameIncomingMailboxMessage({
       senderName:input.recipientName,
       senderAgentKey:input.recipientAgentKey,
       messageId:replyId,
       replyToMessageId:input.messageId,
       expectsReply:false,
       text:relayText,
      });
      if(useExternalSender){
       externalRelay={runtime:senderRuntime as ExternalRuntimeId,text:framed,requestId:`mailbox-relay:${input.deliveryId}`,entry:{kind:'bob.agent-exchange',data:exchangeEntry}};
      }else{
       await senderChat.admit(tx,{
        type:'input',
        content:framed,
        whenBusy:'followUp',
        requestId:`mailbox-relay:${input.deliveryId}`,
        entry:{kind:'bob.agent-exchange',data:exchangeEntry},
       });
      }
     }else{
      const errorText=settled.status==='failed'?settled.error:'Agent finished without producing a reply';
      del.state='failed';
      del.error=errorText;
      del.updatedAt=now;
      const failId=randomUUID();
      const framed=frameIncomingMailboxMessage({
       senderName:input.recipientName,
       senderAgentKey:input.recipientAgentKey,
       messageId:failId,
       replyToMessageId:input.messageId,
       expectsReply:false,
       text:`[${input.recipientName} could not complete the request: ${errorText}]`,
      });
      const exchangeEntry:AgentExchangeEntryData={
       direction:'incoming',
       messageId:failId,
       replyToMessageId:input.messageId,
       expectsReply:false,
       senderAgentKey:input.recipientAgentKey,
       senderName:input.recipientName,
       senderConversationId:input.recipientConversationId,
       recipients:[{
        agentKey:input.senderAgentKey,
        name:input.senderName,
        conversationId:input.senderConversationId,
        deliveryId:input.deliveryId,
        state:'failed',
       }],
       preview:makePreview(errorText),
       createdAt:now,
      };
      if(useExternalSender){
       externalRelay={runtime:senderRuntime as ExternalRuntimeId,text:framed,requestId:`mailbox-fail:${input.deliveryId}`,entry:{kind:'bob.agent-exchange',data:exchangeEntry}};
      }else{
       await senderChat.admit(tx,{
        type:'input',
        content:framed,
        whenBusy:'followUp',
        requestId:`mailbox-fail:${input.deliveryId}`,
        entry:{kind:'bob.agent-exchange',data:exchangeEntry},
       });
      }
     }
     return {status:'terminal',outcome:{status:'completed',result:null}};
    },context);
    if(externalRelay){
     const fullSender=await getHarness().conversation(input.senderConversationId,context);
     if(fullSender)await getChatRuntime?.()?.submitMailboxTurn(fullSender,externalRelay).catch(()=>{});
    }
   },
  },
  abort:async(_task,runtime,context)=>runtime.commit(()=>({status:'terminal',outcome:{status:'aborted'}}),context),
 });
}

export async function listAwaitingReplies(
 harness:Harness,
 libraryId:ConversationId,
 conversationId:ConversationId,
 context:Context,
):Promise<AwaitingReplyRow[]> {
 const mailbox=await harness.snapshot(AgentMailbox,libraryId,context);
 if(!mailbox)return [];
 const dismissedBefore=mailbox.dismissedByChat[String(conversationId)]??0;
 const rows:AwaitingReplyRow[]=[];
 for(const del of Object.values(mailbox.deliveries)){
  if(del.senderConversationId!==conversationId||!del.expectsReply)continue;
  const active=del.state==='asked'||del.state==='working';
  if(!active&&del.updatedAt<=dismissedBefore)continue;
  rows.push({
   deliveryId:del.id,
   messageId:del.messageId,
   agentKey:del.recipientAgentKey,
   agentName:del.recipientName,
   conversationId:del.recipientConversationId,
   state:del.state,
   ...(del.preview?{preview:del.preview}:{}),
   ...(del.error?{error:del.error}:{}),
   updatedAt:del.updatedAt,
  });
 }
 rows.sort((a,b)=>{
  const rank=(s:MailboxDeliveryState)=>s==='working'?0:s==='asked'?1:s==='failed'?2:3;
  return rank(a.state)-rank(b.state)||b.updatedAt-a.updatedAt;
 });
 return rows;
}

export async function dismissAwaitingReplies(
 harness:Harness,
 libraryId:ConversationId,
 conversationId:ConversationId,
 context:Context,
):Promise<void> {
 await harness.commit(async tx=>{
  const mailbox=await tx.doc(AgentMailbox,libraryId);
  mailbox.dismissedByChat[String(conversationId)]=Date.now();
 },context);
}

/** Direct agent-to-agent mailbox bus modeled on OpenBot's persistent singular-chat mailbox. */
export function createAgentMailbox({
 state,
 models,
 getHarness,
 getLibraryId,
 getChatRuntime,
}:{
 state:State;
 models:Models;
 getHarness:()=>Harness;
 getLibraryId:()=>ConversationId;
 getChatRuntime?:()=>MailboxChatRuntime|undefined;
}){
 const watcherTask=createMailboxDeliveryWatcher(getHarness,getChatRuntime);

 async function listAgents(context:Context){
  const h=getHarness(),libraryId=getLibraryId();
  const [profilesDoc,inspection]=await Promise.all([
   h.snapshot(AgentProfiles,libraryId,context),
   h.inspect(context),
  ]);
  const activeProfiles=Object.values(profilesDoc?.profiles??{}).filter(p=>!p.archived);
  const byKey=new Map<string,{conversationId?:ConversationId;status:string}>();
  const page=await h.commit(tx=>tx.scanConversations({order:'descending'},100),context);
  for(const record of page.items){
   if(record.id===libraryId||record.owner)continue;
   const [ui,snap]=await Promise.all([
    h.snapshot(SessionUI,record.id,context),
    h.snapshot(AgentStartSnapshot,record.id,context),
   ]);
   if(ui?.trashed||ui?.archived)continue;
   const key=snap?.profile?.id??'bob';
   if(byKey.has(key))continue;
   const live=await h.snapshot(LiveDoc,record.id,context);
   byKey.set(key,{conversationId:record.id,status:conversationAgentStatus(inspection,record.id,live)});
  }
  return [
   {
    agentId:'bob',
    name:'Bob',
    purpose:'Default agent',
    conversationId:byKey.get('bob')?.conversationId??null,
    status:byKey.get('bob')?.status??'idle',
   },
   ...activeProfiles.map(p=>({
    agentId:p.id,
    name:p.name,
    purpose:p.purpose.slice(0,300),
    conversationId:byKey.get(p.id)?.conversationId??null,
    status:byKey.get(p.id)?.status??'idle',
   })),
  ];
 }

 async function sendMessage(params:{
  senderConversationId:ConversationId;
  recipientAgentIds:string[];
  text:string;
  replyToMessageId?:string|null;
  expectsReply?:boolean;
  idempotencyKey?:string;
 },context:Context,authorize?:(tx:Tx)=>Promise<void>){
  const h=getHarness(),libraryId=getLibraryId();
  const recipientIds=[...new Set(params.recipientAgentIds.map(s=>s.trim()).filter(Boolean))];
  if(!recipientIds.length)throw Error('Specify at least one recipient agentId');
  if(recipientIds.length>MAX_RECIPIENTS)throw Error(`At most ${MAX_RECIPIENTS} recipients allowed`);
  const text=params.text.trim();
  if(!text)throw Error('Message text cannot be empty');
  const expectsReply=params.expectsReply!==false;
  const now=Date.now();

  // Once a send starts, finish recording and admitting the deliveries even
  // if the caller stops waiting. A cancelled queued send does not start.
  const deliveryContext=withoutAbortSignal(context);

  const committed=await h.commit(async tx=>{
   context.abortSignal?.throwIfAborted();
   await authorize?.(tx);
   const mailbox=await tx.doc(AgentMailbox,libraryId);
   if(params.idempotencyKey&&mailbox.idempotency[params.idempotencyKey]){
    const existingId=mailbox.idempotency[params.idempotencyKey];
    const existing=mailbox.messages[existingId];
    if(existing){
     const deliveries=Object.values(mailbox.deliveries).filter(d=>d.messageId===existingId);
     return {
      deduplicated:true as const,
      messageId:existingId,
      deliveries:deliveries.map(d=>({deliveryId:d.id,recipientAgentId:d.recipientAgentKey,recipientName:d.recipientName,conversationId:d.recipientConversationId,state:d.state})),
     };
    }
   }

   const sender=await resolveConversationIdentity(tx,params.senderConversationId);
   let resolvedReplyTo:string|null=null;
   if(params.replyToMessageId){
    resolvedReplyTo=resolveReplyMessageId(mailbox,params.replyToMessageId);
    if(!resolvedReplyTo){
     const pending=Object.values(mailbox.deliveries)
      .filter(d=>d.recipientAgentKey===sender.key&&d.expectsReply&&(d.state==='asked'||d.state==='working'))
      .map(d=>d.messageId);
     throw Error(`Unknown replyToMessageId "${params.replyToMessageId}".${pending.length?` Pending requestIds: ${pending.join(', ')}`:''}`);
    }
   }

   const profiles=(await tx.doc(AgentProfiles,libraryId)).profiles;
   const targets:{key:string;name:string;profile:AgentProfile|null}[]=[];
   for(const targetKey of recipientIds){
    if(targetKey===sender.key)throw Error('Cannot send a mailbox message to yourself');
    if(targetKey==='bob'){
     targets.push({key:'bob',name:'Bob',profile:null});
    }else{
     const profile=profiles[targetKey];
     if(!profile||profile.archived)throw Error(`Agent "${targetKey}" not found or archived`);
     targets.push({key:profile.id,name:profile.name,profile});
    }
   }

   const messageId=randomUUID();
   const preview=makePreview(text);
   const createdDeliveries:{
    deliveryId:string;
    agentKey:string;
    name:string;
    conversationId:ConversationId;
    state:MailboxDeliveryState;
   }[]=[];

   for(const target of targets){
    const targetConvId=await findOrCreateAgentChat(tx,state,models,libraryId,target.key,target.profile);
    const deliveryId=randomUUID();
    const initialState:MailboxDeliveryState=expectsReply?'asked':'replied';
    mailbox.deliveries[deliveryId]={
     id:deliveryId,
     messageId,
     senderAgentKey:sender.key,
     senderName:sender.name,
     senderConversationId:params.senderConversationId,
     recipientAgentKey:target.key,
     recipientName:target.name,
     recipientConversationId:targetConvId,
     expectsReply,
     state:initialState,
     preview,
     createdAt:now,
     updatedAt:now,
    };
    createdDeliveries.push({
     deliveryId,
     agentKey:target.key,
     name:target.name,
     conversationId:targetConvId,
     state:initialState,
    });
   }

   mailbox.messages[messageId]={
    id:messageId,
    senderAgentKey:sender.key,
    senderName:sender.name,
    senderConversationId:params.senderConversationId,
    recipientAgentKeys:targets.map(t=>t.key),
    text,
    replyToMessageId:resolvedReplyTo,
    expectsReply,
    createdAt:now,
   };
   if(params.idempotencyKey)mailbox.idempotency[params.idempotencyKey]=messageId;

   // If this message replies to an earlier incoming request, mark that delivery replied.
   if(resolvedReplyTo){
    for(const del of Object.values(mailbox.deliveries)){
     if(del.messageId===resolvedReplyTo&&del.recipientAgentKey===sender.key&&del.state!=='replied'){
      del.state='replied';
      del.replyMessageId=messageId;
      del.preview=preview;
      del.updatedAt=now;
     }
    }
   }
   pruneMailbox(mailbox);

   // Append compact outgoing exchange marker to sender's conversation.
   const outgoingEntry:AgentExchangeEntryData={
    direction:'outgoing',
    messageId,
    replyToMessageId:resolvedReplyTo,
    expectsReply,
    senderAgentKey:sender.key,
    senderName:sender.name,
    senderConversationId:params.senderConversationId,
    recipients:createdDeliveries.map(d=>({
     agentKey:d.agentKey,
     name:d.name,
     conversationId:d.conversationId,
     deliveryId:d.deliveryId,
     state:d.state,
    })),
    preview,
    createdAt:now,
   };
   await tx.appendEntry(params.senderConversationId,{kind:'bob.agent-exchange',data:outgoingEntry});

   return {
    deduplicated:false as const,
    messageId,
    sender,
    resolvedReplyTo,
    preview,
    createdDeliveries,
   };
  },deliveryContext);

  if(committed.deduplicated)return committed;

  // Admit framed incoming message into each recipient's singular persistent chat.
  for(const target of committed.createdDeliveries){
   const recipientChat=await h.conversation(target.conversationId,deliveryContext);
   if(!recipientChat)continue;
   const incomingEntry:AgentExchangeEntryData={
    direction:'incoming',
    messageId:committed.messageId,
    replyToMessageId:committed.resolvedReplyTo,
    expectsReply,
    senderAgentKey:committed.sender.key,
    senderName:committed.sender.name,
    senderConversationId:params.senderConversationId,
    recipients:[{
     agentKey:target.agentKey,
     name:target.name,
     conversationId:target.conversationId,
     deliveryId:target.deliveryId,
     state:target.state,
    }],
    preview:committed.preview,
    createdAt:now,
   };
   const framed=frameIncomingMailboxMessage({
    senderName:committed.sender.name,
    senderAgentKey:committed.sender.key,
    messageId:committed.messageId,
    replyToMessageId:committed.resolvedReplyTo,
    expectsReply,
    text,
   });
   const recipientRuntime=(await h.snapshot(ChatRuntime,target.conversationId,deliveryContext))?.runtime??'pi';
   let submissionId:SubmissionId;
   let externalRunId:string|undefined;
   if((recipientRuntime==='agy'||recipientRuntime==='omp')&&getChatRuntime?.()){
    const submitted=await getChatRuntime()!.submitMailboxTurn(recipientChat,{
     runtime:recipientRuntime,
     text:framed,
     requestId:`mailbox-delivery:${target.deliveryId}`,
     entry:{kind:'bob.agent-exchange',data:incomingEntry},
    });
    submissionId=submitted.submissionId;
    externalRunId=submitted.runId;
   }else{
    const submission=await recipientChat.submit({
     type:'input',
     content:framed,
     whenBusy:'followUp',
     requestId:`mailbox-delivery:${target.deliveryId}`,
     entry:{kind:'bob.agent-exchange',data:incomingEntry},
    },deliveryContext);
    submissionId=submission.id;
   }
   if(expectsReply){
    const senderChat=await h.conversation(params.senderConversationId,deliveryContext);
    if(senderChat){
     await senderChat.commit(async tx=>{
      await tx.createTask(watcherTask,{
       libraryId,
       deliveryId:target.deliveryId,
       messageId:committed.messageId,
       submissionId,
       ...(externalRunId?{externalRunId}:{}),
       senderConversationId:params.senderConversationId,
       senderAgentKey:committed.sender.key,
       senderName:committed.sender.name,
       recipientConversationId:target.conversationId,
       recipientAgentKey:target.agentKey,
       recipientName:target.name,
      },{ownership:{kind:'conversation'},background:true});
     },deliveryContext);
    }
   }
  }

  return {
   deduplicated:false,
   messageId:committed.messageId,
   deliveries:committed.createdDeliveries.map(d=>({
    deliveryId:d.deliveryId,
    recipientAgentId:d.agentKey,
    recipientName:d.name,
    conversationId:d.conversationId,
    state:d.state,
   })),
  };
 }

 const listTool=defineTool({
  name:'list_agents',
  description:'List all available local Bob agents (including Bob and saved agent profiles), their purposes, persistent conversation IDs, and live idle/working status.',
  parameters:schema.obj({},{open:false}),
  replay:'safe',
  executionMode:'parallel',
  execute:async(_args,api,context)=>{
   await api.commit(tx=>proveAcpMailboxCall(tx,api.conversationId,api.taskId,'list_agents'),context);
   const agents=await listAgents(context);
   await api.commit(tx=>proveAcpMailboxCall(tx,api.conversationId,api.taskId,'list_agents'),context);
   return {output:[{type:'text' as const,text:JSON.stringify({agents})}]};
  },
 });

 const sendParameters=schema.obj({
  recipientAgentIds:schema.arr(schema.str({minLength:1,maxLength:128}),{minItems:1,maxItems:MAX_RECIPIENTS}),
  text:schema.str({minLength:1,maxLength:20000}),
  replyToMessageId:schema.opt(schema.str({minLength:1,maxLength:128})),
  expectsReply:schema.opt(schema.bool()),
 },{open:false});
 const trimmedSendArgs=z.object({
  recipientAgentIds:z.array(z.string().trim().min(1)).min(1).max(MAX_RECIPIENTS),
  text:z.string().trim().min(1).max(20000),
  replyToMessageId:z.string().trim().min(1).optional(),
  expectsReply:z.boolean().optional(),
 });
 async function sendToolMessage(senderConversationId:ConversationId,args:schema.Static<typeof sendParameters>,context:Context,idempotencyKey?:string,authorize?:(tx:Tx)=>Promise<void>){
  return sendMessage({senderConversationId,...trimmedSendArgs.parse(args),idempotencyKey},context,authorize);
 }

 const sendTool=defineTool({
  name:'send_agent_message',
  description:'Send a direct message in the recipient’s persistent Bob chat. Call list_agents first, then pass the returned agentId strings in recipientAgentIds (an array even for one recipient) and the message in text. Set expectsReply=false for replies or one-way updates.',
  parameters:sendParameters,
  replay:'unsafe',
  executionMode:'sequential',
  execute:async(args,api,context)=>{
   const result=await sendToolMessage(api.conversationId,args,context,`tool:${api.conversationId}:${api.taskId}`,async tx=>{await proveAcpMailboxCall(tx,api.conversationId,api.taskId,'send_agent_message');});
   return {output:[{type:'text' as const,text:JSON.stringify(result)}]};
  },
 });

 const extension=defineExtension({
  name:'bob.agent-mailbox',
  tools:[listTool,sendTool],
  tasks:[watcherTask],
 });
 const mcpTools=[listTool,sendTool].map(({name,description,parameters})=>({name,description,inputSchema:{...parameters,type:'object' as const}}));
 const listArgs=schema.compile(listTool.parameters);
 const sendArgs=schema.compile(sendParameters);
 async function callMcpTool(chatId:ConversationId,name:string,args:unknown,signal:AbortSignal,authorize?:(tx:Tx)=>Promise<void>){
  const context=withAbortSignal(signal,BACKGROUND_CONTEXT);
  if(authorize)await getHarness().commit(authorize,context);
  if(name===listTool.name){
   if(!listArgs.check(args))throw Error('list_agents takes no arguments');
   return JSON.stringify({agents:await listAgents(context)});
  }
  if(name===sendTool.name){
   if(!sendArgs.check(args))throw Error('Use {"recipientAgentIds":["<agentId from list_agents>"],"text":"<message>"}. Only replyToMessageId and expectsReply are optional.');
   return JSON.stringify(await sendToolMessage(chatId,args,context,undefined,authorize));
  }
  throw Error(`Unknown mailbox tool: ${name}`);
 }

 return {
  extension,
  mcpTools,
  callMcpTool,
  listAgents,
  sendMessage,
  listAwaitingReplies:(conversationId:ConversationId,context:Context)=>listAwaitingReplies(getHarness(),getLibraryId(),conversationId,context),
  dismissAwaitingReplies:(conversationId:ConversationId,context:Context)=>dismissAwaitingReplies(getHarness(),getLibraryId(),conversationId,context),
 };
}

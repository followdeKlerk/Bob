import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {LiveDoc,ProviderDoc,type ConversationId,type TaskId,type Tx} from '@earendil-works/pi-durable';
import type {Provider} from '@earendil-works/pi-ai/models';
import type {Message,TranscriptContext} from '@earendil-works/pi-ai';
import {OwnerInputReceipts} from './owner-input-proof.js';
import {hash,type State} from './state.js';
import type {AgentCatalogueEntry} from './agent-profiles.js';

const marker='bob.catalogue.sealed.v1.';
const unavailable='[Agent catalogue result unavailable; call agent_catalogue again.]';
const originalProvider=Symbol('catalogue-original-provider');
export type CatalogueWitness={deviceId:string;pairing:string};

/** In-memory AEAD key: restart intentionally invalidates old results. The result
 * is bound to the native provider session, call and task, and never persisted
 * in plaintext. Only a canonical tool-result is hydrated at adapter handoff. */
export function createCatalogueHandoffFence(state?:State){
 const key=randomBytes(32),checks=new WeakMap<AbortSignal,()=>void>();
 const grants=new WeakMap<object,{session:string;digest:string;witnesses:{deviceId:string;pairing:string}[]}>();
 function hydrate(context:TranscriptContext,sessionId:string|undefined,signal?:AbortSignal):TranscriptContext{
  const digest=hash(JSON.stringify(context.messages));
  return {...context,messages:context.messages.map(message=>{
   if(message.role!=='toolResult'||message.toolName!=='agent_catalogue')return message;
   const grant=grants.get(message);grants.delete(message);
   return {...message,content:message.content.map(block=>{
    if(block.type!=='text')return block;
    if(!block.text.startsWith(marker))return {...block,text:unavailable};
    try{
     const parts=block.text.slice(marker.length).split('.');if(parts.length!==3)throw Error();
     const [iv,tag,data]=parts.map(x=>Buffer.from(x!,'base64url'));
     if(iv!.length!==12||tag!.length!==16)throw Error();
     const decipher=createDecipheriv('aes-256-gcm',key,iv!);decipher.setAuthTag(tag!);
     const payload=JSON.parse(Buffer.concat([decipher.update(data!),decipher.final()]).toString()) as {session:string;call:string;task:string;witnesses:{deviceId:string;pairing:string}[];agents:AgentCatalogueEntry[]};
     if(signal?.aborted||!state||!sessionId||!grant||grant.session!==sessionId||grant.digest!==digest||payload.session!==sessionId||payload.call!==message.toolCallId||!payload.task||!Array.isArray(payload.witnesses)||!payload.witnesses.length||!Array.isArray(payload.agents))throw Error();
     for(const witness of [...payload.witnesses,...grant.witnesses]){const row=state.db.prepare('SELECT hash FROM devices WHERE id=? AND revoked=0').get(witness.deviceId);if(!row||hash(String(row.hash))!==witness.pairing)throw Error();}
     return {...block,text:JSON.stringify({agents:payload.agents})};
    }catch{return {...block,text:unavailable};}
   })};
  })};
 }
 return {
  bind(signal:AbortSignal,check:()=>void){checks.set(signal,check);},
  /** One-shot object-identity ticket: the native generation hook verifies the
   * current run, and the exact unchanged transcript must reach the adapter. */
  authorize(messages:readonly Message[],session:string,witnesses:{deviceId:string;pairing:string}[]){
   if(!witnesses.length)throw Error('Catalogue owner authority not proven');
   const digest=hash(JSON.stringify(messages));
   for(const message of messages)if(message.role==='toolResult'&&message.toolName==='agent_catalogue')grants.set(message,{session,digest,witnesses});
  },
  async seal(tx:Tx,source:ConversationId,task:TaskId,call:string,agents:AgentCatalogueEntry[],verifiedWitnesses?:CatalogueWitness[]){
   if(!state)throw Error('Catalogue seal requires control state');
   const live=await tx.doc(LiveDoc,source),session=(await tx.doc(ProviderDoc,source)).sessionId;
   if(!live.run?.inputs.length)throw Error('Catalogue owner authority not proven');
   const witnesses=verifiedWitnesses??await (async()=>{
    const receipts=await tx.doc(OwnerInputReceipts,source);
    return live.run!.inputs.map(id=>{const r=receipts.items.find(x=>x.submissionId===id);if(!r)throw Error('Catalogue owner authority not proven');return {deviceId:r.deviceId,pairing:r.pairing};});
   })();
   if(!witnesses.length)throw Error('Catalogue owner authority not proven');
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
   const data=Buffer.concat([cipher.update(JSON.stringify({session,call,task:String(task),witnesses,agents})),cipher.final()]);
   return marker+[iv,cipher.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');
  },
  wrap<T extends Provider>(provider:T):T{
   // A test catalog can outlive a runtime; replace its old ephemeral fence rather
   // than nesting it, which would redact results under the retired key.
   provider=((provider as T&{[originalProvider]?:T})[originalProvider]??provider);
   return {...provider,[originalProvider]:provider,
    stream(model,context,options){
     if(options?.signal)checks.get(options.signal)?.();
     return provider.stream(model,hydrate(context,options?.sessionId,options?.signal),options);
    },
    streamSimple(model,context,options){
     if(options?.signal)checks.get(options.signal)?.();
     return provider.streamSimple(model,hydrate(context,options?.sessionId,options?.signal),options);
    },
   };
  },
 };
}
export type CatalogueHandoffFence=ReturnType<typeof createCatalogueHandoffFence>;

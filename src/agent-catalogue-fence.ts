import {acpPairingCurrent} from './acp-authority.js';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {LiveDoc,ProviderDoc,type ConversationId,type TaskId,type Tx} from '@earendil-works/pi-durable';
import type {Provider} from '@earendil-works/pi-ai/models';
import type {Message,TranscriptContext} from '@earendil-works/pi-ai';
import {OwnerInputReceipts} from './owner-input-proof.js';
import {hash,type State} from './state.js';
import type {AgentCatalogueEntry} from './agent-profiles.js';

const marker='bob.catalogue.sealed.v1.';
const nestedMarker='bob.catalogue.ref.v1.';
const nestedPattern=()=>/bob\.catalogue\.ref\.v1\.[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])/g;
export function hasNestedCatalogue(message:Extract<Message,{role:'toolResult'}>){return message.toolName==='codemode'&&message.content.some(block=>block.type==='text'&&block.text.includes(nestedMarker));}
export function redactNestedCatalogue(text:string){return text.replace(nestedPattern(),'[Agent catalogue result protected]');}
const unavailable='[Agent catalogue result unavailable; call agent_catalogue again.]';
const originalProvider=Symbol('catalogue-original-provider');
export type CatalogueWitness={deviceId:string;pairing:string};

/** In-memory AEAD key: restart intentionally invalidates old results. The result
 * is bound to the native provider session, call and task, and never persisted
 * in plaintext. Only a canonical tool-result is hydrated at adapter handoff. */
export function createCatalogueHandoffFence(state?:State){
 const key=randomBytes(32),checks=new WeakMap<AbortSignal,()=>void>();
 const grants=new WeakMap<object,{session:string;digest:string;witnesses:CatalogueWitness[];inputs?:string}>();
 // The script gets a short reference, not ciphertext large enough to make
 // Codemode spill its output. Protect the backing payload with the same AEAD.
 const references=new Map<string,string>();
 const acpResults=new Map<string,{source:ConversationId;task:TaskId;runId:string;deviceId:string;pairing:string;agents:AgentCatalogueEntry[]}>();
 function hydrate(context:TranscriptContext,sessionId:string|undefined,signal?:AbortSignal):TranscriptContext{
  const digest=hash(JSON.stringify(context.messages));
  const expanded=new Set<string>();
  return {...context,messages:context.messages.map(message=>{
   if(message.role!=='toolResult'||(message.toolName!=='agent_catalogue'&&!hasNestedCatalogue(message)))return message;
   const grant=grants.get(message);grants.delete(message);
   const nested=message.toolName==='codemode',callId=message.toolCallId;
   function reveal(envelope:string|undefined){
    try{
     if(!envelope?.startsWith(marker)||signal?.aborted||!state||!sessionId||!grant||grant.session!==sessionId||grant.digest!==digest)return unavailable;
     const parts=envelope.slice(marker.length).split('.');if(parts.length!==3)return unavailable;
     const [iv,tag,data]=parts.map(x=>Buffer.from(x!,'base64url'));
     if(iv!.length!==12||tag!.length!==16)return unavailable;
     const decipher=createDecipheriv('aes-256-gcm',key,iv!);decipher.setAuthTag(tag!);
     const payload=JSON.parse(Buffer.concat([decipher.update(data!),decipher.final()]).toString()) as {session:string;call:string;task:string;witnesses:CatalogueWitness[];agents:AgentCatalogueEntry[];outer?:{call:string;inputs:string}};
     if(payload.session!==sessionId||!payload.task||!Array.isArray(payload.witnesses)||!payload.witnesses.length||!Array.isArray(payload.agents))return unavailable;
     if(nested?(!payload.outer||payload.outer.call!==callId||payload.outer.inputs!==grant.inputs):(payload.outer||payload.call!==callId))return unavailable;
     for(const witness of [...payload.witnesses,...grant.witnesses]){const row=state.db.prepare('SELECT hash FROM devices WHERE id=? AND revoked=0').get(witness.deviceId);if(!row||hash(String(row.hash))!==witness.pairing)return unavailable;}
     return JSON.stringify({agents:payload.agents});
    }catch{return unavailable;}
   }
   return {...message,content:message.content.map(block=>block.type!=='text'?block:{...block,text:nested?block.text.replace(nestedPattern(),ref=>{
    if(expanded.has(ref)||expanded.size>=4)return unavailable;
    const result=reveal(references.get(ref));
    if(result!==unavailable)expanded.add(ref);
    return result;
   }):reveal(block.text)})};
  })};
 }

 return {
  sealAcp(source:ConversationId,task:TaskId,proof:{runId:string;deviceId:string;pairing:string;nested?:boolean},agents:AgentCatalogueEntry[]){
   // Nested ACP results are deliberately opaque: no script or arbitrary copied
   // reference receives plaintext without a canonical protected outer handoff.
   const ref=proof.nested?nestedMarker+randomBytes(24).toString('base64url'):marker+randomBytes(32).toString('base64url');
   if(acpResults.size>=256)acpResults.delete(acpResults.keys().next().value!);
   acpResults.set(ref,{source,task,...proof,agents:JSON.parse(JSON.stringify(agents))});return ref;
  },
  revealAcp(ref:string,source:ConversationId,task:TaskId,proof:{runId:string;deviceId:string;pairing:string}){
   const result=acpResults.get(ref);acpResults.delete(ref);
   if(!result||result.source!==source||result.task!==task||result.runId!==proof.runId||result.deviceId!==proof.deviceId||result.pairing!==proof.pairing||!acpPairingCurrent(proof.runId,source,proof.deviceId,proof.pairing))throw Error('ACP catalogue handoff denied');
   return JSON.stringify(result.agents);
  },
  bind(signal:AbortSignal,check:()=>void){checks.set(signal,check);},
  /** One-shot object-identity ticket: the native generation hook verifies the
   * current run, and the exact unchanged transcript must reach the adapter. */
  authorize(messages:readonly Message[],session:string,witnesses:CatalogueWitness[],inputs?:string){
   if(!witnesses.length)throw Error('Catalogue owner authority not proven');
   const digest=hash(JSON.stringify(messages));
   for(const message of messages)if(message.role==='toolResult'&&(message.toolName==='agent_catalogue'||hasNestedCatalogue(message)))grants.set(message,{session,digest,witnesses,inputs});
  },
  async seal(tx:Tx,source:ConversationId,task:TaskId,call:string,agents:AgentCatalogueEntry[],verifiedWitnesses?:CatalogueWitness[],outer?:{call:string;inputs:string}){
   if(!state)throw Error('Catalogue seal requires control state');
   const live=await tx.doc(LiveDoc,source),session=(await tx.doc(ProviderDoc,source)).sessionId;
   if(!live.run?.inputs.length)throw Error('Catalogue owner authority not proven');
   const witnesses=verifiedWitnesses??await (async()=>{
    const receipts=await tx.doc(OwnerInputReceipts,source);
    return live.run!.inputs.map(id=>{const r=receipts.items.find(x=>x.submissionId===id);if(!r)throw Error('Catalogue owner authority not proven');return {deviceId:r.deviceId,pairing:r.pairing};});
   })();
   if(!witnesses.length)throw Error('Catalogue owner authority not proven');
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
   const data=Buffer.concat([cipher.update(JSON.stringify({session,call,task:String(task),witnesses,agents,...(outer?{outer:{call:outer.call,inputs:outer.inputs}}:{})})),cipher.final()]);
   const envelope=marker+[iv,cipher.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');
   if(!outer)return envelope;
   const reference=nestedMarker+randomBytes(24).toString('base64url');
   if(references.size>=256)references.delete(references.keys().next().value!);
   references.set(reference,envelope);
   return reference;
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

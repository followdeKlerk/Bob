import {proveAcpTool} from './acp-authority.js';
import {defineExtension,defineTool,hook,GenerationTask,LiveDoc,ProviderDoc,type ConversationId,type EntryRecord,type Harness,type TaskId,type Tx} from '@earendil-works/pi-durable';
import type {Context} from '@earendil-works/chord/context';
import * as schema from '@earendil-works/pi-schema';
import {AgentProfiles,type AgentCatalogueEntry} from './agent-profiles.js';
import {hasNestedCatalogue,redactNestedCatalogue,type CatalogueHandoffFence,type CatalogueWitness} from './agent-catalogue-fence.js';
import {ownerRootGenerationAuthority,type OwnerAdmissionProof} from './agent-catalogue-authority.js';
import {OwnerInputReceipts} from './owner-input-proof.js';

/** Host authorization must verify the current native tool task and all run inputs,
 * including the authenticated owner receipt, on this transaction. It must reject
 * peer, scheduled, review and unproven child runs. Never accept model-supplied IDs
 * as authority. Tool authorization alone is not a provider handoff fence. */
export type CatalogueAuthorization=(tx:Tx,source:ConversationId,task:TaskId)=>Promise<void|{call:string;inputs:string}>;

/** Authorization and the sanitized read share one Durable transaction. */
export async function readAuthorizedCatalogue(harness:Harness,library:ConversationId,source:ConversationId,task:TaskId,authorize:CatalogueAuthorization,context:Context):Promise<AgentCatalogueEntry[]>{
 return harness.commit(async tx=>{
  const book=await tx.doc(AgentProfiles,library);
  const result=Object.values(book.profiles).filter(profile=>!profile.archived)
   .map(({id,name,purpose})=>({id,name,purpose})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  // Check as late as possible. The separate control database cannot be made
  // atomic with this transaction; this is not a revocation serialization fence.
  await authorize(tx,source,task);
  return result;
 },context);
}

/** Owner-facing transcript views do not need the sealed transport token. */
export function redactCatalogueEntries<T extends EntryRecord>(entries:readonly T[]):T[]{
 return entries.map(entry=>{
  if(!entry.model?.some(message=>message.role==='toolResult'&&(message.toolName==='agent_catalogue'||hasNestedCatalogue(message))))return entry;
  return {...entry,model:entry.model.map(message=>{
   if(message.role!=='toolResult')return message;
   if(message.toolName==='agent_catalogue')return {...message,content:[{type:'text' as const,text:'[Agent catalogue result protected]'}]};
   if(hasNestedCatalogue(message))return {...message,content:message.content.map(block=>block.type==='text'?{...block,text:redactNestedCatalogue(block.text)}:block)};
   return message;
  })} as T;
 });
}

/** Local, read-only catalogue. No startup section and no spawn or remote operation. */
export function createAgentCatalogueExtension(harness:Harness|(()=>Harness),library:ConversationId|(()=>ConversationId),authorize:CatalogueAuthorization,fence:CatalogueHandoffFence,admission:OwnerAdmissionProof,ownedWitnesses?:(tx:Tx,source:ConversationId,task:TaskId,phase:'tool'|'generation')=>Promise<CatalogueWitness[]|null>){
 if(typeof authorize!=='function'||!fence||!admission)throw Error('Catalogue authorization and sealing are required');
 return defineExtension({name:'bob.agent-catalogue',hooks:[hook(GenerationTask,{beforeRequest:async(request,api,context)=>{
  if(!request.messages.some(message=>message.role==='toolResult'&&(message.toolName==='agent_catalogue'||hasNestedCatalogue(message))))return;
  const h=typeof harness==='function'?harness():harness;
  try{
   const proof=await h.commit(async tx=>{
    const owned=await ownedWitnesses?.(tx,api.conversationId,api.taskId,'generation');
    const session=(await tx.doc(ProviderDoc,api.conversationId)).sessionId;
    if(owned)return {session,witnesses:owned};
    await ownerRootGenerationAuthority(tx,api.conversationId,api.taskId,admission);
    const live=await tx.doc(LiveDoc,api.conversationId),receipts=await tx.doc(OwnerInputReceipts,api.conversationId);
    const witnesses=live.run!.inputs.map(id=>{const r=receipts.items.find(item=>item.submissionId===id);if(!r)throw Error('Missing receipt');return {deviceId:r.deviceId,pairing:r.pairing};});
    return {session,witnesses,inputs:live.run!.inputs.join(',')};
   },context);
   fence.authorize(request.messages,proof.session,proof.witnesses,proof.inputs);
  }catch{/* No current owner proof: leave sealed results opaque. */}
 }})],tools:[defineTool({
  name:'agent_catalogue',replay:'safe',executionMode:'sequential',
  description:'List local saved Agent summaries (ID, name and purpose).',
  parameters:schema.obj({},{open:false}),
  execute:async(_args,api,context)=>{
   const h=typeof harness==='function'?harness():harness,id=typeof library==='function'?library():library;
   const sealed=await h.commit(async tx=>{
    const task=await tx.task(api.taskId);
    const nested=(task?.input as {kind?:unknown}|undefined)?.kind==='nested';
    const book=await tx.doc(AgentProfiles,id);
    const agents=Object.values(book.profiles).filter(profile=>!profile.archived).map(({id,name,purpose})=>({id,name,purpose})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const acp=await proveAcpTool(tx,api.conversationId,api.taskId,'agent_catalogue');
    if(acp)return fence.sealAcp(api.conversationId,api.taskId,acp,agents);
    const owned=nested?null:await ownedWitnesses?.(tx,api.conversationId,api.taskId,'tool');
    const outer=owned?undefined:await authorize(tx,api.conversationId,api.taskId);
    if(nested&&!outer)throw Error('Catalogue owner authority not proven');
    return fence.seal(tx,api.conversationId,api.taskId,api.callId,agents,owned??undefined,outer||undefined);
   },context);
   return {output:[{type:'text' as const,text:sealed}]};
  },
 })]});
}

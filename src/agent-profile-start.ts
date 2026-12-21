import {configure,defineDoc,type ConversationId,type Cursor,type Harness} from '@earendil-works/pi-durable';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai/models';
import {z} from 'zod';
import {AgentProfiles,validateAgentProfileRoute,checkAgentRouteProof,type AgentProfile,type MutationFence} from './agent-profiles.js';
import {safeAgentMascot} from './agent-mascot.js';
import {ChatMeta} from './documents.js';
import {HttpError} from './errors.js';
import {ctx,type Runtime} from './runtime.js';
import type {State} from './state.js';
import {Configure} from './contracts.js';
import {isRetiredProvider} from './retired-chat-profile.js';
import {markNewSession} from './empty-session-cleanup.js';

// Receipts and snapshots are native documents in the same commit as creation/configuration.
export const AgentStartReceipts=defineDoc<{requests:Record<string,{profileId:string;conversationId:number}>}>({kind:'bob.agent-start-receipts',version:1,scope:'conversation',history:'latest',fork:'initial',initial:()=>({requests:{}}),checkpointWhen:()=>true});
export const AgentStartSnapshot=defineDoc<{profile:AgentProfile|null}>({kind:'bob.agent-start-snapshot',version:1,scope:'conversation',history:'latest',fork:'initial',initial:()=>({profile:null}),checkpointWhen:()=>true});
// No eviction: once full, new request IDs fail until an explicit future migration exists.
export const MAX_AGENT_START_RECEIPTS=10000;
export async function startAgentProfile(runtime:Runtime,state:State,deviceId:string,id:unknown,requestId:unknown,fence:MutationFence=()=>{},onCreated?:(receipt:string)=>void):Promise<{conversationId:number}>{
 const profileId=z.string().uuid().parse(id),request=z.string().uuid().parse(requestId),key=`${deviceId}:${request}`;
 const preflight=await runtime.harness.commit(async tx=>{
  const receipts=await tx.doc(AgentStartReceipts,runtime.library.id),prior=receipts.requests[key];
  fence();
  if(prior){if(prior.profileId!==profileId)throw new HttpError(409,'Request ID already used for another profile');return {conversationId:prior.conversationId};}
  if(Object.keys(receipts.requests).length>=MAX_AGENT_START_RECEIPTS)throw new HttpError(409,'Agent start receipt limit reached');
  const profile=(await tx.doc(AgentProfiles,runtime.library.id)).profiles[profileId];
  if(!profile||profile.archived)throw new HttpError(404,'Agent profile not found');
  fence();
  return {profile:JSON.parse(JSON.stringify(profile)) as AgentProfile};
 },ctx);
 if('conversationId' in preflight){fence();return {conversationId:preflight.conversationId!};}
 const snapshot=preflight.profile!;
 const proof=await validateAgentProfileRoute(snapshot,runtime.models);
 const started=await runtime.harness.commit(async tx=>{
  const receipts=await tx.doc(AgentStartReceipts,runtime.library.id),prior=receipts.requests[key];
  fence();
  if(prior){if(prior.profileId!==profileId)throw new HttpError(409,'Request ID already used for another profile');return {conversationId:prior.conversationId};}
  if(Object.keys(receipts.requests).length>=MAX_AGENT_START_RECEIPTS)throw new HttpError(409,'Agent start receipt limit reached');
  const profile=(await tx.doc(AgentProfiles,runtime.library.id)).profiles[profileId];
  if(!profile||profile.archived)throw new HttpError(404,'Agent profile not found');
  if(profile.revision!==snapshot.revision)throw new HttpError(409,'Agent profile changed; retry');
  checkAgentRouteProof(profile,runtime.models,proof);
  const selected=profile.route?{provider:profile.route.provider,modelId:profile.route.model}:state.get<{provider:string;modelId:string}>('model');
  if(selected&&isRetiredProvider(selected.provider))throw new HttpError(403,'This local-model integration was removed');
  const defaultThinking=Configure.shape.thinkingLevel.parse(state.get('thinkingLevel'));
  const supported=selected?runtime.models.getModel(selected.provider,selected.modelId):undefined;
  const thinking=profile.route?.reasoning??(defaultThinking&&supported&&getSupportedThinkingLevels(supported).includes(defaultThinking)?defaultThinking:undefined);
  const chat=await tx.createConversation({ownership:{kind:'ownerless'}});
  await configure(tx,chat.id,{model:selected,thinkingLevel:thinking,cwd:state.get('cwd'),instructions:profile.instructions});
  (await tx.doc(ChatMeta,chat.id)).title=profile.name;
  (await tx.doc(AgentStartSnapshot,chat.id)).profile=JSON.parse(JSON.stringify(profile));
  receipts.requests[key]={profileId,conversationId:chat.id};
  const cleanupReceipt=await markNewSession(tx,chat.id,deviceId);
  fence();
  return {conversationId:chat.id as ConversationId,cleanupReceipt};
 },ctx);
 if('cleanupReceipt' in started&&started.cleanupReceipt)onCreated?.(started.cleanupReceipt);
 return {conversationId:started.conversationId};
}

/** Delete old inline uploaded photos from conversation start snapshots once the
 * live agent profile has switched to a pixel mascot, replaced/removed its photo,
 * or been deleted. Leaves instructions, name, wisp and active photos untouched. */
export async function pruneUnusedAgentPhotos(harness:Harness,libraryId:ConversationId,targetProfileId?:string):Promise<number>{
 const profiles=(await harness.snapshot(AgentProfiles,libraryId,ctx))?.profiles??{};
 let pruned=0,cursor:Cursor|undefined;
 do{
  const page=await harness.commit(tx=>tx.scanConversations({order:'descending'},200,cursor),ctx);
  for(const conv of page.items){
   if(conv.id===libraryId)continue;
   const snap=await harness.snapshot(AgentStartSnapshot,conv.id,ctx);
   const p=snap?.profile;
   if(!p?.photo)continue;
   if(targetProfileId&&p.id!==targetProfileId)continue;
   const live=profiles[p.id];
   const stillUsed=!!live&&!safeAgentMascot(live.mascot)&&live.photo===p.photo;
   if(stillUsed)continue;
   await harness.commit(async tx=>{
    const doc=await tx.doc(AgentStartSnapshot,conv.id);
    if(doc.profile?.photo&&(!targetProfileId||doc.profile.id===targetProfileId)){
     doc.profile.photo=null;
     pruned++;
    }
   },ctx);
  }
  cursor=page.next;
 }while(cursor);
 return pruned;
}

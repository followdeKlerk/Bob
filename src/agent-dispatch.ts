import {proveAcpTool,readAcpOwnerReceipt} from './acp-authority.js';
import {configure,defineExtension,defineTool,type ConversationId,type Harness,type Tx,type TaskId} from '@earendil-works/pi-durable';
import type {Context} from '@earendil-works/chord/context';
import type {Models} from '@earendil-works/pi-ai/models';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai/models';
import * as schema from '@earendil-works/pi-schema';
import {z} from 'zod';
import type {State} from './state.js';
import {AgentProfiles,validateAgentProfileRoute,checkAgentRouteProof,type AgentProfile} from './agent-profiles.js';
import {AgentStartSnapshot} from './agent-profile-start.js';
import {ChatMeta} from './documents.js';
import {Configure} from './contracts.js';
import {isRetiredProvider,retiredInTransaction} from './retired-chat-profile.js';
import {ownerInputProof,OwnerInputReceipts} from './owner-input-proof.js';
import {DelegationBudget} from './delegation-budget.js';
import {behaviorRevision,readDelegationBehavior} from './delegation-behavior.js';
import {fingerprint} from './delegation-config.js';
import {AgentRunLedger,AgentRunOrigin,proveAgentRunTool,proveAgentRunGeneration,initializeAgentRunLedger,reserveAgentRun,authorizeAgentRunCreation,recordAgentRunCreated,beginAgentRunAbort,reconcileAbortedAgentRun} from './agent-run-ledger.js';
import {AgentRunAnchor,createAgentRunReporter} from './agent-run-delivery.js';

/** Native dispatcher; captures the invoking agent’s effective capabilities. */
export function createAgentDispatch({state,models,getHarness,getLibraryId}:{state:State;models:Models;getHarness:()=>Harness;getLibraryId:()=>ConversationId}){
 const admission=ownerInputProof(state);
 async function rootFor(tx:Tx,parent:ConversationId){
  let id=parent;
  for(let depth=0;depth<=2;depth++){
   const conversation=await tx.conversation(id);
   if(!conversation||conversation.parent||await retiredInTransaction(tx,id))throw Error('Agent lineage denied');
   if(!conversation.owner)return id;
   id=conversation.owner.conversationId;
  }
  throw Error('Agent lineage denied');
 }
 async function proof(tx:Tx,root:ConversationId){
  const budget=await tx.doc(DelegationBudget,root),owner=budget.owner;
  const config=readDelegationBehavior(state);
  if(!owner?.allow||budget.revoked||owner.adaptive!==config.enabled||owner.revision!==behaviorRevision(state)||owner.fingerprint!==fingerprint(config)||await retiredInTransaction(tx,root))throw Error('Owner admission denied');
  const submission=await tx.submissionByRequest(root,owner.requestId);
  const acp=await readAcpOwnerReceipt(tx,root,owner.requestId);
  if(acp){if(!acp.allowSubagents||acp.deviceId!==owner.deviceId||acp.clientRequestId!==owner.clientRequestId)throw Error('Owner admission denied');}
  else if(!submission||!await admission(tx,{conversationId:root,submissionId:submission.id,requestId:owner.requestId,clientRequestId:owner.clientRequestId,deviceId:owner.deviceId}))throw Error('Owner admission denied');
  return budget;
 }
 async function authorizeOrigin(tx:Tx,source:ConversationId,tool:TaskId){
  const acp=await proveAcpTool(tx,source,tool);
  if(acp)return {origin:source,deviceId:acp.deviceId};
  const origin=await proveAgentRunTool(tx,source,tool,Date.now());if(!origin)return null;
  if(await retiredInTransaction(tx,source))throw Error('Agent lineage denied');
  const budget=await proof(tx,origin.root);return {origin:origin.root,deviceId:budget.owner!.deviceId};
 }
 async function catalogueWitnesses(tx:Tx,source:ConversationId,task:TaskId,phase:'tool'|'generation'){
  const now=Date.now();
  const scope=await (phase==='tool'?proveAgentRunTool(tx,source,task,now):proveAgentRunGeneration(tx,source,task,now));
  if(!scope)return null;
  if(await retiredInTransaction(tx,source))throw Error('Agent lineage denied');
  const {owner}=await proof(tx,scope.root);
  const acp=await readAcpOwnerReceipt(tx,scope.root,owner!.requestId);
  if(acp){if(!acp.allowSubagents||acp.deviceId!==owner!.deviceId||acp.clientRequestId!==owner!.clientRequestId)throw Error('Owner admission denied');return [{deviceId:acp.deviceId,pairing:acp.pairing}];}
  const receipts=await tx.doc(OwnerInputReceipts,scope.root);
  const receipt=receipts.items.find(x=>x.requestId===owner!.requestId&&x.deviceId===owner!.deviceId);
  if(!receipt)throw Error('Owner admission denied');
  return [{deviceId:receipt.deviceId,pairing:receipt.pairing}];
 }
 const reporterTask=createAgentRunReporter(proof);
 const tool=defineTool({name:'agent_dispatch',description:'Handle simple, localized, or sequential tasks directly; delegate to a locally saved Agent profile by ID only when that specialist clearly adds value. Use agent_catalogue to find profiles. Requires current owner approval. Saved Agents may delegate one more level; all work shares the owner task budget.',parameters:schema.obj({profileId:schema.str({format:'uuid'}),message:schema.str({minLength:1,maxLength:20000})},{open:false}),replay:'unsafe',executionMode:'sequential',execute:async(args,api,context)=>{
  const profileId=z.string().uuid().parse(args.profileId),message=z.string().trim().min(1).max(20000).parse(args.message),h=getHarness(),library=getLibraryId();
  const snapshot=await h.commit(async tx=>{const p=(await tx.doc(AgentProfiles,library)).profiles[profileId];if(!p||p.archived)throw Error('Agent profile unavailable');return JSON.parse(JSON.stringify(p)) as AgentProfile;},context);
  const routeProof=await validateAgentProfileRoute(snapshot,models);
  const selected=snapshot.route?{provider:snapshot.route.provider,modelId:snapshot.route.model}:state.get<{provider:string;modelId:string}>('model');
  if(!selected||isRetiredProvider(selected.provider)||!models.getModel(selected.provider,selected.modelId))throw Error('Agent model unavailable');
  const def=Configure.shape.thinkingLevel.parse(state.get('thinkingLevel')),model=models.getModel(selected.provider,selected.modelId)!;
  const thinking=snapshot.route?.reasoning??(def&&getSupportedThinkingLevels(model).includes(def)?def:undefined);
  const effective=await api.agent(context);
  const enabled=[...new Map([...effective.callable,...effective.tools,...effective.deferred].map(t=>[t.name,t])).values()];
  const edge=String(api.taskId),now=Date.now();
  const child=await api.commit(async tx=>{
   const acp=await proveAcpTool(tx,api.conversationId,api.taskId,'agent_dispatch');
   const root=await rootFor(tx,api.conversationId),budget=await proof(tx,root),doc=await tx.doc(AgentRunLedger,root);
   const profile=(await tx.doc(AgentProfiles,library)).profiles[profileId];
   if(!profile||profile.archived||profile.revision!==snapshot.revision||JSON.stringify(profile)!==JSON.stringify(snapshot))throw Error('Agent profile changed; retry');
   checkAgentRouteProof(profile,models,routeProof);
   if(!doc.root||doc.root.epoch!==budget.epoch){if(root!==api.conversationId)throw Error('Agent root missing');const config=readDelegationBehavior(state),start=(await tx.doc(AgentStartSnapshot,root)).profile;
    await initializeAgentRunLedger(tx,{conversation:root,task:api.taskId,epoch:budget.epoch,request:budget.owner!.requestId,...(acp?{acpRun:acp.runId}:{}),expires:now+60*60*1000,maxActive:config.maxActive,maxDispatches:config.maxDispatches,...(start?{profile:start.id}:{})},now);
   }
   const rootTask=(await tx.doc(AgentRunLedger,root)).root!.task;
   await reserveAgentRun(tx,root,rootTask,{id:edge,parent:api.conversationId,parentTask:api.taskId,profile:profileId},now);
   await authorizeAgentRunCreation(tx,root,rootTask,edge,Date.now());
   const anchor=await tx.createTask(AgentRunAnchor,null,{ownership:{kind:'conversation'},background:true});
   const created=await tx.createConversation({ownership:{kind:'task',taskId:anchor}});
   await configure(tx,created.id,{model:selected,thinkingLevel:thinking,cwd:state.get('cwd'),instructions:snapshot.instructions,extensions:effective.extensions,tools:enabled,modelTools:effective.tools});
   (await tx.doc(ChatMeta,created.id)).title=snapshot.name;
   (await tx.doc(AgentStartSnapshot,created.id)).profile=snapshot;
   Object.assign(await tx.doc(AgentRunOrigin,created.id),{root,edge});
   const reporter=await tx.createTask(reporterTask,{root,rootTask,edge,child:created.id,message},{ownership:{kind:'conversation'},background:true});
   await recordAgentRunCreated(tx,root,rootTask,edge,created.id,anchor,reporter);
   return created.id;
  },context);
  return {output:[{type:'text' as const,text:JSON.stringify({started:true,child})}]};
 }});
 const extension=defineExtension({name:'bob.agent-dispatch',tools:[tool],tasks:[AgentRunAnchor,reporterTask]});
 async function abortRoot(root:ConversationId,context:Context){
  const h=getHarness(),chat=await h.conversation(root,context);if(!chat)throw Error('Agent root missing');
  const task=await h.commit(tx=>beginAgentRunAbort(tx,root),context);
  await chat.abort(context,{background:true});
  if(task!==undefined)await h.commit(tx=>reconcileAbortedAgentRun(tx,root,task),context);
 }
 return {extension,authorizeOrigin,catalogueWitnesses,abortRoot};
}

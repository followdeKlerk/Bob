import {LiveDoc,NestedCallDoc,type ConversationId,type SubmissionId,type TaskId,type Tx} from '@earendil-works/pi-durable';
import type {CatalogueAuthorization} from './agent-catalogue.js';
import {retiredInTransaction} from './retired-chat-profile.js';

/** Read a durable authenticated admission receipt binding these values to the
 * actual accepted submission, and reject revoked or changed pairings at use.
 * A request ID, model text, or delegation budget alone is not a receipt. */
export type OwnerAdmissionProof=(tx:Tx,proof:{conversationId:ConversationId;submissionId:SubmissionId;requestId:string;clientRequestId:string;deviceId:string})=>Promise<boolean>;
const denied=()=>{throw Error('Catalogue owner authority not proven');};

/** Native root-tool proof. The separate provider handoff fence rechecks pairing
 * because the control database and Durable do not share a transaction. */
export async function ownerRootGenerationAuthority(tx:Tx,conversationId:ConversationId,generationId:TaskId,admission:OwnerAdmissionProof){
  const conversation=await tx.conversation(conversationId);
  if(!conversation||conversation.owner||conversation.parent||await retiredInTransaction(tx,conversationId))return denied();
  const live=await tx.doc(LiveDoc,conversationId),run=live.run;
  if(!run||run.taskId!==generationId||run.afterRun||!run.inputs.length||new Set(run.inputs).size!==run.inputs.length)return denied();
  const generation=await tx.task(generationId);
  if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==conversationId||generation.owner!==undefined||generation.background||generation.abortRequested||generation.abortReason||generation.state.status!=='running')return denied();
  for(const id of run.inputs){
   const submission=await tx.submission(id);
   if(!submission||submission.conversationId!==conversationId||submission.type!=='input'||submission.status!=='placed'||!submission.requestId)return denied();
   const entry=await tx.entry(submission.entry),data=entry?.data as {requestId?:unknown}|undefined;
   if(!entry||entry.conversationId!==conversationId||entry.kind!=='bob.user'||typeof data?.requestId!=='string'||!data.requestId)return denied();
   const suffix=`:${data.requestId}`,prefix='device:';
   if(!submission.requestId.startsWith(prefix)||!submission.requestId.endsWith(suffix))return denied();
   const deviceId=submission.requestId.slice(prefix.length,-suffix.length);
   if(!deviceId||!await admission(tx,{conversationId,submissionId:id,requestId:submission.requestId,clientRequestId:data.requestId,deviceId}))return denied();
  }
}

export function ownerRootCatalogueAuthority(admission:OwnerAdmissionProof,toolName='agent_catalogue'):CatalogueAuthorization{
 if(typeof admission!=='function')throw Error('Owner admission proof required');
 return async(tx,conversationId,taskId)=>{
  const conversation=await tx.conversation(conversationId);
  // Forked conversations can inherit unproven child/context history; no lineage
  // authority is implemented here, even if the fork itself is ownerless.
  if(!conversation||conversation.owner||conversation.parent||await retiredInTransaction(tx,conversationId))return denied();
  const live=await tx.doc(LiveDoc,conversationId),run=live.run;
  if(!run||run.afterRun||!run.inputs.length||new Set(run.inputs).size!==run.inputs.length)return denied();
  const task=await tx.task(taskId),generation=await tx.task(run.taskId);
  if(!task||task.kind!=='pi.tool'||task.conversationId!==conversationId||task.abortRequested||task.abortReason||task.state.status!=='running')return denied();
  if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==conversationId||generation.owner!==undefined||generation.background||generation.abortRequested||generation.abortReason||generation.state.status!=='waiting')return denied();
  const child=task.input as {kind?:unknown;parent?:TaskId;parentCallId?:unknown;key?:unknown;call?:{name?:unknown}};
  let outer=task;
  if(child.kind==='nested'){
   if(!child.parent||typeof child.key!=='string'||!/^c[1-9][0-9]*$/.test(child.key)||child.call?.name!==toolName||task.owner!==child.parent)return denied();
   const parent=await tx.task(child.parent);
   if(!parent||parent.kind!=='pi.tool'||parent.conversationId!==conversationId||parent.abortRequested||parent.abortReason||parent.state.status!=='running')return denied();
   if((await tx.doc(NestedCallDoc,child.parent,child.key,null)).taskId!==taskId)return denied();
   outer=parent;
  }
  if(outer.owner!==run.taskId)return denied();
  const input=outer.input as {kind?:unknown;assistant?:unknown;callId?:unknown};
  const checkpoint=generation.state.checkpoint as {phase?:unknown;assistant?:unknown;tools?:unknown};
  if(input?.kind!=='model'||typeof input.callId!=='string'||checkpoint?.phase!=='tools'||checkpoint.assistant!==input.assistant||!Array.isArray(checkpoint.tools)||!checkpoint.tools.includes(outer.id))return denied();
  if(child.kind==='nested'&&child.parentCallId!==input.callId)return denied();
  if(!live.tools?.some(slot=>slot.taskId===outer.id&&slot.name===(child.kind==='nested'?'codemode':toolName)&&slot.callId===input.callId&&!slot.unoffered))return denied();
  for(const id of run.inputs){
   const submission=await tx.submission(id);
   if(!submission||submission.conversationId!==conversationId||submission.type!=='input'||submission.status!=='placed'||!submission.requestId)return denied();
   const entry=await tx.entry(submission.entry),data=entry?.data as {requestId?:unknown}|undefined;
   if(!entry||entry.conversationId!==conversationId||entry.kind!=='bob.user'||typeof data?.requestId!=='string'||!data.requestId)return denied();
   const suffix=`:${data.requestId}`,prefix='device:';
   if(!submission.requestId.startsWith(prefix)||!submission.requestId.endsWith(suffix))return denied();
   const deviceId=submission.requestId.slice(prefix.length,-suffix.length);
   if(!deviceId||!await admission(tx,{conversationId,submissionId:id,requestId:submission.requestId,clientRequestId:data.requestId,deviceId}))return denied();
  }
  if(child.kind==='nested')return {call:input.callId,inputs:run.inputs.join(',')};
 };
}

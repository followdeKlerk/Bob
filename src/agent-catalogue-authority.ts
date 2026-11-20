import {LiveDoc,type ConversationId,type SubmissionId,type TaskId,type Tx} from '@earendil-works/pi-durable';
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

export function ownerRootCatalogueAuthority(admission:OwnerAdmissionProof):CatalogueAuthorization{
 if(typeof admission!=='function')throw Error('Owner admission proof required');
 return async(tx,conversationId,taskId)=>{
  const conversation=await tx.conversation(conversationId);
  // Forked conversations can inherit unproven child/context history; no lineage
  // authority is implemented here, even if the fork itself is ownerless.
  if(!conversation||conversation.owner||conversation.parent||await retiredInTransaction(tx,conversationId))return denied();
  const live=await tx.doc(LiveDoc,conversationId),run=live.run;
  if(!run||run.afterRun||!run.inputs.length||new Set(run.inputs).size!==run.inputs.length)return denied();
  const task=await tx.task(taskId),generation=await tx.task(run.taskId);
  if(!task||task.kind!=='pi.tool'||task.conversationId!==conversationId||task.owner!==run.taskId||task.abortRequested||task.abortReason||task.state.status!=='running')return denied();
  if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==conversationId||generation.owner!==undefined||generation.background||generation.abortRequested||generation.abortReason||generation.state.status!=='waiting')return denied();
  const input=task.input as {kind?:unknown;assistant?:unknown;callId?:unknown};
  const checkpoint=generation.state.checkpoint as {phase?:unknown;assistant?:unknown;tools?:unknown};
  if(input?.kind!=='model'||checkpoint?.phase!=='tools'||checkpoint.assistant!==input.assistant||!Array.isArray(checkpoint.tools)||!checkpoint.tools.includes(taskId))return denied();
  if(!live.tools?.some(slot=>slot.taskId===taskId&&slot.name==='agent_catalogue'&&slot.callId===input.callId&&!slot.unoffered))return denied();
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
 };
}

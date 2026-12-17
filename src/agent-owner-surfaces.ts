import {HttpError} from './errors.js';
import {createHash} from 'node:crypto';
import {defineDoc,defineExtension,wrapTool,type ConversationId,type TaskId,type EntryId,type Tx,type Harness,type Extension} from '@earendil-works/pi-durable';
import type {Context} from '@earendil-works/chord/context';
import {Questions} from '@bob-local/core/documents';
import {QuestionChoices} from '@bob-local/resources';
import {z} from 'zod';
import type {State} from './state.js';
import {sendFile} from './send-file.js';
import {assertAgentToolOrigin,type AgentToolOriginResolver} from './agent-tool-origin.js';
import {maintenancePort,updateStatus} from './maintenance-port.js';

const questionInput=z.object({question:z.string().min(1).max(4000),options:z.array(z.string().min(1).max(160)).min(2).max(8).optional(),multiple:z.boolean().optional()}).passthrough().superRefine((v,c)=>{if(v.options&&new Set(v.options).size!==v.options.length)c.addIssue({code:'custom',message:'Question options must be distinct'});});

const AgentPendingQuestion=defineDoc<{pending?:{id:string;source:ConversationId;tool:TaskId;hash:string;entry?:EntryId}}>({kind:'bob.agent-pending-question',version:1,scope:'conversation',history:'latest',fork:'initial',initial:()=>({}),checkpointWhen:()=>true});
const AgentQuestionReceipt=defineDoc<{hash?:string;origin?:ConversationId}>({kind:'bob.agent-question-receipt',version:1,scope:'task',initial:()=>({}),checkpointWhen:()=>true});
type Invocation={source:ConversationId;tool:TaskId};
type Origin={origin:ConversationId;deviceId:string};
async function guard(tx:Tx,resolver:AgentToolOriginResolver,invocation:Invocation,origin:Origin){await assertAgentToolOrigin(tx,resolver,invocation.source,invocation.tool,origin);}

/** A file is snapshotted privately first, then published by a guarded native submission. */
export async function agentSendFile(state:State,h:Harness,source:ConversationId,tool:TaskId,input:unknown,context:Context,resolver:AgentToolOriginResolver){
 context.abortSignal?.throwIfAborted();const chat=await h.conversation(source,context);if(!chat)throw Error('Source conversation unavailable');
 const origin=await chat.commit(tx=>resolver(tx,source,tool),context);
 if(!origin)return sendFile(state,chat,String(tool),input,context);
 const target=await h.conversation(origin.origin,context);if(!target)throw Error('Origin conversation unavailable');
 return sendFile(state,target,String(tool),input,context,tx=>guard(tx,resolver,{source,tool},origin));
}

/** Child questions are handed to the root. Answering is a NEW owner input: the
 * root handles it, and the old child is not resumed or given the answer. */
export async function publishAgentQuestion(tx:Tx,invocation:Invocation,origin:Origin,input:unknown,resolver:AgentToolOriginResolver){
 const args=questionInput.parse(input);await guard(tx,resolver,invocation,origin);
 const id=String(invocation.tool),hash=createHash('sha256').update(JSON.stringify({question:args.question,options:args.options??[],multiple:args.multiple??false})).digest('hex');
 const receipt=await tx.doc(AgentQuestionReceipt,invocation.tool);
 if(receipt.hash){if(receipt.hash!==hash||receipt.origin!==origin.origin)throw Error('Question operation identity conflict');return;}
 const questions=await tx.doc(Questions,origin.origin),choices=await tx.doc(QuestionChoices,origin.origin);
 if(questions.pending)throw Error('Another question is already pending in the owner conversation');
 const pendingBook=await tx.doc(AgentPendingQuestion,origin.origin);
 pendingBook.pending={id,source:invocation.source,tool:invocation.tool,hash};
 questions.pending={id,text:args.question};choices.questionId=id;choices.options=args.options??[];choices.multiple=args.multiple??false;receipt.hash=hash;receipt.origin=origin.origin;
 const published=await tx.appendEntry(origin.origin,{kind:'bob.agent-question',data:{questionId:id,text:args.question},model:[{role:'user',content:`[A delegated helper asked the owner this question; the owner will answer in this root conversation. The helper will not automatically resume.] ${args.question}`,timestamp:Date.now()}]});
 pendingBook.pending.entry=published.id;
}

/** The guarded callback stages no Durable mutations. The idempotent journal
 * enqueue is the handoff: approval/progress remain with the origin and an
 * already accepted job is not recalled by a later abort. */
export async function agentMaintenanceRequest(state:State,source:ConversationId,tool:TaskId,action:string,target:string,context:Context,commit:<T>(fn:(tx:Tx)=>Promise<T>,context:Context)=>Promise<T>,resolver:AgentToolOriginResolver){
 context.abortSignal?.throwIfAborted();
 return commit(async tx=>{
  const origin=await resolver(tx,source,tool);if(!origin)throw Error('Agent maintenance origin required');
  context.abortSignal?.throwIfAborted();
  if(action==='status')return updateStatus(state);
  const maintenance=maintenancePort(state);if(!maintenance)throw Error('Self-update has not been installed on this backend');
  return maintenance.request(action,target,String(tool),origin.origin);
 },context);
}

/** Install these native wrappers against the resource extension; never spoof api.conversationId. */
export function agentOwnerSurfaceWrappers(resources:Extension,state:State,resolver:AgentToolOriginResolver){
 const originals=(resources.tools??[]).filter(tool=>tool.name==='ask_user'||tool.name==='self_update');
 return defineExtension({name:'bob.agent-owner-surfaces',wraps:originals.map(original=>wrapTool(original,tool=>({...tool,execute:async(args,api,context)=>{
  context.abortSignal?.throwIfAborted();
  const origin=await api.commit(tx=>resolver(tx,api.conversationId,api.taskId),context);
  if(!origin)return tool.execute(args,api,context);
  if(tool.name==='ask_user'){
   await api.commit(async tx=>{context.abortSignal?.throwIfAborted();await publishAgentQuestion(tx,{source:api.conversationId,tool:api.taskId},origin,args,resolver);},context);
   return {output:[{type:'text' as const,text:'Question presented in the owner conversation. The owner’s next answer is handled by the root; this helper will not automatically resume. End this response.'}]};
  }
  const input=args as {action:string;target?:string};
  const value=await agentMaintenanceRequest(state,api.conversationId,api.taskId,input.action,input.target??'all',context,(fn,c)=>api.commit(fn,c),resolver);
  return {output:[{type:'text' as const,text:JSON.stringify(value)}]};
 }})))});
}

/** ACP answers are new authenticated owner turns, never native Pi continuations.
 * Only the exact Bob-published question receipt may be consumed. */
export async function consumeAgentQuestion(tx:Tx,root:ConversationId,id:string){
 const book=await tx.doc(AgentPendingQuestion,root),marker=book.pending;
 const questions=await tx.doc(Questions,root),choices=await tx.doc(QuestionChoices,root);
 if(!marker||marker.id!==id||questions.pending?.id!==id||String(marker.tool)!==id||choices.questionId!==id)throw new HttpError(409,'Only the exact Bob Agent question can be answered on ACP; Pi questions require Pi');
 const task=await tx.task(marker.tool),entry=marker.entry===undefined?undefined:await tx.entry(marker.entry);
 const hash=createHash('sha256').update(JSON.stringify({question:questions.pending.text,options:choices.options??[],multiple:choices.multiple??false})).digest('hex');
 if(marker.hash!==hash||task?.kind!=='pi.tool'||task.conversationId!==marker.source||entry?.kind!=='bob.agent-question'||entry.conversationId!==root||entry.byTaskId!==marker.tool||(entry.data as {questionId?:unknown;text?:unknown})?.questionId!==id||(entry.data as {text?:unknown}).text!==questions.pending.text)throw new HttpError(409,'Agent question receipt denied');
 delete questions.pending;delete book.pending;
 choices.questionId='';choices.options=[];choices.multiple=false;
}

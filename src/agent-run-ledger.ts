import {defineDoc,InboxDoc,LiveDoc,NestedCallDoc,type ConversationId,type SubmissionId,type TaskId,type Tx} from '@earendil-works/pi-durable';
import {DelegationBudget,activeDelegationChildren,externalDelegationUsage} from './delegation-budget.js';
import {proveAcpTool,readAcpOwnerReceipt} from './acp-authority.js';

/** Only a trusted dispatcher may call these functions: arguments are
 * identities, never evidence of permission. One ledger per root conversation deliberately
 * retains at most one epoch and rotates only once all prior edges are inactive. */
type Edge={parent:ConversationId;parentTask:TaskId;profile:string;depth:number;ancestry:string[];status:'pending'|'attached'|'cancelled'|'settled';child?:ConversationId;anchor?:TaskId;reporter?:TaskId};
type Root={conversation:ConversationId;task:TaskId;epoch:number;request:string;acpRun?:string;expires:number;maxActive:number;maxDispatches:number;profile?:string;revoked:boolean;stopping?:boolean;edges:Record<string,Edge>};
export const AgentRunLedger=defineDoc<{root?:Root}>({kind:'bob.agent-run-ledger',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({})});
async function edgeIsActive(tx:Tx,e:Edge){
 if(e.status==='pending')return true;
 if(e.status!=='attached')return false;
 if(e.child===undefined||e.reporter===undefined)return true;
 const reporter=await tx.task(e.reporter);
 if(!reporter||reporter.state.status!=='terminal')return true;
 // Failed or revoked reporters do not free capacity while their child can still
 // run. The inert native ownership anchor is not itself model work.
 if((await tx.doc(LiveDoc,e.child)).run||(await tx.doc(InboxDoc,e.child)).items.length)return true;
 for(const status of ['pending','running','waiting','sleeping','completing'] as const){
  const tasks=await tx.scanTasks({conversationId:e.child,status,background:false},1);
  if(tasks.items.length)return true;
 }
 return false;
}
async function countActiveEdges(tx:Tx,edges:Edge[]){let count=0;for(const edge of edges)if(await edgeIsActive(tx,edge))count++;return count;}
/** Dispatches reset on owner rotation; previously launched work still consumes capacity. */
export async function agentRunBudgetUsage(tx:Tx,conversation:ConversationId,epoch:number){
 const root=(await tx.doc(AgentRunLedger,conversation)).root;
 if(!root)return {dispatches:0,active:0};
 const edges=Object.values(root.edges);
 return {dispatches:root.epoch===epoch?edges.length:0,active:await countActiveEdges(tx,edges)};
}
const fail=():never=>{throw Error('Agent ledger authority or lineage denied');};
const validId=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=256;
// Document maps are ordinary JSON objects: prototype property names are never dispatch keys.
const validKey=(s:string)=>validId(s)&&!Object.hasOwn(Object.prototype,s);
const get=(r:Root,key:string)=>validKey(key)&&Object.hasOwn(r.edges,key)?r.edges[key]:undefined;
async function authority(tx:Tx,r:Root,now:number){
 const budget=await tx.doc(DelegationBudget,r.conversation);
 const owner=budget.owner;
 if(r.revoked||!Number.isSafeInteger(now)||now>=r.expires||budget.revoked||budget.epoch!==r.epoch||!owner?.allow||owner.requestId!==r.request||owner.requestId!==`device:${owner.deviceId}:${owner.clientRequestId}`)return fail();
 if(r.acpRun!==undefined){
  const receipt=await readAcpOwnerReceipt(tx,r.conversation,r.request);
  if(!receipt?.allowSubagents||receipt.runId!==r.acpRun||receipt.deviceId!==owner.deviceId||receipt.clientRequestId!==owner.clientRequestId)return fail();
  return;
 }
 const receipt=await tx.submissionByRequest(r.conversation,r.request);
 if(receipt?.type!=='input'||!['placed','done'].includes(receipt.status)||receipt.entry===undefined)return fail();
 const entry=await tx.entry(receipt.entry),data=entry?.data as {allowSubagents?:unknown;requestId?:unknown}|undefined;
 if(entry?.kind!=='bob.user'||entry.conversationId!==r.conversation||data?.allowSubagents!==true||data.requestId!==owner.clientRequestId)return fail();

}
async function reportReceipt(tx:Tx,root:Root,edgeId:string,edge:Edge){
 if(edge.status!=='settled'||edge.reporter===undefined||edge.child===undefined)return undefined;
 const reporter=await tx.task(edge.reporter),input=reporter?.input as {root?:unknown;rootTask?:unknown;edge?:unknown;child?:unknown}|undefined;
 if(!reporter||reporter.kind!=='bob.agent-run-reporter'||reporter.version!==1||reporter.conversationId!==edge.parent||reporter.owner!==undefined||!reporter.background||reporter.abortRequested||reporter.state.status!=='terminal'||reporter.state.outcome.status!=='completed'||input?.root!==root.conversation||input.rootTask!==root.task||input.edge!==edgeId||input.child!==edge.child)return fail();
 const receipt=await tx.submissionByRequest(edge.parent,`agent-run-report:${edge.reporter}`);
 if(receipt?.type!=='input')return fail();
 if(receipt.status==='queued'||receipt.status==='unanswered')return receipt;
 const entry=await tx.entry(receipt.entry),data=entry?.data as {root?:unknown;edge?:unknown;reporter?:unknown;child?:unknown}|undefined;
 if(entry?.kind!=='bob.agent-run-report'||entry.conversationId!==edge.parent||entry.byTaskId!==edge.reporter||data?.root!==root.conversation||data.edge!==edgeId||data.reporter!==edge.reporter||data.child!==edge.child)return fail();
 return receipt;
}
async function approvedInputs(tx:Tx,root:Root,conversation:ConversationId,inputs:readonly SubmissionId[],initial:SubmissionId){
 if(!inputs.length||new Set(inputs).size!==inputs.length)return fail();
 const allowed=new Set([initial]);
 for(const [key,edge] of Object.entries(root.edges))if(edge.parent===conversation&&edge.status==='settled'){
  const receipt=await reportReceipt(tx,root,key,edge);
  if(receipt?.status==='placed')allowed.add(receipt.id);
 }
 if(inputs.some(id=>!allowed.has(id)))return fail();
}
/** Verify the currently executing model tool, its generation and live offered slot. */
async function currentDispatcher(tx:Tx,conversation:ConversationId,taskId:TaskId,expectedInput:SubmissionId,scope:Root){
 const live=await tx.doc(LiveDoc,conversation),run=live.run;
 if(!run||run.afterRun)return fail();
 await approvedInputs(tx,scope,conversation,run.inputs,expectedInput);
 const task=await tx.task(taskId),generation=await tx.task(run.taskId);
 if(!task||task.kind!=='pi.tool'||![3,4,5].includes(task.version)||task.conversationId!==conversation||task.owner!==run.taskId||task.abortRequested||task.abortReason||task.state.status!=='running')return fail();
 if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==conversation||generation.owner!==undefined||generation.background||generation.abortRequested||generation.abortReason||generation.state.status!=='waiting')return fail();
 const input=task.input as {kind?:unknown;assistant?:unknown;callId?:unknown},checkpoint=generation.state.checkpoint as {phase?:unknown;assistant?:unknown;tools?:unknown};
 if(input?.kind!=='model'||checkpoint.phase!=='tools'||checkpoint.assistant!==input.assistant||!Array.isArray(checkpoint.tools)||!checkpoint.tools.includes(taskId)||!live.tools?.some(slot=>slot.taskId===taskId&&slot.name==='agent_dispatch'&&slot.callId===input.callId&&!slot.unoffered))return fail();
}
async function currentRootDispatcher(tx:Tx,root:Root,task:TaskId){
 if(root.acpRun!==undefined){
  const proof=await proveAcpTool(tx,root.conversation,task,'agent_dispatch');
  if(!proof?.allowSubagents||proof.runId!==root.acpRun||proof.requestId!==root.request)return fail();
  return;
 }
 const receipt=await tx.submissionByRequest(root.conversation,root.request);if(!receipt)return fail();
 await currentDispatcher(tx,root.conversation,task,receipt.id,root);
}
/** Must run before any table writes in the enclosing transaction. Limits and expiry are host policy,
 * not tool arguments. The committed owner receipt and epoch are rechecked on every operation; only dispatch requires a live tool. */
export async function initializeAgentRunLedger(tx:Tx,input:{conversation:ConversationId;task:TaskId;epoch:number;request:string;acpRun?:string;expires:number;maxActive:number;maxDispatches:number;profile?:string},now:number){
 if(!validId(input.request)||(input.profile!==undefined&&!validId(input.profile))||!Number.isSafeInteger(input.maxActive)||input.maxActive<1||!Number.isSafeInteger(input.maxDispatches)||input.maxDispatches<1||input.maxDispatches>10000||!Number.isSafeInteger(input.expires))return fail();
 const doc=await tx.doc(AgentRunLedger,input.conversation);
 const root:Root={...input,revoked:false,edges:{}};
 await authority(tx,root,now);
 await currentRootDispatcher(tx,root,input.task);
 if(doc.root){const old=doc.root;
  if(old.epoch===input.epoch){if(old.conversation!==input.conversation||old.task!==input.task||old.request!==input.request||old.acpRun!==input.acpRun||old.expires!==input.expires||old.maxActive!==input.maxActive||old.maxDispatches!==input.maxDispatches||old.profile!==input.profile)return fail();return;}
  // Never discard live reservations: old generations lose authority on owner rotation,
  // and must be explicitly stopped/reconciled before a fresh bounded epoch can start.
  if(old.stopping||input.epoch<=old.epoch||old.conversation!==input.conversation||await countActiveEdges(tx,Object.values(old.edges)))return fail();
 }
 doc.root=root;
}
async function rootOf(tx:Tx,conversation:ConversationId,task:TaskId,now:number){
 const doc=await tx.doc(AgentRunLedger,conversation),root=doc.root;
 if(!root||root.conversation!==conversation||root.task!==task)return fail();
 await authority(tx,root,now);return root;
}
async function proveEdge(tx:Tx,e:Edge){
 if(e.status!=='attached'||e.child===undefined||e.anchor===undefined)return fail();
 const child=await tx.conversation(e.child),anchor=await tx.task(e.anchor);
 if(child?.owner?.conversationId!==e.parent||child.owner.taskId!==e.anchor||!anchor||anchor.kind!=='bob.agent-run-anchor'||anchor.version!==1||anchor.owner!==undefined||!anchor.background||anchor.conversationId!==e.parent||anchor.abortRequested||(anchor.state.status==='terminal'&&anchor.state.outcome.status!=='completed'))return fail();
}
/** Reservations consume both budgets immediately, including before child creation. A reservation
 * ID is a trusted, stable dispatch operation ID; conflicting replay is rejected permanently. */
export async function reserveAgentRun(tx:Tx,rootConversation:ConversationId,rootTask:TaskId,input:{id:string;parent:ConversationId;parentTask:TaskId;profile:string},now:number){
 const root=await rootOf(tx,rootConversation,rootTask,now);
 if(!validKey(input.id)||!validId(input.profile))return fail();
 let depth=1,ancestry=root.profile?[root.profile]:[];
 if(input.parent===rootConversation)await currentRootDispatcher(tx,root,input.parentTask);
 else {const parents=Object.values(root.edges).filter(e=>e.child===input.parent&&e.status==='attached');if(parents.length!==1)return fail();const parent=parents[0];await proveEdge(tx,parent);depth=parent.depth+1;ancestry=[...parent.ancestry,parent.profile];if(parent.reporter===undefined)return fail();const receipt=await tx.submissionByRequest(input.parent,`agent-run-child:${parent.reporter}`);if(!receipt)return fail();await currentDispatcher(tx,input.parent,input.parentTask,receipt.id,root);}
 if(depth>2||ancestry.includes(input.profile))return fail();
 const old=get(root,input.id);
 if(old){if(old.parent!==input.parent||old.parentTask!==input.parentTask||old.profile!==input.profile||old.depth!==depth)return fail();return old.status;}
 const edges=Object.values(root.edges),budget=await tx.doc(DelegationBudget,rootConversation);
 const legacy=await activeDelegationChildren(tx,rootConversation,root.maxActive+1),external=externalDelegationUsage(budget,root.epoch);
 if(edges.length+Object.keys(budget.dispatches).length+(budget.explicitDispatches?.length??0)+external.dispatches>=root.maxDispatches||await countActiveEdges(tx,edges)+legacy.size+external.active>=root.maxActive)throw Error('Agent ledger budget exhausted');
 root.edges[input.id]={parent:input.parent,parentTask:input.parentTask,profile:input.profile,depth,ancestry,status:'pending'};return 'pending' as const;
}
/** Attach only after native creation committed, in a later transaction: native Tx table reads
 * cannot follow table writes. The ownership edge must be real, not a claimed child ID. */
export async function attachAgentRun(tx:Tx,conversation:ConversationId,task:TaskId,id:string,child:ConversationId,anchor:TaskId,now:number){
 const root=await rootOf(tx,conversation,task,now),edge=get(root,id);if(!edge||(edge.status!=='pending'&&edge.status!=='attached'))return fail();
 if(edge.status==='attached'&&(edge.child!==child||edge.anchor!==anchor))return fail();
 const candidate:Edge={...edge,status:'attached',child,anchor};await proveEdge(tx,candidate);
 if(Object.values(root.edges).some(e=>e!==edge&&e.child===child))return fail();
 edge.child=child;edge.anchor=anchor;edge.status='attached';
}
/** Only uncreated reservations may be released here. Attached work is released only by the reporter after a proven answer; cancellation and
 * descendant abort reconciliation are not implemented here. */
export async function cancelPendingAgentRun(tx:Tx,conversation:ConversationId,task:TaskId,id:string,now:number){const root=await rootOf(tx,conversation,task,now),edge=get(root,id);if(!edge||(edge.status!=='pending'&&edge.status!=='cancelled'))return fail();edge.status='cancelled';}
/** Revoke before invoking native recursive abort. Never clears or revives old authority. */
export async function revokeAgentRunLedger(tx:Tx,conversation:ConversationId,task:TaskId){const doc=await tx.doc(AgentRunLedger,conversation);if(!doc.root||doc.root.task!==task)return fail();doc.root.revoked=true;}

/** Bind a host-created reporter only after its native task is committed. */
export async function bindAgentRunReporter(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId,now:number){
 const root=await rootOf(tx,conversation,rootTask,now),edge=get(root,id);if(!edge||edge.status!=='attached')return fail();
 await proveEdge(tx,edge);const task=await tx.task(reporter),input=task?.input as {root?:unknown;rootTask?:unknown;edge?:unknown;child?:unknown}|undefined;
 if(!task||task.kind!=='bob.agent-run-reporter'||task.version!==1||task.conversationId!==edge.parent||task.owner!==undefined||!task.background||task.abortRequested||input?.root!==conversation||input.rootTask!==rootTask||input.edge!==id||input.child!==edge.child)return fail();
 if(edge.reporter!==undefined&&edge.reporter!==reporter)return fail();edge.reporter=reporter;
}
/** Reporter uses this before transactional admission and again before routing its answer.
 * This is not a grant for arbitrary parent inputs or tools. */
export async function authorizeAgentRunDelivery(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId,now:number){
 const root=await rootOf(tx,conversation,rootTask,now),edge=get(root,id);if(!edge||edge.status!=='attached'||edge.reporter!==reporter)return fail();
 await proveEdge(tx,edge);const task=await tx.task(reporter),input=task?.input as {root?:unknown;rootTask?:unknown;edge?:unknown;child?:unknown}|undefined;
 if(!task||task.kind!=='bob.agent-run-reporter'||task.version!==1||task.conversationId!==edge.parent||task.owner!==undefined||!task.background||task.abortRequested||task.state.status!=='running'||input?.root!==conversation||input.rootTask!==rootTask||input.edge!==id||input.child!==edge.child)return fail();
 const anchor=await tx.task(edge.anchor!);if(anchor?.kind!=='bob.agent-run-anchor'||anchor.version!==1||anchor.owner!==undefined||!anchor.background)return fail();
 // Every ancestor remains attached and natively owned; no sibling or unrelated root can grant authority.
 if(edge.depth===2){const parents=Object.values(root.edges).filter(e=>e.child===edge.parent&&e.status==='attached');if(parents.length!==1)return fail();await proveEdge(tx,parents[0]);}
 return {parent:edge.parent,child:edge.child!,profile:edge.profile,passive:root.acpRun!==undefined&&edge.parent===root.conversation};
}
/** An ancestor remains active until all its immediate descendants have settled. */
export async function agentRunHasActiveDescendants(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId,now:number){
 const route=await authorizeAgentRunDelivery(tx,conversation,rootTask,id,reporter,now),root=await rootOf(tx,conversation,rootTask,now);
 for(const [key,edge] of Object.entries(root.edges)){
  if(edge.parent!==route.child)continue;
  if(await edgeIsActive(tx,edge))return true;
  const receipt=await reportReceipt(tx,root,key,edge);
  if(receipt?.status==='queued'||receipt?.status==='placed')return true;
 }
 return false;
}
/** Verify the exact native child receipt and assistant answer before staging settlement.
 * The reporter MUST admit the parent report in this same commit; an exception rolls back both. */
export async function prepareAgentRunResult(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId,now:number){
 const route=await authorizeAgentRunDelivery(tx,conversation,rootTask,id,reporter,now);
 const check=await rootOf(tx,conversation,rootTask,now);
 if(await countActiveEdges(tx,Object.values(check.edges).filter(e=>e.parent===route.child)))return fail();
 const submission=await tx.submissionByRequest(route.child,`agent-run-child:${reporter}`);
 if(!submission||submission.type!=='input'||submission.status!=='done')return fail();
 let answerId=submission.answer;
 for(const [key,edge] of Object.entries(check.edges)){
  if(edge.parent!==route.child)continue;
  const receipt=await reportReceipt(tx,check,key,edge);
  if(receipt?.status==='queued'||receipt?.status==='placed')return fail();
  if(receipt?.status==='done'&&receipt.answer>answerId)answerId=receipt.answer;
 }
 const sent=await tx.entry(submission.entry),answer=await tx.entry(answerId);
 if(!sent||sent.conversationId!==route.child||sent.byTaskId!==reporter||!answer||answer.conversationId!==route.child||answer.kind!=='pi.assistant')return fail();
 const message=answer.model?.[0];if(!message||message.role!=='assistant'||!Array.isArray(message.content))return fail();
 const root=await rootOf(tx,conversation,rootTask,now),edge=get(root,id);if(!edge||edge.status!=='attached'||edge.reporter!==reporter||edge.anchor===undefined)return fail();
 const incomplete=Object.values(root.edges).some(e=>e.parent===route.child&&e.status==='attached');
 const text=message.content.flatMap(block=>block.type==='text'?[block.text]:[]).join('')+(incomplete?'\n\n[A nested Agent did not return a result.]':'');
 // Staged document mutation is committed only if the subsequent parent admission succeeds.
 edge.status='settled';return {...route,text,answer:answerId};
}
/** After createTask, only document access is legal. Native reporter identity is independently
 * re-proved before it can submit. Call only from the host's same creation transaction. */
export async function recordAgentRunReporter(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId){
 const doc=await tx.doc(AgentRunLedger,conversation),root=doc.root,edge=root&&get(root,id);
 if(!root||root.task!==rootTask||root.revoked||!edge||edge.status!=='attached'||edge.reporter!==undefined)return fail();edge.reporter=reporter;
}
/** Before native creation in the same transaction. The dispatcher must call this before
 * any table writes, then recordAgentRunCreated after creating anchor, child and reporter. */
export async function authorizeAgentRunCreation(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,now:number){
 const root=await rootOf(tx,conversation,rootTask,now),edge=get(root,id);if(!edge||edge.status!=='pending')return fail();
 if(edge.parent===conversation)await currentRootDispatcher(tx,root,edge.parentTask);
 else {const parent=Object.values(root.edges).find(e=>e.child===edge.parent&&e.status==='attached');if(!parent||parent.reporter===undefined)return fail();await proveEdge(tx,parent);const receipt=await tx.submissionByRequest(edge.parent,`agent-run-child:${parent.reporter}`);if(!receipt)return fail();await currentDispatcher(tx,edge.parent,edge.parentTask,receipt.id,root);}
 return {parent:edge.parent};
}
/** Documents only, after native creation; the reporter independently checks all three native
 * records before delivery. Never invoke without authorizeAgentRunCreation in this transaction. */
export async function recordAgentRunCreated(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,child:ConversationId,anchor:TaskId,reporter:TaskId){
 const doc=await tx.doc(AgentRunLedger,conversation),root=doc.root,edge=root&&get(root,id);
 if(!root||root.task!==rootTask||root.revoked||!edge||edge.status!=='pending'||Object.values(root.edges).some(e=>e.child===child))return fail();
 edge.child=child;edge.anchor=anchor;edge.reporter=reporter;edge.status='attached';
}

/** Marker is only a lookup hint. Every use must prove the native ledger edge. */
export const AgentRunOrigin=defineDoc<{root?:ConversationId;edge?:string}>({kind:'bob.agent-run-origin',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({})});

/** Verify a live model tool or a chain of native executeTool calls in a saved child. */
async function proveAgentRunInput(tx:Tx,source:ConversationId,now:number){
 const marker=await tx.doc(AgentRunOrigin,source);
 if(marker.root===undefined&&marker.edge===undefined)return null;
 if(marker.root===undefined||marker.edge===undefined)return fail();
 const ledger=(await tx.doc(AgentRunLedger,marker.root)).root;if(!ledger)return fail();
 const root=await rootOf(tx,marker.root,ledger.task,now),edge=get(root,marker.edge);
 if(!edge||edge.child!==source||edge.reporter===undefined)return fail();
 await proveEdge(tx,edge);
 if(edge.depth===2){const parents=Object.values(root.edges).filter(e=>e.child===edge.parent&&e.status==='attached');if(parents.length!==1)return fail();await proveEdge(tx,parents[0]);}
 const reporter=await tx.task(edge.reporter),input=reporter?.input as {root?:unknown;rootTask?:unknown;edge?:unknown;child?:unknown}|undefined;
 if(!reporter||reporter.kind!=='bob.agent-run-reporter'||reporter.version!==1||reporter.conversationId!==edge.parent||reporter.owner!==undefined||!reporter.background||reporter.abortRequested||reporter.state.status==='terminal'||input?.root!==marker.root||input.rootTask!==root.task||input.edge!==marker.edge||input.child!==source)return fail();
 const receipt=await tx.submissionByRequest(source,`agent-run-child:${edge.reporter}`);
 if(!receipt||receipt.type!=='input'||(receipt.status!=='placed'&&receipt.status!=='done'))return fail();
 const entry=await tx.entry(receipt.entry);if(!entry||entry.conversationId!==source||entry.byTaskId!==edge.reporter)return fail();
 const live=await tx.doc(LiveDoc,source),run=live.run;
 if(!run||run.afterRun)return fail();
 await approvedInputs(tx,root,source,run.inputs,receipt.id);
 const generation=await tx.task(run.taskId);
 if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==source||generation.owner!==undefined||generation.background||generation.abortRequested||generation.abortReason)return fail();
 return {root:marker.root,live,run,generation};
}

export async function proveAgentRunGeneration(tx:Tx,source:ConversationId,task:TaskId,now:number){
 const scope=await proveAgentRunInput(tx,source,now);
 if(!scope)return null;
 if(scope.run.taskId!==task||scope.generation.state.status!=='running')return fail();
 return {root:scope.root};
}

export async function proveAgentRunTool(tx:Tx,source:ConversationId,tool:TaskId,now:number){
 const scope=await proveAgentRunInput(tx,source,now);
 if(!scope)return null;
 const {root,live,run,generation}=scope;
 if(generation.state.status!=='waiting')return fail();
 const checkpoint=generation.state.checkpoint as {phase?:unknown;assistant?:unknown;tools?:unknown};
 if(checkpoint.phase!=='tools'||!Array.isArray(checkpoint.tools))return fail();
 let id=tool;
 for(let depth=0;depth<32;depth++){
  const task=await tx.task(id);if(!task||task.kind!=='pi.tool'||![3,4,5].includes(task.version)||task.conversationId!==source||task.abortRequested||task.abortReason||task.state.status!=='running')return fail();
  const call=task.input as {kind?:string;assistant?:unknown;callId?:string;parent?:TaskId;parentCallId?:string;key?:string;call?:{id?:string;name?:string}};
  if(call.kind==='model'){
   if(task.owner!==run.taskId||checkpoint.assistant!==call.assistant||!checkpoint.tools.includes(id)||!live.tools?.some(s=>s.taskId===id&&s.callId===call.callId&&!s.unoffered))return fail();
   return {root};
  }
  if(call.kind!=='nested'||call.parent===undefined||task.owner!==call.parent||typeof call.key!=='string'||typeof call.parentCallId!=='string'||call.call?.id!==`${call.parentCallId}/${call.key}`)return fail();
  const slot=live.nestedTools?.find(s=>s.taskId===id&&s.parentTaskId===call.parent&&s.callId===call.call!.id&&s.parentCallId===call.parentCallId&&s.name===call.call!.name);
  if(!slot||(await tx.doc(NestedCallDoc,call.parent,call.key,null)).taskId!==id)return fail();
  id=call.parent;
 }
 return fail();
}

/** Prevent epoch rotation between revocation and native recursive abort. */
export async function beginAgentRunAbort(tx:Tx,conversation:ConversationId){
 const root=(await tx.doc(AgentRunLedger,conversation)).root;if(!root)return undefined;
 root.revoked=true;root.stopping=true;return root.task;
}
/** Called only after native background-recursive abort has completed. */
export async function reconcileAbortedAgentRun(tx:Tx,conversation:ConversationId,task:TaskId){
 const root=(await tx.doc(AgentRunLedger,conversation)).root;
 if(!root||root.task!==task||!root.revoked||!root.stopping)return fail();
 for(const edge of Object.values(root.edges)){
  if(edge.status!=='pending'&&edge.status!=='attached')continue;
  if(edge.status==='attached'){
   if(edge.anchor===undefined||edge.reporter===undefined)return fail();
   const anchor=await tx.task(edge.anchor),reporter=await tx.task(edge.reporter);
   if(!anchor||anchor.state.status!=='terminal'||!reporter||reporter.state.status!=='terminal')return fail();
  }
  edge.status='cancelled';
 }
 delete root.stopping;
}

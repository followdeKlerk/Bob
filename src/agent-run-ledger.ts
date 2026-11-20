import {defineDoc,LiveDoc,type ConversationId,type TaskId,type Tx} from '@earendil-works/pi-durable';
import {DelegationBudget} from './delegation-budget.js';

/** Unregistered foundation. Only a trusted dispatcher may call these functions: arguments are
 * identities, never evidence of permission. One ledger per root conversation deliberately
 * refuses reinitialization; epoch rotation/compaction needs a separately reviewed protocol. */
type Edge={parent:ConversationId;parentTask:TaskId;profile:string;depth:number;ancestry:string[];status:'pending'|'attached'|'cancelled'|'settled';child?:ConversationId;anchor?:TaskId;reporter?:TaskId};
type Root={conversation:ConversationId;task:TaskId;epoch:number;request:string;expires:number;maxActive:number;maxDispatches:number;profile?:string;revoked:boolean;edges:Record<string,Edge>};
export const AgentRunLedger=defineDoc<{root?:Root}>({kind:'bob.agent-run-ledger',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({})});
const fail=():never=>{throw Error('Agent ledger authority or lineage denied');};
const validId=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=256;
// Document maps are ordinary JSON objects: prototype property names are never dispatch keys.
const validKey=(s:string)=>validId(s)&&!Object.hasOwn(Object.prototype,s);
const get=(r:Root,key:string)=>validKey(key)&&Object.hasOwn(r.edges,key)?r.edges[key]:undefined;
async function authority(tx:Tx,r:Root,now:number){
 const budget=await tx.doc(DelegationBudget,r.conversation);
 const owner=budget.owner;
 if(r.revoked||!Number.isSafeInteger(now)||now>=r.expires||budget.revoked||budget.epoch!==r.epoch||!owner?.allow||owner.requestId!==r.request||owner.requestId!==`device:${owner.deviceId}:${owner.clientRequestId}`)return fail();
 const receipt=await tx.submissionByRequest(r.conversation,r.request);
 if(receipt?.type!=='input'||!['placed','done'].includes(receipt.status)||receipt.entry===undefined)return fail();
 const entry=await tx.entry(receipt.entry),data=entry?.data as {allowSubagents?:unknown;requestId?:unknown}|undefined;
 if(entry?.kind!=='bob.user'||entry.conversationId!==r.conversation||data?.allowSubagents!==true||data.requestId!==owner.clientRequestId)return fail();

}
/** Verify the currently executing model tool, its generation and live offered slot. This
 * must be called while the tool invocation is executing, not from reporter phases. */
async function currentDispatcher(tx:Tx,conversation:ConversationId,taskId:TaskId,expectedInput?:number){
 const live=await tx.doc(LiveDoc,conversation),run=live.run;
 if(!run||run.afterRun||!run.inputs.length||(expectedInput!==undefined&&(run.inputs.length!==1||run.inputs[0]!==expectedInput)))return fail();
 const task=await tx.task(taskId),generation=await tx.task(run.taskId);
 if(!task||task.kind!=='pi.tool'||task.version!==3||task.conversationId!==conversation||task.owner!==run.taskId||task.abortRequested||task.abortReason||task.state.status!=='running')return fail();
 if(!generation||generation.kind!=='pi.generation'||generation.conversationId!==conversation||generation.owner!==undefined||generation.background||generation.abortRequested||generation.abortReason||generation.state.status!=='waiting')return fail();
 const input=task.input as {kind?:unknown;assistant?:unknown;callId?:unknown},checkpoint=generation.state.checkpoint as {phase?:unknown;assistant?:unknown;tools?:unknown};
 if(input?.kind!=='model'||checkpoint.phase!=='tools'||checkpoint.assistant!==input.assistant||!Array.isArray(checkpoint.tools)||!checkpoint.tools.includes(taskId)||!live.tools?.some(slot=>slot.taskId===taskId&&slot.name==='agent_dispatch'&&slot.callId===input.callId&&!slot.unoffered))return fail();
}
/** Must run before any table writes in the enclosing transaction. Limits and expiry are host policy,
 * not tool arguments. The committed owner receipt and epoch are rechecked on every operation; only dispatch requires a live tool. */
export async function initializeAgentRunLedger(tx:Tx,input:{conversation:ConversationId;task:TaskId;epoch:number;request:string;expires:number;maxActive:number;maxDispatches:number;profile?:string},now:number){
 if(!validId(input.request)||(input.profile!==undefined&&!validId(input.profile))||!Number.isSafeInteger(input.maxActive)||input.maxActive<1||!Number.isSafeInteger(input.maxDispatches)||input.maxDispatches<1||input.maxDispatches>10000||!Number.isSafeInteger(input.expires))return fail();
 const doc=await tx.doc(AgentRunLedger,input.conversation);
 const root:Root={...input,revoked:false,edges:{}};
 await authority(tx,root,now);
 const receipt=await tx.submissionByRequest(input.conversation,input.request);if(!receipt)return fail();
 await currentDispatcher(tx,input.conversation,input.task,receipt.id);
 if(doc.root){const old=doc.root;if(old.conversation!==input.conversation||old.task!==input.task||old.epoch!==input.epoch||old.request!==input.request||old.expires!==input.expires||old.maxActive!==input.maxActive||old.maxDispatches!==input.maxDispatches||old.profile!==input.profile)return fail();return;}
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
 if(child?.owner?.conversationId!==e.parent||child.owner.taskId!==e.anchor||!anchor||anchor.kind!=='bob.agent-run-anchor'||anchor.version!==1||anchor.owner!==undefined||!anchor.background||anchor.conversationId!==e.parent||anchor.abortRequested||anchor.state.status==='terminal')return fail();
}
/** Reservations consume both budgets immediately, including before child creation. A reservation
 * ID is a trusted, stable dispatch operation ID; conflicting replay is rejected permanently. */
export async function reserveAgentRun(tx:Tx,rootConversation:ConversationId,rootTask:TaskId,input:{id:string;parent:ConversationId;parentTask:TaskId;profile:string},now:number){
 const root=await rootOf(tx,rootConversation,rootTask,now);
 if(!validKey(input.id)||!validId(input.profile))return fail();
 let depth=1,ancestry=root.profile?[root.profile]:[];
 if(input.parent===rootConversation){const receipt=await tx.submissionByRequest(rootConversation,root.request);if(!receipt)return fail();await currentDispatcher(tx,input.parent,input.parentTask,receipt.id);}
 else {const parents=Object.values(root.edges).filter(e=>e.child===input.parent&&e.status==='attached');if(parents.length!==1)return fail();const parent=parents[0];await proveEdge(tx,parent);depth=parent.depth+1;ancestry=[...parent.ancestry,parent.profile];if(parent.reporter===undefined)return fail();const receipt=await tx.submissionByRequest(input.parent,`agent-run-child:${parent.reporter}`);if(!receipt)return fail();await currentDispatcher(tx,input.parent,input.parentTask,receipt.id);}
 if(depth>2||ancestry.includes(input.profile))return fail();
 const old=get(root,input.id);
 if(old){if(old.parent!==input.parent||old.parentTask!==input.parentTask||old.profile!==input.profile||old.depth!==depth)return fail();return old.status;}
 const edges=Object.values(root.edges);
 if(edges.length>=root.maxDispatches||edges.filter(e=>e.status==='pending'||e.status==='attached').length>=root.maxActive)throw Error('Agent ledger budget exhausted');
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
 return {parent:edge.parent,child:edge.child!,profile:edge.profile};
}
/** An ancestor remains active until all its immediate descendants have settled. */
export async function agentRunHasActiveDescendants(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId,now:number){
 const route=await authorizeAgentRunDelivery(tx,conversation,rootTask,id,reporter,now),root=await rootOf(tx,conversation,rootTask,now);
 return Object.values(root.edges).some(edge=>edge.parent===route.child&&(edge.status==='pending'||edge.status==='attached'));
}
/** Verify the exact native child receipt and assistant answer before staging settlement.
 * The reporter MUST admit the parent report in this same commit; an exception rolls back both. */
export async function prepareAgentRunResult(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,reporter:TaskId,now:number){
 const route=await authorizeAgentRunDelivery(tx,conversation,rootTask,id,reporter,now);
 const check=await rootOf(tx,conversation,rootTask,now);if(Object.values(check.edges).some(e=>e.parent===route.child&&(e.status==='pending'||e.status==='attached')))return fail();
 const submission=await tx.submissionByRequest(route.child,`agent-run-child:${reporter}`);
 if(!submission||submission.type!=='input'||submission.status!=='done')return fail();
 const sent=await tx.entry(submission.entry),answer=await tx.entry(submission.answer);
 if(!sent||sent.conversationId!==route.child||sent.byTaskId!==reporter||!answer||answer.conversationId!==route.child||answer.kind!=='pi.assistant')return fail();
 const message=answer.model?.[0];if(!message||message.role!=='assistant'||!Array.isArray(message.content))return fail();
 const text=message.content.flatMap(block=>block.type==='text'?[block.text]:[]).join('');
 const root=await rootOf(tx,conversation,rootTask,now),edge=get(root,id);if(!edge||edge.status!=='attached'||edge.reporter!==reporter)return fail();
 // Staged document mutation is committed only if the subsequent parent admission succeeds.
 edge.status='settled';return {...route,text,answer:submission.answer};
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
 if(edge.parent===conversation){const receipt=await tx.submissionByRequest(conversation,root.request);if(!receipt)return fail();await currentDispatcher(tx,edge.parent,edge.parentTask,receipt.id);}
 else {const parent=Object.values(root.edges).find(e=>e.child===edge.parent&&e.status==='attached');if(!parent||parent.reporter===undefined)return fail();await proveEdge(tx,parent);const receipt=await tx.submissionByRequest(edge.parent,`agent-run-child:${parent.reporter}`);if(!receipt)return fail();await currentDispatcher(tx,edge.parent,edge.parentTask,receipt.id);}
 return {parent:edge.parent};
}
/** Documents only, after native creation; the reporter independently checks all three native
 * records before delivery. Never invoke without authorizeAgentRunCreation in this transaction. */
export async function recordAgentRunCreated(tx:Tx,conversation:ConversationId,rootTask:TaskId,id:string,child:ConversationId,anchor:TaskId,reporter:TaskId){
 const doc=await tx.doc(AgentRunLedger,conversation),root=doc.root,edge=root&&get(root,id);
 if(!root||root.task!==rootTask||root.revoked||!edge||edge.status!=='pending'||Object.values(root.edges).some(e=>e.child===child))return fail();
 edge.child=child;edge.anchor=anchor;edge.reporter=reporter;edge.status='attached';
}

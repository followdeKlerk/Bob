import {defineDoc,LiveDoc,NestedCallDoc,type ConversationId,type SubmissionId,type TaskId,type EntryId,type Tx} from '@earendil-works/pi-durable';
import {hash,type State} from './state.js';
import {retiredInTransaction} from './retired-chat-profile.js';

type Receipt={runId:string;requestId:string;clientRequestId:string;deviceId:string;pairing:string;allowSubagents:boolean;submissionId:SubmissionId};
type MailboxReceipt={runId:string;requestId:string;submissionId:SubmissionId};
export const AcpAuthority=defineDoc<{receipt?:Receipt;mailbox?:MailboxReceipt;active?:string;calls:Record<string,{runId:string;name:string;callId:string;assistant:EntryId}>}>({kind:'bob.acp-authority',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({calls:{}})});
// Host-only, ephemeral run registrations. A copied document, synthetic generation or
// bearer cannot mint authority; restart deliberately invalidates all registrations.
// The control database is separate from Durable: rechecks fence local handoffs,
// not a claimed linearizable cross-database revocation or recall of sent effects.
const hosts=new Map<string,{state:State;conversation:ConversationId;active:()=>boolean;callable:Set<string>;calls:Map<TaskId,{name:string;callId:string;assistant:EntryId}>}>();
export function registerAcpHost(runId:string,state:State,conversation:ConversationId){
 for(const [id,host] of hosts)if(host.state===state&&host.conversation===conversation)hosts.delete(id);
 hosts.set(runId,{state,conversation,active:()=>false,callable:new Set(),calls:new Map()});
}
export function bindAcpTools(runId:string,tools:readonly {name:string}[]){const host=hosts.get(runId);if(!host)throw Error('ACP owner host missing');host.callable=new Set(tools.map(t=>t.name));}
export function bindAcpPrompt(runId:string,active:()=>boolean){const host=hosts.get(runId);if(!host)throw Error('ACP owner host missing');host.active=active;}
export function registerAcpCall(runId:string,task:TaskId,call:{name:string;callId:string;assistant:EntryId}){
 const host=hosts.get(runId);if(!host||host.calls.size>=4096)throw Error('ACP call authority unavailable');
 host.calls.set(task,{...call});
}
export function isHostAcpCall(runId:string,task:TaskId,call:{name:string;callId:string;assistant:EntryId}){
 const host=hosts.get(runId),issued=host?.calls.get(task);return !!host?.active()&&!!issued&&issued.name===call.name&&issued.callId===call.callId&&issued.assistant===call.assistant;
}
export function forgetAcpHost(runId:string){hosts.delete(runId);}
export function acpPairingCurrent(runId:string,conversation:ConversationId,deviceId:string,pairing:string){
 const host=hosts.get(runId);if(!host||host.conversation!==conversation)return false;
 const row=host.state.db.prepare('SELECT hash FROM devices WHERE id=? AND revoked=0').get(deviceId);
 return !!row&&hash(String(row.hash))===pairing;
}
export async function readAcpOwnerReceipt(tx:Tx,conversation:ConversationId,requestId:string){
 const doc=await tx.doc(AcpAuthority,conversation),r=doc.receipt;
 if(!r||r.requestId!==requestId||r.requestId!==`device:${r.deviceId}:${r.clientRequestId}`||!acpPairingCurrent(r.runId,conversation,r.deviceId,r.pairing))return null;
 const chat=await tx.conversation(conversation);
 if(!chat||chat.owner||chat.parent||await retiredInTransaction(tx,conversation))return null;
 const receipt=await tx.submission(r.submissionId);
 if(!receipt||receipt.conversationId!==conversation||receipt.requestId!==requestId||receipt.type!=='write'||receipt.status!=='done')return null;
 const entry=await tx.entry(receipt.entry),data=entry?.data as {requestId?:unknown;allowSubagents?:unknown}|undefined;
 if(entry?.kind!=='bob.user'||entry.conversationId!==conversation||data?.requestId!==r.clientRequestId||data.allowSubagents!==r.allowSubagents)return null;
 return {...r};
}
/** Proves an active host-registered ACP mailbox turn backed by a committed bob.agent-exchange write.
 * Never grants owner-only authority (readAcpOwnerReceipt still returns null). */
export async function readAcpMailboxReceipt(tx:Tx,conversation:ConversationId,requestId:string){
 const doc=await tx.doc(AcpAuthority,conversation),m=doc.mailbox;
 if(!m||m.requestId!==requestId)return null;
 const host=hosts.get(m.runId);
 if(!host||host.conversation!==conversation)return null;
 const chat=await tx.conversation(conversation);
 if(!chat||chat.owner||chat.parent||await retiredInTransaction(tx,conversation))return null;
 const receipt=await tx.submission(m.submissionId);
 if(!receipt||receipt.conversationId!==conversation||receipt.requestId!==requestId||receipt.type!=='write'||receipt.status!=='done')return null;
 const entry=await tx.entry(receipt.entry);
 if(entry?.kind!=='bob.agent-exchange'||entry.conversationId!==conversation)return null;
 return {...m};
}
/** Proves a live ACP call for mailbox tools (list_agents / send_agent_message) under either an
 * owner ACP run or a verified internal mailbox ACP run. Returns null on non-ACP (Pi Durable) turns. */
export async function proveAcpMailboxCall(tx:Tx,conversation:ConversationId,taskId:TaskId,name:string){
 const doc=await tx.doc(AcpAuthority,conversation),slot=Object.hasOwn(doc.calls,String(taskId))?doc.calls[String(taskId)]:undefined;
 if(!slot)return proveAcpTool(tx,conversation,taskId,name);
 if(doc.receipt)return proveAcpTool(tx,conversation,taskId,name);
 const m=doc.mailbox;
 if(!m||doc.active!==m.runId||slot.runId!==m.runId||!isHostAcpCall(m.runId,taskId,slot)||slot.name!==name||!await readAcpMailboxReceipt(tx,conversation,m.requestId))throw Error('ACP tool authority expired');
 const task=await tx.task(taskId),input=task?.input as {kind?:unknown;assistant?:unknown;callId?:unknown}|undefined;
 if(!task||task.kind!=='pi.tool'||task.version!==5||task.conversationId!==conversation||task.owner!==undefined||task.background||task.abortRequested||task.abortReason||task.state.status!=='running'||input?.kind!=='model'||input.assistant!==slot.assistant||input.callId!==slot.callId)throw Error('ACP native tool proof denied');
 const entry=await tx.entry(slot.assistant),message=entry?.model?.[0];
 if(entry?.conversationId!==conversation||entry.kind!=='pi.assistant'||message?.role!=='assistant'||!message.content.some(b=>b.type==='toolCall'&&b.id===slot.callId&&b.name===slot.name))throw Error('ACP native call proof denied');
 return {...m,name:slot.name,callId:slot.callId,outerTask:taskId,nested:false};
}
export async function proveAcpTool(tx:Tx,conversation:ConversationId,taskId:TaskId,name?:string,depth=0):Promise<null|(Receipt&{name:string;callId:string;outerTask:TaskId;nested:boolean})>{
 if(depth>=32)throw Error('ACP nested tool depth exceeded');
 const doc=await tx.doc(AcpAuthority,conversation),slot=Object.hasOwn(doc.calls,String(taskId))?doc.calls[String(taskId)]:undefined;
 if(!slot){
  const task=await tx.task(taskId),input=task?.input as {kind?:string;parent?:TaskId;parentCallId?:string;key?:string;namespace?:unknown;call?:{id?:string;name?:string;arguments?:unknown}}|undefined;
  // An expired ACP ancestor must not fall through to ordinary Pi/root policy.
  if(!doc.active){
   if(input?.kind!=='nested'||input.parent===undefined)return null;
   const parent=await proveAcpTool(tx,conversation,input.parent,undefined,depth+1);
   if(!parent)return null;
   throw Error('ACP nested authority expired');
  }
  if(!task||task.kind!=='pi.tool'||task.version!==5||task.conversationId!==conversation||task.abortRequested||task.abortReason||task.background||task.state.status!=='running'||input?.kind!=='nested'||input.parent===undefined||task.owner!==input.parent||typeof input.key!=='string'||!input.key||input.namespace!==undefined||typeof input.parentCallId!=='string'||input.call?.id!==`${input.parentCallId}/${input.key}`||typeof input.call.name!=='string'||(name!==undefined&&input.call.name!==name))throw Error('ACP nested tool scope denied');
  const parent=await proveAcpTool(tx,conversation,input.parent,undefined,depth+1);
  if(!parent||parent.callId!==input.parentCallId||!hosts.get(parent.runId)?.callable.has(input.call.name))throw Error('ACP nested caller policy denied');
  const member=await tx.doc(NestedCallDoc,input.parent,input.key,null),live=await tx.doc(LiveDoc,conversation);
  if(member.kind!=='nested'||member.taskId!==taskId||!live.nestedTools?.some(s=>s.taskId===taskId&&s.parentTaskId===input.parent&&s.parentCallId===input.parentCallId&&s.callId===input.call!.id&&s.name===input.call!.name&&JSON.stringify(s.arguments)===JSON.stringify(input.call!.arguments)))throw Error('ACP nested native call denied');
  return {...parent,name:input.call.name,callId:input.call.id!,nested:true};
 }

 const r=doc.receipt;if(!r||doc.active!==r.runId||slot.runId!==r.runId||!isHostAcpCall(r.runId,taskId,slot)||(name!==undefined&&slot.name!==name)||!await readAcpOwnerReceipt(tx,conversation,r.requestId))throw Error('ACP tool authority expired');
 const task=await tx.task(taskId),input=task?.input as {kind?:unknown;assistant?:unknown;callId?:unknown}|undefined;
 if(!task||task.kind!=='pi.tool'||task.version!==5||task.conversationId!==conversation||task.owner!==undefined||task.background||task.abortRequested||task.abortReason||task.state.status!=='running'||input?.kind!=='model'||input.assistant!==slot.assistant||input.callId!==slot.callId)throw Error('ACP native tool proof denied');
 const entry=await tx.entry(slot.assistant),message=entry?.model?.[0];
 if(entry?.conversationId!==conversation||entry.kind!=='pi.assistant'||message?.role!=='assistant'||!message.content.some(b=>b.type==='toolCall'&&b.id===slot.callId&&b.name===slot.name))throw Error('ACP native call proof denied');
 return {...r,name:slot.name,callId:slot.callId,outerTask:taskId,nested:false};
}

import {replyText} from './reply-text';
import {CHAT_CONTENT_GAP} from './tool-presentation';
import type {ToolEntry} from './tool-results';

/** Only Bob's explicit owner-entry kind proves a phone-authored message.
 * Native pi.user inputs also carry agent/system deliveries; do not label them
 * as the owner, even in an old offline cache. Never infer provenance from text.
 */
export function inputAttribution(entry:ToolEntry):{owner:boolean;label?:string} {
 if(entry.kind==='bob.user')return {owner:true};
 if(entry.kind==='bob.subagent-report'){
  const name=(entry.data as {name?:unknown}|undefined)?.name;
  return {owner:false,label:typeof name==='string'&&name?`Agent report · ${name}`:'Agent report'};
 }
 return {owner:false,...(entry.kind==='pi.user'?{label:'Input · source not identified'}:{})};
}
export const isActiveSubagent=(status:string|undefined)=>status==='working'||status==='stopping';

/** Passive backend metadata only, never model/tool content. Ignore supplied text:
 * only known phases and nonnegative safe integer counts produce status labels.
 * Undefined deliberately leaves malformed/unknown entries on the normal path. */
export function memoryStatusText(entry:ToolEntry):string|undefined {
 if(entry.kind!=='bob.memory-status'||entry.model?.length)return undefined;
 const data=entry.data;
 if(!data||typeof data!=='object'||Array.isArray(data))return undefined;
 const {phase,count}=data as {phase?:unknown;count?:unknown};
 if(count!==undefined&&(typeof count!=='number'||!Number.isSafeInteger(count)||count<0))return undefined;
 if(phase==='recall'&&typeof count==='number')return `Hindsight — recalled ${count} memories`;
 if(phase==='save-queued')return 'Hindsight — save queued';
 if(phase==='save-processing')return 'Hindsight — saving';
 if(phase==='save-completed')return 'Hindsight — saved';
 if(phase==='save-failed')return 'Hindsight — save failed';
 if(phase==='save-cancelled')return 'Hindsight — save tracking stopped';
 if(phase==='save-warning')return 'Hindsight — saved with warnings';
 return undefined;
}

/** Passive receipts only. Treat supplied text as literal display data, never model
 * content or owner input. Legacy reviews need no origin; foreground skill updates
 * need no taskId. Unknown/malformed events stay on the generic disclosure path. */
export function learningStatusText(entry:ToolEntry):string|undefined {
 if(entry.kind!=='bob.learning-status'||entry.model?.length)return undefined;
 const data=entry.data;
 if(!data||typeof data!=='object'||Array.isArray(data))return undefined;
 const {status,text}=data as {status?:unknown;text?:unknown};
 if(status!=='completed'&&status!=='failed'&&status!=='cancelled')return undefined;
 if(typeof text!=='string'||!text.trim()||text.length>65536)return undefined;
 // Bound UTF-8 bytes without depending on a native TextEncoder/Buffer polyfill.
 let bytes=0;
 for(const character of text){
  const point=character.codePointAt(0)!;
  bytes+=point<=0x7f?1:point<=0x7ff?2:point<=0xffff?3:4;
  if(bytes>65536)return undefined;
 }
 return text;
}

export type AgentExchangeRecipient={
 agentKey:string;
 name:string;
 conversationId:number;
 deliveryId:string;
 state:'asked'|'working'|'replied'|'failed';
};

export type AgentExchangeSummary={
 direction:'outgoing'|'incoming';
 messageId:string;
 replyToMessageId:string|null;
 expectsReply:boolean;
 senderAgentKey:string;
 senderName:string;
 senderConversationId:number;
 recipients:AgentExchangeRecipient[];
 preview:string;
 createdAt:number;
};

export function parseAgentExchange(entry:ToolEntry):AgentExchangeSummary|undefined {
 if(entry.kind!=='bob.agent-exchange')return undefined;
 const d=entry.data;
 if(!d||typeof d!=='object'||Array.isArray(d))return undefined;
 const raw=d as Record<string,unknown>;
 if(raw.direction!=='outgoing'&&raw.direction!=='incoming')return undefined;
 if(typeof raw.messageId!=='string'||!raw.messageId)return undefined;
 if(typeof raw.senderAgentKey!=='string'||typeof raw.senderName!=='string')return undefined;
 const recipients=Array.isArray(raw.recipients)
  ?raw.recipients.filter((r):r is AgentExchangeRecipient=>!!r&&typeof r==='object'&&typeof (r as any).agentKey==='string'&&typeof (r as any).name==='string'&&typeof (r as any).conversationId==='number')
  :[];
 return {
  direction:raw.direction,
  messageId:raw.messageId,
  replyToMessageId:typeof raw.replyToMessageId==='string'?raw.replyToMessageId:null,
  expectsReply:raw.expectsReply!==false,
  senderAgentKey:raw.senderAgentKey,
  senderName:raw.senderName,
  senderConversationId:typeof raw.senderConversationId==='number'?raw.senderConversationId:0,
  recipients,
  preview:typeof raw.preview==='string'?raw.preview:'',
  createdAt:typeof raw.createdAt==='number'?raw.createdAt:0,
 };
}

export function isContextResetEntry(entry:ToolEntry):boolean {
 return entry.kind==='pi.reset';
}

/** Transcript projection only: never delete stored tools or their recorded output. */
export function hasVisibleChatContent(entry:ToolEntry):boolean {
 if(entry.kind==='pi.reset'||parseAgentExchange(entry)!==undefined)return true;
 // Permission decisions are audit records. Actionable approvals and cancellation
 // are shown separately by ManagedAgyControls, not by transcript rows.
 if(entry.kind==='bob.managed-agy-permission-decision')return false;
 // Surface receipts are placement metadata; the surface itself owns the row.
 if((entry.kind==='bob.nested-surface'||entry.kind==='bob.schedule-state')&&!entry.model?.length)return false;
 if(!entry.model?.length)return !entry.kind.startsWith('pi.')||entry.kind==='pi.user'||entry.kind==='pi.assistant';
 return entry.model.some(message=>message.role!=='toolResult'&&(Array.isArray(message.content)
  ?message.content.some(block=>block&&block.type!=='toolCall'&&block.type!=='thinking'&&block.type!=='redactedThinking'&&(block.type!=='text'||!!replyText(block.text)))
  :!!replyText(message.content)));
}
/** Recorded calls own their inline slot from first appearance through completion.
 * Results already linked to a loaded call are removed by linkToolResults, not here. */
export function hasInlineChatContent(entry:ToolEntry):boolean {
 return hasVisibleChatContent(entry)||!!entry.model?.some(message=>message.role==='toolResult'||
  Array.isArray(message.content)&&message.content.some(block=>block?.type==='toolCall'));
}
// Some terminal ACP outcomes have no assistant prose to put in a bubble.
export function hasAcpOutcome(entry:ToolEntry):boolean {
 if(entry.kind!=='bob.runtime-assistant'||!entry.data||typeof entry.data!=='object')return false;
 const {runId,status}=entry.data as {runId?:unknown;status?:unknown};
 return typeof runId==='string'&&(status==='partial'||status==='refused');
}
/** Avoid briefly painting the same pre-tool reply in both the live header and
 * its recorded row. Match real call IDs, never text or tool names. */
export function isRecordedToolGeneration(entries:ToolEntry[],content:unknown):boolean {
 if(!Array.isArray(content))return false;
 const ids=content.filter(block=>block?.type==='toolCall'&&typeof block.id==='string'&&block.id).map(block=>block.id);
 if(!ids.length)return false;
 const recorded=new Set<string>();
 for(const entry of entries)for(const message of entry.model??[])if(message.role==='assistant'&&Array.isArray(message.content))for(const block of message.content)if(block?.type==='toolCall')recorded.add(block.id);
 return ids.every(id=>recorded.has(id));
}

/** Display-only: coalesce consecutive identical passive indicators, keeping the
 * newest event. Never move events across messages or discard stored history. */
export function compactMemoryStatuses<T extends ToolEntry>(entries:readonly T[]):T[]{
 const result:T[]=[];
 for(const entry of entries){
  const status=memoryStatusText(entry),last=result[result.length-1];
  if(status!==undefined&&last&&memoryStatusText(last)===status)result[result.length-1]=entry;
  else result.push(entry);
 }
 return result;
}

/** Compact presentation only; visible prose and unknown blocks keep message spacing. */
export function isCompactActivityEntry(entry:ToolEntry):boolean {
 if(entry.kind==='pi.reset'||parseAgentExchange(entry)!==undefined||memoryStatusText(entry)!==undefined||learningStatusText(entry)!==undefined||entry.kind==='bob.subagent-report')return true;
 if(entry.kind==='bob.user'||entry.kind==='pi.user'||!entry.model?.length)return false;
 let hasTool=false;
 for(const message of entry.model){
  if(message.role==='toolResult'){hasTool=true;continue;}
  if(message.role!=='assistant'||!Array.isArray(message.content))return false;
  for(const block of message.content){
   if(block?.type==='toolCall'){hasTool=true;continue;}
   if(block?.type==='thinking'||block?.type==='redactedThinking'||block?.type==='text'&&!replyText(block.text))continue;
   return false;
  }
 }
 return hasTool;
}

/** No extra message gutter inside a run of compact activity rows. */
export function chatEntryGap(first:ToolEntry|undefined,second:ToolEntry|undefined):number {
 return first&&second&&isCompactActivityEntry(first)&&isCompactActivityEntry(second)?0:CHAT_CONTENT_GAP;
}

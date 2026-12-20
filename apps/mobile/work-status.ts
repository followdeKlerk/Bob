import type {ComposerActivity} from './composer-activity';
import type {OutgoingMessage} from './message-outbox';
import {visibleOutgoing} from './message-outbox';
import {isActiveSubagent} from './chat-presentation';

export type QueueItemState='accepted'|'uncertain'|'sending'|'retrying'|'failed';

export type InspectableQueueItem={
 id:string;
 text:string;
 mode:'steer'|'followUp';
 attachmentCount:number;
 state:QueueItemState;
 stateLabel:string;
 detail?:string;
 canRetry:boolean;
 canCheckDelivery:boolean;
 raw:OutgoingMessage;
};

export type InspectableHelper={
 name:string;
 conversationId:number;
 status:'working'|'stopping'|'idle'|'unknown';
 statusLabel:string;
 active:boolean;
};

export type WorkQueueSnapshot={
 activityText:string;
 busy:boolean;
 stopping:boolean;
 waitingForAnswer:boolean;
 queue:InspectableQueueItem[];
 helpers:InspectableHelper[];
 activeHelperCount:number;
 unconfirmedCount:number;
 failedCount:number;
 localPendingCount:number;
 acceptedQueuedCount:number;
 hasInspectableWork:boolean;
 pillLabel?:string;
};

function helperStatus(status?:string):InspectableHelper['status']{
 if(status==='working'||status==='stopping'||status==='idle')return status;
 return 'unknown';
}

function helperStatusLabel(status:InspectableHelper['status']):string{
 return {working:'Running',stopping:'Stopping',idle:'Idle',unknown:'Status unavailable'}[status];
}

export function isNativeBackgroundItem(item:OutgoingMessage):boolean{
 return !item.foregroundDeviceId&&!item.foregroundUnsent&&(item.notificationReply===true||(!item.foregroundOnly&&item.files.length===0));
}

export function canCheckOutgoingDelivery(item:OutgoingMessage,ordinaryChat:boolean,backgroundStatusAvailable=false):boolean{
 if(!ordinaryChat||!item.rejected||(!item.admitted&&!item.uncertain))return false;
 if(item.foregroundDeviceId)return true;
 return isNativeBackgroundItem(item)&&backgroundStatusAvailable;
}

export function canRetryOutgoingFromQueue(item:OutgoingMessage,ordinaryChat:boolean):boolean{
 return ordinaryChat&&!!item.rejected&&!item.admitted&&!item.uncertain;
}

export function parseDeliveryAdmission(admission:unknown):{status:string;entry?:number;reason?:string}|undefined{
 if(admission===null||admission===undefined)return undefined;
 if(typeof admission!=='object'||typeof (admission as {status?:unknown}).status!=='string')throw Error('Invalid delivery receipt');
 const entry=(admission as {entry?:unknown}).entry;
 if(entry!==undefined&&(typeof entry!=='number'||!Number.isSafeInteger(entry)||entry<=0))throw Error('Invalid delivery receipt');
 const reason=(admission as {reason?:unknown}).reason;
 return {status:(admission as {status:string}).status,...(entry!==undefined?{entry}:{}),...(typeof reason==='string'?{reason}:{})};
}

function queueItemFromOutgoing(item:OutgoingMessage,ordinaryChat:boolean,backgroundStatusAvailable:boolean):InspectableQueueItem{
 const mode=item.message.mode==='followUp'?'followUp':'steer';
 const text=item.message.text.trim()||(item.files.length?`${item.files.length} ${item.files.length===1?'attachment':'attachments'}`:'Message');
 if(item.admitted){
  const canCheck=canCheckOutgoingDelivery(item,ordinaryChat,backgroundStatusAvailable);
  return {
   id:item.id,
   text,
   mode,
   attachmentCount:item.files.length,
   state:'accepted',
   stateLabel:'Accepted · queued',
   detail:item.rejected
    ?(item.lastError??(canCheck?'Accepted by workstation. Check delivery status without resending.':isNativeBackgroundItem(item)&&!backgroundStatusAvailable?'Accepted by workstation. Native background status is unavailable here; nothing was resent.':'Accepted by workstation. Cannot be edited or cancelled from this queue.'))
    :'Accepted by workstation. Cannot be edited or cancelled from this queue.',
   canRetry:false,
   canCheckDelivery:canCheck,
   raw:item,
  };
 }
 if(item.uncertain){
  const canCheck=canCheckOutgoingDelivery(item,ordinaryChat,backgroundStatusAvailable);
  return {
   id:item.id,
   text,
   mode,
   attachmentCount:item.files.length,
   state:'uncertain',
   stateLabel:'Delivery unconfirmed',
   detail:item.lastError??(canCheck?'The request may have reached the workstation. Check delivery without resending.':isNativeBackgroundItem(item)&&!backgroundStatusAvailable?'Delivery unconfirmed. Native background status is unavailable here; nothing was resent.':'Delivery unconfirmed. Original delivery identity is unavailable; nothing was resent.'),
   canRetry:false,
   canCheckDelivery:canCheck,
   raw:item,
  };
 }
 if(item.rejected){
  return {
   id:item.id,
   text,
   mode,
   attachmentCount:item.files.length,
   state:'failed',
   stateLabel:'Local · not sent',
   detail:item.lastError??'Not sent. Your message is still kept locally.',
   canRetry:canRetryOutgoingFromQueue(item,ordinaryChat),
   canCheckDelivery:false,
   raw:item,
  };
 }
 if(item.attempts){
  return {
   id:item.id,
   text,
   mode,
   attachmentCount:item.files.length,
   state:'retrying',
   stateLabel:'Local · retrying',
   detail:item.lastError??'Retrying automatically from this device.',
   canRetry:false,
   canCheckDelivery:false,
   raw:item,
  };
 }
 return {
  id:item.id,
  text,
  mode,
  attachmentCount:item.files.length,
  state:'sending',
  stateLabel:'Local · sending',
  detail:'Waiting to reach the workstation.',
  canRetry:false,
  canCheckDelivery:false,
  raw:item,
 };
}

/** Projects strictly authoritative work, queue and helper states for one chat scope.
 * Never fabricates progress or implies accepted/uncertain messages can be undone. */
export function buildWorkQueueSnapshot(input:{
 scope:string;
 entries:{id:number;data?:unknown}[];
 outgoing:OutgoingMessage[];
 activity:ComposerActivity;
 busy:boolean;
 waitingForAnswer:boolean;
 ordinaryChat:boolean;
 backgroundStatusAvailable?:boolean;
 agents:readonly [string,{conversationId:number;status?:string}][];
}):WorkQueueSnapshot{
 const scopedOutgoing=input.scope?visibleOutgoing(input.outgoing,input.scope,input.entries):[];
 const queue=scopedOutgoing.map(item=>queueItemFromOutgoing(item,input.ordinaryChat,!!input.backgroundStatusAvailable));
 const helpers:InspectableHelper[]=[];
 if(input.ordinaryChat){
  const seenHelpers=new Set<number>();
  for(const [name,agent] of input.agents){
   if(seenHelpers.has(agent.conversationId))continue;
   seenHelpers.add(agent.conversationId);
   const status=helperStatus(agent.status);
   helpers.push({
    name,
    conversationId:agent.conversationId,
    status,
    statusLabel:helperStatusLabel(status),
    active:isActiveSubagent(agent.status),
   });
  }
 }
 const activeHelperCount=helpers.filter(item=>item.active).length;
 const unconfirmedCount=queue.filter(item=>item.state==='uncertain').length;
 const failedCount=queue.filter(item=>item.state==='failed').length;
 const localPendingCount=queue.filter(item=>item.state==='sending'||item.state==='retrying').length;
 const acceptedQueuedCount=queue.filter(item=>item.state==='accepted').length;
 const stopping=input.activity.phase==='stopping';
 const hasInspectableWork=input.busy||stopping||input.waitingForAnswer||activeHelperCount>0||queue.length>0;

 let pillLabel:string|undefined;
 if(unconfirmedCount>0){
  pillLabel=unconfirmedCount===1?'1 unconfirmed':`${unconfirmedCount} unconfirmed`;
 }else if(failedCount>0){
  pillLabel=failedCount===1?'1 not sent':`${failedCount} not sent`;
 }else if(queue.length>0){
  pillLabel=input.busy?`Working · ${queue.length} queued`:`${queue.length} queued`;
 }else if(stopping){
  pillLabel='Stopping…';
 }else if(activeHelperCount>0){
  pillLabel=input.busy?`Working · ${activeHelperCount} ${activeHelperCount===1?'helper':'helpers'}`:`${activeHelperCount} ${activeHelperCount===1?'helper':'helpers'} active`;
 }else if(input.busy){
  pillLabel=input.activity.text;
 }else if(input.waitingForAnswer){
  pillLabel='Waiting for answer';
 }

 return {
  activityText:input.activity.text,
  busy:input.busy,
  stopping,
  waitingForAnswer:input.waitingForAnswer,
  queue,
  helpers,
  activeHelperCount,
  unconfirmedCount,
  failedCount,
  localPendingCount,
  acceptedQueuedCount,
  hasInspectableWork,
  pillLabel,
 };
}

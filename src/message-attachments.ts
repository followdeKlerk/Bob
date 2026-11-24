import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {defineDoc,type Tx,type ConversationId} from '@earendil-works/pi-durable';
import {Attachment,AttachmentIds} from './contracts.js';
import {HttpError} from './errors.js';
import type {State} from './state.js';

// Additive document; historical uploads are unclaimed until an explicit message
// admission. Never backfill by timestamp, order, filename or model text.
export const MessageAttachmentOwners=defineDoc<{owners:Record<string,string>}>({kind:'bob.message-attachment-owners',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({owners:{}})});
/** Must run in the SAME transaction as the owner input admission. A native upload
 * receipt AND matching immutable metadata are required; generated files and IDs
 * from another conversation cannot be borrowed. Reusing an ID is not ownership. */
export async function claimMessageAttachments(tx:Tx,state:State,conversationId:ConversationId,requestId:string,raw:unknown){
 const ids=AttachmentIds.parse(raw),attachments:ReturnType<typeof Attachment.parse>[]=[];
 if(!ids.length)return attachments;
 const doc=await tx.doc(MessageAttachmentOwners,conversationId);
 for(const id of ids){
  if(doc.owners[id]&&doc.owners[id]!==requestId)throw new HttpError(409,'Attachment already belongs to another message');
  let meta:ReturnType<typeof Attachment.parse>;
  try{meta=Attachment.parse(JSON.parse(readFileSync(join(state.dir,'artifacts',String(conversationId),id+'.json'),'utf8')));}
  catch{throw new HttpError(400,'Attachment is not a confirmed upload in this conversation');}
  if(meta.id!==id||meta.conversationId!==conversationId||!existsSync(join(state.dir,'artifacts',String(conversationId),id))||!await tx.submissionByRequest(conversationId,`artifact:${id}`))throw new HttpError(400,'Attachment is not a confirmed upload in this conversation');
  attachments.push(meta);
 }
 for(const id of ids)doc.owners[id]=requestId;
 return attachments;
}

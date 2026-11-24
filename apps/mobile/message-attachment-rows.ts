import {Attachment,MAX_MESSAGE_ATTACHMENTS} from '../../src/contracts';
import {attachmentType} from './components/attachment-type';
import type {ReplyEntry} from './chat-replies';
import type {ImageArtifact} from './image-attachment-rows';
import type {OutgoingMessage} from './message-outbox';

export type MessageAttachmentRow=ReplyEntry&{messageImages?:readonly ImageArtifact[]};
/** Explicit server metadata or the original scoped outbox file IDs are the ONLY
 * association evidence. Confirmed metadata is self-contained across reloads and
 * unloaded artifact windows. Unassociated/ambiguous artifacts retain their rows. */
export function messageAttachmentRows(entries:readonly ReplyEntry[],raw:readonly ReplyEntry[],conversationId:number|undefined,outgoing:readonly OutgoingMessage[]=[],scope?:string):MessageAttachmentRow[]{
 // Projection-only fields are never accepted from transport or an old scope.
 entries=entries.map(entry=>{if(!('messageImages' in entry))return entry;const {messageImages:_,...clean}=entry as MessageAttachmentRow;return clean;});
 const uploads=new Map<string,ImageArtifact>();
 for(const entry of raw){
  if(entry.kind!=='bob.artifact')continue;
  const parsed=Attachment.safeParse(entry.data);
  if(parsed.success&&parsed.data.conversationId===conversationId&&attachmentType(parsed.data.name,parsed.data.mime).kind==='image')uploads.set(parsed.data.id,parsed.data);
 }
 const candidates=new Map<ReplyEntry,ImageArtifact[]>(),claims=new Map<string,number>();
 for(const entry of entries){
  if(entry.kind!=='bob.user')continue;
  const data=entry.data as {requestId?:unknown;attachments?:unknown}|undefined;
  let images:ImageArtifact[]=[];
  if(entry.id>0&&Array.isArray(data?.attachments)){
   const parsed=Attachment.array().max(MAX_MESSAGE_ATTACHMENTS).safeParse(data.attachments);
   if(parsed.success&&parsed.data.every(file=>file.conversationId===conversationId)&&new Set(parsed.data.map(file=>file.id)).size===parsed.data.length)images=parsed.data.filter(file=>attachmentType(file.name,file.mime).kind==='image');
  }else if(entry.id<0){
   const local=outgoing.find(item=>item.scope===scope&&item.chat===conversationId&&item.localId===entry.id&&item.id===data?.requestId);
   if(local)images=local.files.flatMap(file=>uploads.has(file.id)?[uploads.get(file.id)!]:[]);
  }
  candidates.set(entry,images);
  for(const image of images)claims.set(image.id,(claims.get(image.id)??0)+1);
 }
 const associated=new Set<string>();
 const result=entries.map(entry=>{
  const images=candidates.get(entry)?.filter(image=>claims.get(image.id)===1);
  if(!images?.length)return entry;
  images.forEach(image=>associated.add(image.id));
  return {...entry,messageImages:images};
 });
 return result.filter(entry=>{
  if(entry.kind!=='bob.artifact')return true;
  const parsed=Attachment.safeParse(entry.data);
  return !parsed.success||parsed.data.conversationId!==conversationId||!associated.has(parsed.data.id);
 });
}

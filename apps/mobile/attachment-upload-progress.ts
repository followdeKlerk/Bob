import {AppState,DeviceEventEmitter,NativeModules} from 'react-native';
import type {OutgoingMessage} from './message-outbox';
import type {DraftAttachment} from './components/attachment-thumbnail';
export type AttachmentProgress={stage:'preparing'|'uploading'|'confirming'|'uploaded'|'failed';bytes?:number;total?:number};
const key=(item:Pick<OutgoingMessage,'scope'|'id'>,id:string)=>JSON.stringify([item.scope,item.id,id]);
/** Presentation only. Never persisted, never used to decide whether to resend. */
export class AttachmentProgressStore {
 private values=new Map<string,AttachmentProgress>();
 private tokens=new Map<string,object>();
 private listeners=new Set<()=>void>();
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn);};};
 get=(item:Pick<OutgoingMessage,'scope'|'id'>,id:string)=>this.values.get(key(item,id));
 begin(item:Pick<OutgoingMessage,'scope'|'id'>,id:string){
  const k=key(item,id),token={};this.tokens.set(k,token);
  const update=(value:AttachmentProgress)=>{if(this.tokens.get(k)!==token)return;this.values.set(k,value);this.listeners.forEach(fn=>fn());};
  update({stage:'preparing'});
  return {update,finish:(value:AttachmentProgress)=>{update(value);if(this.tokens.get(k)===token)this.tokens.delete(k);}};
 }
 retain(items:OutgoingMessage[]){
  const live=new Set(items.filter(item=>!item.admitted).flatMap(item=>item.files.map(file=>key(item,file.id))));
  let changed=false;for(const k of this.values.keys())if(!live.has(k)){this.values.delete(k);this.tokens.delete(k);changed=true;}
  if(changed)this.listeners.forEach(fn=>fn());
 }
}
export const attachmentProgress=new AttachmentProgressStore();
let sequence=0;
const active=new Set<()=>void>();
export function cancelAttachmentUploads(){for(const cancel of active)cancel();}
/** A unique native attempt token fences queued events from earlier attempts. */
export async function uploadWithProgress(item:OutgoingMessage,file:DraftAttachment,url:string,password:string,limit:number){
 const progress=attachmentProgress.begin(item,file.id);
 const native=NativeModules.BobFiles;
 const transferId=`attachment-${Date.now()}-${++sequence}`;
 let cancelled=false,complete=false;
 const cancel=()=>{if(complete||cancelled)return;cancelled=true;progress.finish({stage:'failed'});void native.cancelAttachmentUpload?.(transferId);};
 active.add(cancel);
 const events=DeviceEventEmitter.addListener('BobAttachmentUploadProgress',(event:{transferId:string;bytes:number;total?:number})=>{
  if(cancelled||complete||event.transferId!==transferId||!Number.isFinite(event.bytes)||event.bytes<0)return;
  const total=typeof event.total==='number'&&Number.isFinite(event.total)&&event.total>0?event.total:undefined;
  progress.update({stage:total!==undefined&&event.bytes>=total?'confirming':'uploading',bytes:event.bytes,total});
 });
 const state=AppState.addEventListener('change',value=>{if(value==='background'||value==='inactive')cancel();});
 try{
  if(native.uploadAttachmentWithProgress)await native.uploadAttachmentWithProgress(file.id,url,password,item.backend.backendId,limit,transferId);
  else {progress.update({stage:'uploading'});await native.uploadAttachment(file.id,url,password,item.backend.backendId,limit);}
  if(cancelled)throw Error('Attachment transfer interrupted; waiting to retry');
  progress.finish({stage:'uploaded'});
 }catch(error){progress.finish({stage:'failed'});throw error;}
 finally{complete=true;active.delete(cancel);events.remove();state.remove();}
}

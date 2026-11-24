import AsyncStorage from '@react-native-async-storage/async-storage';
import {attachmentMessageProblem} from '../../src/contracts';
import {MessageOutbox,editableUnsentAttachments} from './message-outbox';

const KEY='attachment-cleanup:v1';
/** Write-ahead tombstones are independent of the message row: confirmation may
 * remove that row before native deletion succeeds. On restart a still-referenced
 * tombstone is harmless, and a failed native/storage cleanup remains retryable. */
export class AttachmentCleanup {
 private ids:Set<string>|undefined;
 private tail:Promise<unknown>=Promise.resolve();
 constructor(private box:MessageOutbox,private otherReferences:()=>readonly string[],private release:(id:string)=>Promise<unknown>){}
 private serialize<T>(work:()=>Promise<T>):Promise<T>{const job=this.tail.catch(()=>{}).then(work);this.tail=job;return job;}
 private async read(){
  if(this.ids)return this.ids;
  const values=JSON.parse(await AsyncStorage.getItem(KEY)??'[]');
  if(!Array.isArray(values)||values.some(id=>typeof id!=='string'||!id))throw Error('Attachment cleanup history is unreadable');
  return this.ids=new Set<string>(values);
 }
 private async write(ids:Set<string>){await AsyncStorage.setItem(KEY,JSON.stringify([...ids]));this.ids=ids;}
 private referenced(id:string){return this.box.items.some(item=>item.files.some(file=>file.id===id)||item.message.attachmentIds?.includes(id))||this.otherReferences().includes(id);}
 async removeFromMessage(requestId:string,fileId:string,scope:string){
  const current=()=>this.box.items.find(item=>item.id===requestId&&item.scope===scope&&item.rejected&&item.attachmentRecovery&&editableUnsentAttachments(item)&&item.files.some(file=>file.id===fileId));
  if(!current())return;
  // A durable tombstone MUST precede removing the last durable file reference.
  await this.serialize(async()=>{const ids=await this.read();await this.write(new Set([...ids,fileId]));});
  const item=current();if(!item)return;
  const files=item.files.filter(file=>file.id!==fileId),{attachmentIds:_,...message}=item.message;
  await this.box.update(item.id,{files,message,lastError:attachmentMessageProblem(message.text,files.length)??'Attachments updated. Retry sending when ready.'});
  await this.drain();
 }
 drain(){return this.serialize(async()=>{
  // Never trust in-memory references following a failed outbox write.
  const ids=await this.read();if(!ids.size)return;
  await this.box.saved();
  for(const id of [...ids]){
   if(this.referenced(id))continue;
   try{await this.release(id);}catch{continue;}
   // Native removal is idempotent. If publishing completion fails, retain the
   // old tombstone so the next owner/restart safely retries the same cleanup.
   const remaining=new Set((await this.read()));remaining.delete(id);await this.write(remaining);
  }
 });}
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import {AttachmentCleanup} from '../attachment-cleanup';
import {MessageOutbox,type OutgoingMessage} from '../message-outbox';
import {readOutbox} from '../outbox-storage';
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),clear:jest.fn(async()=>values.clear())};});
const KEY='attachment-cleanup:v1',write=(AsyncStorage.setItem as jest.Mock).getMockImplementation()!;
const file={id:'image-id',name:'image.png',mime:'image/png',uri:'file:///staged'};
const item=(id='request'):OutgoingMessage=>({id,scope:'backend:7',backend:{backendId:'backend',endpoint:'https://backend.invalid',name:'backend'},chat:7,localId:-1,rejected:true,attachmentRecovery:true,messagePost:'never',message:{requestId:id,text:'photos',mode:'steer',allowSubagents:false},files:[file]});
async function setup(){const box=new MessageOutbox();await box.ready;await box.add(item());return box;}
beforeEach(async()=>{jest.mocked(AsyncStorage.setItem).mockImplementation(write);await AsyncStorage.clear();});
afterEach(()=>jest.restoreAllMocks());
test('native release follows both the durable tombstone and edited outbox save',async()=>{
 const box=await setup(),release=jest.fn(async()=>{
  expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([file.id]);expect((await readOutbox() as OutgoingMessage[])[0].files).toEqual([]);
 });
 await new AttachmentCleanup(box,()=>[],release).removeFromMessage('request',file.id,'backend:7');expect(release).toHaveBeenCalledWith(file.id);expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([]);
});
test('native failure remains durable even after the original message disappears, and retries on reopen',async()=>{
 const box=await setup(),fail=jest.fn(async()=>{throw Error('native unavailable');});
 await new AttachmentCleanup(box,()=>[],fail).removeFromMessage('request',file.id,'backend:7');await box.remove('request');expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([file.id]);
 const reopened=new MessageOutbox();await reopened.ready;const release=jest.fn(async()=>{});await new AttachmentCleanup(reopened,()=>[],release).drain();expect(release).toHaveBeenCalledWith(file.id);expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([]);
});
test('other queued messages and drafts retain shared native files until all references are gone',async()=>{
 const box=await setup();await box.add(item('other'));let drafts=[file.id];const release=jest.fn(async()=>{}),cleanup=new AttachmentCleanup(box,()=>drafts,release);
 await cleanup.removeFromMessage('request',file.id,'backend:7');expect(release).not.toHaveBeenCalled();await box.remove('other');await cleanup.drain();expect(release).not.toHaveBeenCalled();drafts=[];await cleanup.drain();expect(release).toHaveBeenCalledTimes(1);
});
test('failed outbox persistence never releases native data; the tombstone survives for a later successful save',async()=>{
 const box=await setup(),release=jest.fn(async()=>{}),cleanup=new AttachmentCleanup(box,()=>[],release);
 jest.mocked(AsyncStorage.setItem).mockImplementation(async(key,value)=>{if(key.startsWith('message-outbox:'))throw Error('disk full');return write(key,value);});
 await expect(cleanup.removeFromMessage('request',file.id,'backend:7')).rejects.toThrow('disk full');expect(release).not.toHaveBeenCalled();expect((await readOutbox() as OutgoingMessage[])[0].files).toEqual([file]);expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([file.id]);
 jest.mocked(AsyncStorage.setItem).mockImplementation(write);await cleanup.drain();expect(release).toHaveBeenCalledTimes(1);expect((await readOutbox() as OutgoingMessage[])[0].files).toEqual([]);
});
test('failed tombstone persistence leaves message and staged file untouched',async()=>{
 const box=await setup(),release=jest.fn(async()=>{});jest.mocked(AsyncStorage.setItem).mockImplementation(async(key,value)=>{if(key===KEY)throw Error('ledger unavailable');return write(key,value);});
 await expect(new AttachmentCleanup(box,()=>[],release).removeFromMessage('request',file.id,'backend:7')).rejects.toThrow('ledger unavailable');expect(box.items[0].files).toEqual([file]);expect(release).not.toHaveBeenCalled();
});
test('historical recovery flags and concurrent loss of positive evidence cannot authorize editing or cleanup',async()=>{
 const box=await setup(),release=jest.fn(async()=>{}),cleanup=new AttachmentCleanup(box,()=>[],release);
 await box.update('request',{messagePost:undefined,foregroundDeviceId:'paired',foregroundUnsent:undefined});await cleanup.removeFromMessage('request',file.id,'backend:7');expect(box.items[0].files).toEqual([file]);expect(release).not.toHaveBeenCalled();
 await box.update('request',{messagePost:'never'});let finish!:()=>void;const gate=new Promise<void>(resolve=>{finish=resolve;});
 jest.mocked(AsyncStorage.setItem).mockImplementation(async(key,value)=>{if(key===KEY)await gate;return write(key,value);});
 const removal=cleanup.removeFromMessage('request',file.id,'backend:7');await box.update('request',{messagePost:'possible',rejected:false});finish();await removal;expect(box.items[0].files).toEqual([file]);expect(release).not.toHaveBeenCalled();
});
test('failed cleanup completion write retains a durable idempotent retry after native deletion',async()=>{
 const box=await setup(),release=jest.fn(async()=>{}),cleanup=new AttachmentCleanup(box,()=>[],release);
 jest.mocked(AsyncStorage.setItem).mockImplementation(async(key,value)=>{if(key===KEY&&value==='[]')throw Error('completion save failed');return write(key,value);});
 await expect(cleanup.removeFromMessage('request',file.id,'backend:7')).rejects.toThrow('completion save failed');expect(release).toHaveBeenCalledTimes(1);expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([file.id]);
 jest.mocked(AsyncStorage.setItem).mockImplementation(write);await new AttachmentCleanup(box,()=>[],release).drain();expect(release).toHaveBeenCalledTimes(2);expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toEqual([]);
});

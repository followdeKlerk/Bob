import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AccessibilityInfo,Animated,AppState,DeviceEventEmitter,Image,NativeModules} from 'react-native';
import {OutgoingAttachments,attachmentTransferLabel} from '../components/outgoing-attachments';
import {AttachmentThumbnail} from '../components/attachment-thumbnail';
import {AttachmentProgressStore,attachmentProgress,uploadWithProgress} from '../attachment-upload-progress';
import type {OutgoingMessage} from '../message-outbox';
import {mergeOutgoing,visibleOutgoing} from '../message-outbox';
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn()}));
jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{})}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:()=>()=>null}));
jest.mock('react-native-svg',()=>({__esModule:true,default:'Svg',Circle:'Circle'}));
const image={id:'photo',name:'drawing.png',mime:'image/png',uri:'file:///private/draft'};
const pdf={id:'pdf',name:'notes.pdf',mime:'application/pdf',uri:'file:///private/document'};
const item=(id='one',scope='backend:7'):OutgoingMessage=>({id,scope,backend:{backendId:'backend',endpoint:'https://paired.ts.net',name:'Backend'},chat:7,localId:id==='one'?-1:-2,afterEntryId:4,files:[image,pdf],message:{requestId:id,text:'mixed',mode:'steer',allowSubagents:true}});
const deferred=()=>{let resolve!:(value?:unknown)=>void;let reject!:(error:Error)=>void;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
afterEach(async()=>{await act(async()=>attachmentProgress.retain([]));jest.restoreAllMocks();});
test('mixed images, documents, audio and video paint immediately in attachment order without transfer metadata leakage',async()=>{
 const outgoing={...item(),files:[image,pdf,{...pdf,id:'audio',name:'recording.m4a',mime:'audio/mp4'},{...pdf,id:'video',name:'clip.mp4',mime:'video/mp4'}]};
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<OutgoingAttachments item={outgoing}/>);});
 expect(tree.root.findAllByType(AttachmentThumbnail).map(node=>node.props.name)).toEqual(['drawing.png','notes.pdf','recording.m4a','clip.mp4']);
 expect(tree.root.findAllByType(Image)).toHaveLength(1);
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='progressbar').map(node=>node.props.accessibilityValue)).toEqual(Array(4).fill({text:'Waiting to upload'}));
 const labels=tree.root.findAll(node=>typeof node.props.accessibilityLabel==='string').map(node=>node.props.accessibilityLabel).join(' ');
 expect(labels).not.toMatch(/private|file:\/\//);
 await act(async()=>tree.update(<OutgoingAttachments item={outgoing} remoteArtifactIds={['photo']}/>));
 expect(tree.root.findAllByType(AttachmentThumbnail).map(node=>node.props.name)).toEqual(['notes.pdf','recording.m4a','clip.mp4']);
 await act(async()=>tree.unmount());
});
test('actual bytes produce a static accessible ring; confirming, uploaded, failure and retry have distinct semantics and stable layout',async()=>{
 let tree!:Renderer.ReactTestRenderer;const outgoing=item();
 await act(async()=>{tree=Renderer.create(<OutgoingAttachments item={outgoing}/>);});
 let attempt!:ReturnType<typeof attachmentProgress.begin>;
 await act(async()=>{attempt=attachmentProgress.begin(outgoing,'photo');attempt.update({stage:'uploading',bytes:25,total:100});});
 let bar=tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='progressbar')[0];
 expect(bar.props.accessibilityValue).toEqual({min:0,max:100,now:25,text:'Uploading 25%'});
 const layout=bar.props.style;
 await act(async()=>attempt.update({stage:'confirming',bytes:100,total:100}));
 bar=tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='progressbar')[0];expect(bar.props.accessibilityValue).toEqual({text:'Confirming upload'});expect(bar.props.style).toEqual(layout);
 await act(async()=>attempt.finish({stage:'uploaded'}));
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='progressbar')[0].props.accessibilityValue.text).toBe('Uploaded · awaiting send');
 await act(async()=>tree.update(<OutgoingAttachments item={{...outgoing,rejected:true}}/>));
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='progressbar')[0].props.accessibilityValue.text).toBe('Uploaded · message not sent');
 expect(attachmentTransferLabel({stage:'uploading'},outgoing)).toBe('Uploading');
 expect(attachmentTransferLabel({stage:'uploaded'},{...outgoing,admitted:true})).toBe('Uploaded · awaiting delivery');
 // No animation/timers exist: reduced motion uses the same static geometry.
 expect(tree.root.findAll(node=>node.type==='Svg' as any)).toHaveLength(2);
 await act(async()=>tree.unmount());
});
test('attempt, artifact and scope fences reject late events; retirement cannot resurrect progress',()=>{
 const store=new AttachmentProgressStore(),a=item(),b=item('two'),other=item('one','other:7');
 const old=store.begin(a,'photo'),current=store.begin(a,'photo');
 old.update({stage:'uploading',bytes:99,total:100});expect(store.get(a,'photo')).toEqual({stage:'preparing'});
 current.update({stage:'uploading',bytes:20,total:100});store.begin(b,'photo').finish({stage:'uploaded'});store.begin(other,'photo').finish({stage:'failed'});
 expect(store.get(a,'pdf')).toBeUndefined();expect(store.get(b,'photo')?.stage).toBe('uploaded');expect(store.get(other,'photo')?.stage).toBe('failed');
 store.retain([b]);current.update({stage:'uploaded'});expect(store.get(a,'photo')).toBeUndefined();
});
test('native byte events are attempt-scoped, finish only after response, and background cancellation fences late callbacks',async()=>{
 const first=deferred();NativeModules.BobFiles={uploadAttachmentWithProgress:jest.fn(()=>first.promise),cancelAttachmentUpload:jest.fn()};
 let stateListener!:(value:string)=>void;const remove=jest.fn();jest.spyOn(AppState,'addEventListener').mockImplementation(((_event:string,fn:any)=>{stateListener=fn;return {remove};}) as any);
 const outgoing=item();const send=uploadWithProgress(outgoing,image,'https://paired.ts.net/upload','secret',1000);
 const transferId=NativeModules.BobFiles.uploadAttachmentWithProgress.mock.calls[0][5];
 DeviceEventEmitter.emit('BobAttachmentUploadProgress',{transferId:'old',bytes:99,total:100});expect(attachmentProgress.get(outgoing,'photo')?.stage).toBe('preparing');
 DeviceEventEmitter.emit('BobAttachmentUploadProgress',{transferId,bytes:10});expect(attachmentProgress.get(outgoing,'photo')).toEqual({stage:'uploading',bytes:10,total:undefined});
 DeviceEventEmitter.emit('BobAttachmentUploadProgress',{transferId,bytes:40,total:100});expect(attachmentProgress.get(outgoing,'photo')).toEqual({stage:'uploading',bytes:40,total:100});
 DeviceEventEmitter.emit('BobAttachmentUploadProgress',{transferId,bytes:100,total:100});expect(attachmentProgress.get(outgoing,'photo')?.stage).toBe('confirming');
 first.resolve();await send;expect(attachmentProgress.get(outgoing,'photo')?.stage).toBe('uploaded');expect(remove).toHaveBeenCalled();
 const second=deferred();NativeModules.BobFiles.uploadAttachmentWithProgress.mockReturnValue(second.promise);
 const retry=uploadWithProgress(outgoing,image,'https://paired.ts.net/upload','secret',1000);const rejected=expect(retry).rejects.toThrow('interrupted');
 stateListener('background');expect(NativeModules.BobFiles.cancelAttachmentUpload).toHaveBeenCalledTimes(1);
 DeviceEventEmitter.emit('BobAttachmentUploadProgress',{transferId,bytes:100,total:100});expect(attachmentProgress.get(outgoing,'photo')?.stage).toBe('failed');second.resolve();await rejected;
});
test('unknown native length and failed transfers never invent percentages; mixed message ordering/reconciliation retains original identity',async()=>{
 NativeModules.BobFiles={uploadAttachmentWithProgress:jest.fn().mockRejectedValue(Error('offline'))};
 await expect(uploadWithProgress(item(),pdf,'https://paired.ts.net/upload','secret',1000)).rejects.toThrow('offline');
 expect(attachmentProgress.get(item(),'pdf')).toEqual({stage:'failed'});
 const entries=[{id:4,kind:'pi.assistant',data:{}}],items=[item(),item('two')];
 const make=(value:OutgoingMessage)=>({id:value.localId,kind:'bob.user',data:{requestId:value.id}});
 expect(mergeOutgoing(entries,items,'backend:7',make).map(value=>value.id)).toEqual([-2,-1,4]);
 expect(visibleOutgoing(items,'backend:7',[{id:5,data:{requestId:'one'}}]).map(value=>value.id)).toEqual(['two']);
});
test.each([false,true])('indeterminate indicator is static and has no animation dependency with reduced motion=%s',async reduced=>{
 jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(reduced);
 const timing=jest.spyOn(Animated,'timing'),loop=jest.spyOn(Animated,'loop');
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<OutgoingAttachments item={item()}/>);});
  const bar=tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='progressbar')[0];
  expect(bar.props.accessibilityValue).toEqual({text:'Waiting to upload'});
  expect(bar.props.style.height).toBe(48);expect(timing).not.toHaveBeenCalled();expect(loop).not.toHaveBeenCalled();
 }finally{await act(async()=>tree?.unmount());}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {AttachmentIds,MAX_MESSAGE_ATTACHMENTS,attachmentMessageProblem,Message,AttachmentTransferLimits,TransferLimits} from '../src/contracts.js';
import {DelegationCommands} from '../src/delegation-command.js';
import {Questions} from '../src/documents.js';
import {readDelegationConfig} from '../src/delegation-config.js';
import {readDelegationBehavior} from '../src/delegation-behavior.js';
import {MessageAttachmentOwners} from '../src/message-attachments.js';

test('optional bounded unique attachment IDs preserve the legacy contract',()=>{
 const message={requestId:randomUUID(),text:'photos',mode:'followUp'};
 assert.equal(Message.parse(message).attachmentIds,undefined);
 assert.deepEqual(Message.parse({...message,attachmentIds:[]}).attachmentIds,[]);
 assert.ok(Message.safeParse({...message,attachmentIds:[randomUUID()]}).success);
 assert.ok(AttachmentIds.safeParse(Array.from({length:MAX_MESSAGE_ATTACHMENTS},()=>randomUUID())).success);
 assert.equal(attachmentMessageProblem('photos',MAX_MESSAGE_ATTACHMENTS),undefined);assert.match(attachmentMessageProblem('photos',MAX_MESSAGE_ATTACHMENTS+1)!,/Remove/);
 assert.equal(attachmentMessageProblem('/delegation',0),undefined);assert.match(attachmentMessageProblem('/delegation auto on',1)!,/text-only/);
 const id=randomUUID();
 for(const ids of [[id,id],['../../other'],Array.from({length:33},()=>randomUUID()),[7],null])assert.equal(AttachmentIds.safeParse(ids).success,false);
 assert.deepEqual(TransferLimits.parse({uploadLimit:1024}),{uploadLimit:1024});
 assert.equal(AttachmentTransferLimits.parse({uploadLimit:1024}).messageAttachments,undefined);
 assert.equal(AttachmentTransferLimits.parse({uploadLimit:1024,messageAttachments:1}).messageAttachments,1);
});

test('HTTP attachments require same-conversation uploaded receipts, persist exact metadata and have one immutable message owner',{timeout:30000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-message-attachments-')),state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(faux.provider);faux.setResponses(Array.from({length:10},()=>fauxAssistantMessage('done')));
 const runtime=await openRuntime(state,models),app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'attachments');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id};
 let closed=false;
 const post=(path:string,body:unknown,extra:Record<string,string>={})=>fetch(base+path,{method:'POST',headers:{...headers,'content-type':'application/json',...extra},body:typeof body==='string'?body:JSON.stringify(body)});
 const create=async()=>{const response=await post('chats',{title:'photos',model:{provider:'faux',modelId:'faux-1'}});assert.equal(response.status,201);return (await response.json() as any).id as number;};
 try{
  const legacy=await fetch(base+'transfer-limits',{headers});assert.deepEqual(Object.keys(await legacy.json() as object),['uploadLimit']);
  const capable=await fetch(base+'transfer-limits?messageAttachments=1',{headers});assert.equal((await capable.json() as any).messageAttachments,1);
  const id=await create(),other=await create(),uploadIds=[randomUUID(),randomUUID()];
  const uploaded=[];
  for(const uploadId of uploadIds){const response=await post(`chats/${id}/artifacts?uploadId=${uploadId}`,'original',{'content-type':'text/plain','x-file-name':'photo.txt'});assert.ok(response.ok,await response.clone().text());uploaded.push(await response.json());}
  const missing=randomUUID(),requestId=randomUUID(),send=(chat:number,ids:unknown,request=randomUUID())=>post(`chats/${chat}/messages`,{requestId:request,text:'Look at these',mode:'followUp',attachmentIds:ids});
  assert.equal((await send(other,uploadIds)).status,400,'cannot borrow another conversation upload');
  assert.equal((await send(id,[uploadIds[0],missing])).status,400,'partial invalid list is not admitted');
  assert.equal((await send(id,[uploadIds[0],uploadIds[0]])).status,400,'duplicates rejected');
  assert.equal((await send(id,['../escape'])).status,400);
  // A same-folder sidecar/file is not authority without a native upload receipt.
  const unrecorded=randomUUID(),fake={...(uploaded[0] as object),id:unrecorded};
  writeFileSync(join(dir,'artifacts',String(id),unrecorded),'original');writeFileSync(join(dir,'artifacts',String(id),unrecorded+'.json'),JSON.stringify(fake));
  assert.equal((await send(id,[unrecorded])).status,400);
  const unauthorized=await fetch(base+`chats/${id}/messages`,{method:'POST',headers:{'content-type':'application/json','x-bob-backend':state.id},body:JSON.stringify({requestId:randomUUID(),text:'forged',mode:'followUp',attachmentIds:uploadIds})});assert.equal(unauthorized.status,401);
  const chat=(await runtime.harness.conversation(id,ctx))!;
  assert.equal((await chat.entries({},100,undefined,ctx)).items.filter(e=>e.kind==='bob.user').length,0);
  assert.deepEqual((await runtime.harness.snapshot(MessageAttachmentOwners,chat.id,ctx))?.owners??{},{});
  const beforeConfig=readDelegationConfig(state),beforeBehavior=readDelegationBehavior(state);
  for(const text of ['/delegation','/delegation auto on','/delegation auto revoke','/delegation default --now',' /DeLeGaTiOn auto status']){
   const response=await post(`chats/${id}/messages`,{requestId:randomUUID(),text,mode:'followUp',attachmentIds:[uploadIds[0]]});
   assert.equal(response.status,400,text);assert.match((await response.json() as any).error,/text-only/);
  }
  assert.deepEqual(readDelegationConfig(state),beforeConfig);assert.deepEqual(readDelegationBehavior(state),beforeBehavior);
  assert.equal((await chat.entries({},100,undefined,ctx)).items.filter(entry=>entry.kind==='bob.user').length,0,'attachment commands create no command receipt');
  assert.equal((await runtime.harness.snapshot(DelegationCommands,chat.id,ctx))?.picker,undefined,'attachment command opens no picker');
  assert.deepEqual((await runtime.harness.snapshot(MessageAttachmentOwners,chat.id,ctx))?.owners??{},{});
  const first=await send(id,uploadIds,requestId);assert.equal(first.status,202,await first.clone().text());const receipt=await first.json() as any;
  const replay=await send(id,[missing],requestId);assert.equal(replay.status,200);assert.equal((await replay.json() as any).id,receipt.id,'idempotent replay never changes original attachments');
  await chat.waitForIdle(ctx);
  const user=(await chat.entries({},100,undefined,ctx)).items.find(e=>e.kind==='bob.user')!;
  assert.deepEqual(user.data?.attachments,uploaded,'confirmed entry carries validated metadata even without upload history loaded');
  const history=await fetch(base+`chats/${id}/history`,{headers});assert.equal(history.status,200);assert.deepEqual((await history.json() as any).items.find((entry:any)=>entry.id===user.id).data.attachments,uploaded);
  assert.equal((await send(id,[uploadIds[0]])).status,409,'one upload cannot be claimed by another message');
  const owners=await runtime.harness.snapshot(MessageAttachmentOwners,chat.id,ctx);assert.deepEqual(Object.keys(owners!.owners).sort(),uploadIds.sort());
  const old=await post(`chats/${id}/messages`,{requestId:randomUUID(),text:'legacy text',mode:'followUp'});assert.equal(old.status,202);await chat.waitForIdle(ctx);
  const entries=(await chat.entries({},100,undefined,ctx)).items;assert.equal(entries.filter(e=>e.kind==='bob.artifact').length,2,'association does not rewrite historical upload receipts');
  assert.equal(entries.filter(e=>e.kind==='bob.user').length,2);assert.equal(entries.find(e=>e.kind==='bob.user'&&e.data?.text==='legacy text')!.data?.attachments,undefined);
  const pickerResponse=await post(`chats/${id}/messages`,{requestId:randomUUID(),text:'/delegation',mode:'followUp'});assert.equal(pickerResponse.status,200);
  const picker=(await runtime.harness.snapshot(DelegationCommands,chat.id,ctx))!.picker!;assert.ok(picker);
  const beforeAnswer=(await chat.entries({},100,undefined,ctx)).items.length;
  const answerResponse=await post(`chats/${id}/messages`,{requestId:randomUUID(),text:'Default',mode:'followUp',questionId:picker.id,attachmentIds:[randomUUID()]});assert.equal(answerResponse.status,400);
  assert.deepEqual((await runtime.harness.snapshot(DelegationCommands,chat.id,ctx))!.picker,picker,'invalid attachment answer cannot advance the picker');
  assert.equal((await runtime.harness.snapshot(Questions,chat.id,ctx))!.pending!.id,picker.id);assert.equal((await chat.entries({},100,undefined,ctx)).items.length,beforeAnswer);
  const raceIds=[randomUUID(),randomUUID()];
  for(const uploadId of raceIds){const response=await post(`chats/${id}/artifacts?uploadId=${uploadId}`,'race',{'content-type':'text/plain','x-file-name':'race.txt'});assert.ok(response.ok);}
  const raceRequest=randomUUID(),races=await Promise.all(raceIds.map(uploadId=>send(id,[uploadId],raceRequest)));
  assert.deepEqual(races.map(response=>response.status).sort(),[200,202]);
  const receipts=await Promise.all(races.map(response=>response.json() as Promise<any>));assert.equal(receipts[0].id,receipts[1].id);
  await chat.waitForIdle(ctx);
  const afterRace=(await chat.entries({},100,undefined,ctx)).items.find(entry=>entry.kind==='bob.user'&&entry.data?.requestId===raceRequest)!;
  const claimed=(afterRace.data!.attachments as any[])[0].id;
  const raceOwners=(await runtime.harness.snapshot(MessageAttachmentOwners,chat.id,ctx))!.owners;
  assert.equal(raceOwners[claimed],`device:${device.deviceId}:${raceRequest}`);assert.equal(raceOwners[raceIds.find(uploadId=>uploadId!==claimed)!],undefined,'concurrent dedup never claims the losing payload');
  await app.close();closed=true;
  const reopened=await openRuntime(state,models);
  try{
   const restored=(await reopened.harness.conversation(id,ctx))!;
   const persisted=(await restored.entries({},100,undefined,ctx)).items.find(entry=>entry.kind==='bob.user'&&entry.data?.requestId===requestId)!;
   assert.deepEqual(persisted.data?.attachments,uploaded,'association survives a real runtime reopen');
   assert.equal((await reopened.harness.snapshot(MessageAttachmentOwners,restored.id,ctx))!.owners[claimed],raceOwners[claimed],'ownership claims survive runtime reopen');
  }finally{await reopened.close();}


 }finally{if(!closed)await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

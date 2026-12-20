import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {LiveDoc,defineExtension,defineTask,type Conversation} from '@earendil-works/pi-durable';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {AgentProfiles,type AgentProfile} from '../src/agent-profiles.js';
import {AgentStartSnapshot} from '../src/agent-profile-start.js';
import {AgentRunLedger} from '../src/agent-run-ledger.js';
import {AgentRunAnchor} from '../src/agent-run-delivery.js';
import {DelegationChild} from '../src/delegation.js';
import {Subagents} from '../src/subagents.js';
import {SessionUI} from '../src/session-controls.js';
import {RetiredChat} from '../src/retired-chat-profile.js';
import {helperPortraits,uniqueRoleAvatar,uniqueRoleMascot,MAX_HELPER_PHOTO_CHARS} from '../src/helper-portraits.js';
import type {AgentMascot} from '../src/agent-mascot.js';
import {serve} from '../src/server.js';

// Generated test pixels only; no owner picture is read, logged or embedded.
function picture(pixel:number){
 function chunk(type:string,data:Buffer){const name=Buffer.from(type);let c=0xffffffff;for(const byte of Buffer.concat([name,data])){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}const n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([n,name,data,crc]);}
 const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
 return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,pixel,80,120,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
const photo=picture(30),otherPhoto=picture(90);
const mascotA:AgentMascot={body:'bot',eyes:'visor',hat:'antenna',palette:'cobalt'};
const mascotB:AgentMascot={body:'ghost',eyes:'sleepy',hat:'crown',palette:'plum'};
function profile(id:string,name:string,photo?:string,mascot?:AgentMascot):AgentProfile{return {id,name,...(photo?{photo}:{}),...(mascot?{mascot}:{}),purpose:'private purpose',instructions:'PRIVATE INSTRUCTIONS',route:{provider:'private',model:'private-model'},wisp:{variant:'classic',palette:'neutral'},revision:1,archived:false,updatedAt:1};}
const held=defineTask<null,{phase:'hold'},null>({name:'test.helper-portraits',version:1,initial:()=>({phase:'hold'}),phases:{hold:async()=>{throw Error('Projection must not schedule');}}});
async function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'bob-helper-portraits-')),state=new State(dir),runtime=await openRuntime(state,undefined,undefined,{resume:false}),h=runtime.harness;
 runtime.registry.install(defineExtension({name:'test.helper-portraits',tasks:[held]}));
 const root=await h.createConversation({ownership:{kind:'ownerless'}},ctx);
 async function child(name:string,role?:string,parent:Conversation=root){
  const task=await parent.commit(tx=>tx.createTask(held,null,{ownership:{kind:'conversation'},background:true}),ctx);
  const chat=await h.createConversation({ownership:{kind:'task',taskId:task}},ctx);
  await parent.commit(async tx=>{(await tx.doc(Subagents,parent.id)).agents[name]={conversationId:chat.id,reported:[]};},ctx);
  await chat.commit(async tx=>{if(role)(await tx.doc(DelegationChild,chat.id)).observation={label:'custom',profile:role,provider:'private',model:'private',reasoning_effort:'medium',service_tier:'normal'};const taskId=await tx.createTask(held,null,{ownership:{kind:'conversation'},background:true});(await tx.doc(LiveDoc,chat.id)).run={taskId,inputs:[],turns:0};},ctx);
  return chat;
 }
 const read=async()=>helperPortraits(h,root.id,runtime.library.id,await h.inspect(ctx));
 return {dir,state,runtime,h,root,child,read,async close(){await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});}};
}

test('canonical role matching is deliberately narrow and duplicates fail closed',()=>{
 const p=profile('a','Worker',photo);
 assert.equal(uniqueRoleAvatar('worker',[p]),photo);
 assert.equal(uniqueRoleAvatar('WORKER',[p]),photo);
 for(const role of ['custom','worker task','Worker ','review','nickname',undefined])assert.equal(uniqueRoleAvatar(role,[p]),undefined);
 for(const name of ['worker task','Worker ','nickname'])assert.equal(uniqueRoleAvatar('worker',[{...p,name}]),undefined);
 assert.equal(uniqueRoleAvatar('worker',[p,{...p,id:'b',name:'WORKER',photo:undefined}]),undefined);
 assert.equal(uniqueRoleAvatar('worker',[p,{...p,id:'b',archived:true}]),photo);
 assert.equal(uniqueRoleAvatar('worker',[{...p,archived:true}]),undefined);
 const pm=profile('m','Worker',undefined,mascotA);
 assert.deepEqual(uniqueRoleMascot('worker',[pm]),mascotA);
 assert.deepEqual(uniqueRoleMascot('WORKER',[pm]),mascotA);
 assert.equal(uniqueRoleMascot('worker',[pm,{...pm,id:'b',name:'WORKER',mascot:undefined}]),undefined);
 assert.deepEqual(uniqueRoleMascot('worker',[pm,{...pm,id:'b',archived:true}]),mascotA);
 assert.equal(MAX_HELPER_PHOTO_CHARS,853432);
});

test('bounded native parent projection uses actual roles (including custom base), never run names, and clears on idle',{timeout:30000},async()=>{
 const f=await fixture();try{
  await f.h.commit(async tx=>{const book=await tx.doc(AgentProfiles,f.runtime.library.id);book.profiles.a=profile('a','Worker',photo);book.profiles.b=profile('b','Reviewer',otherPhoto);book.profiles.c=profile('c','Researcher',photo);},ctx);
  const first=await f.child('arbitrary task name','worker');
  assert.deepEqual(await f.read(),[{name:'arbitrary task name',conversationId:first.id,status:'working',photo}]);
  const second=await f.child('worker','reviewer');assert.equal((await f.read()).length,2);assert.equal((await f.read())[1].photo,otherPhoto);
  await f.child('researcher','researcher');assert.equal((await f.read()).length,3);
  await f.child('Worker');assert.equal((await f.read()).length,4);assert.equal((await f.read())[3].photo,undefined,'run name alone is not role evidence');
  await f.child('overflow','worker');assert.equal((await f.read()).length,4);
  await first.commit(async tx=>{(await tx.doc(DelegationChild,first.id)).profile={name:'worker',route:{provider:'private',model:'private'},instructions:'PRIVATE',skills:[],cwd:'/',modules:[]};(await tx.doc(DelegationChild,first.id)).observation!.profile='reviewer';},ctx);
  assert.equal((await f.read())[0].photo,photo,'canonical profile beats conflicting observation; custom uses base profile');
  await f.h.commit(async tx=>{(await tx.doc(AgentProfiles,f.runtime.library.id)).profiles.duplicate=profile('duplicate','WORKER');},ctx);
  assert.equal((await f.read())[0].photo,undefined,'duplicate names fail closed');
  await first.commit(async tx=>{delete (await tx.doc(LiveDoc,first.id)).run;},ctx);
  assert.ok(!(await f.read()).some(agent=>agent.conversationId===first.id),'working to idle removes helper');
  assert.doesNotMatch(JSON.stringify(await f.read()),/PRIVATE|instructions|route|private-model|purpose|wisp|profileId/);
 }finally{await f.close();}
});

test('wrong-parent, trashed and retired helpers never disclose portraits; parent restrictions clear projection',{timeout:30000},async()=>{
 const f=await fixture();try{
  const foreign=await f.h.createConversation({ownership:{kind:'ownerless'}},ctx),wrong=await f.child('foreign','worker',foreign),trashed=await f.child('trash','worker'),retired=await f.child('retired','worker');
  await f.root.commit(async tx=>{(await tx.doc(Subagents,f.root.id)).agents.foreign={conversationId:wrong.id,reported:[]};(await tx.doc(Subagents,f.root.id)).agents.ownerless={conversationId:foreign.id,reported:[]};},ctx);
  await trashed.commit(async tx=>{(await tx.doc(SessionUI,trashed.id)).trashed=true;},ctx);
  await retired.commit(async tx=>{(await tx.doc(RetiredChat,retired.id)).profile='restricted-local';},ctx);
  assert.deepEqual(await f.read(),[]);
  await f.child('valid','worker');assert.equal((await f.read()).length,1);
  await f.root.commit(async tx=>{(await tx.doc(SessionUI,f.root.id)).trashed=true;},ctx);assert.deepEqual(await f.read(),[]);
  await f.root.commit(async tx=>{(await tx.doc(SessionUI,f.root.id)).trashed=false;(await tx.doc(RetiredChat,f.root.id)).profile='restricted-local';},ctx);assert.deepEqual(await f.read(),[]);
 }finally{await f.close();}
});

test('verified saved dispatch uses immutable start photo and never borrows a role photo; HTTP contract stays additive',{timeout:30000},async()=>{
 const f=await fixture();let app:Awaited<ReturnType<typeof serve>>|undefined;try{
  const anchor=await f.root.commit(tx=>tx.createTask(AgentRunAnchor,null,{ownership:{kind:'conversation'},background:true}),ctx);
  const child=await f.h.createConversation({ownership:{kind:'task',taskId:anchor}},ctx);
  await child.commit(async tx=>{(await tx.doc(AgentStartSnapshot,child.id)).profile=profile('snapshot','Worker',otherPhoto);const taskId=await tx.createTask(held,null,{ownership:{kind:'conversation'},background:true});(await tx.doc(LiveDoc,child.id)).run={taskId,inputs:[],turns:0};},ctx);
  await f.h.commit(async tx=>{
   (await tx.doc(AgentProfiles,f.runtime.library.id)).profiles.snapshot=profile('snapshot','Worker',photo);
   (await tx.doc(AgentRunLedger,f.root.id)).root={conversation:f.root.id,task:anchor,epoch:1,request:'fixture',expires:Date.now()+10000,maxActive:4,maxDispatches:4,revoked:false,edges:{one:{parent:f.root.id,parentTask:anchor,profile:'snapshot',depth:1,ancestry:[],status:'attached',child:child.id,anchor}}};
  },ctx);
  assert.equal((await f.read())[0].photo,otherPhoto,'launch snapshot, not current catalogue');
  await child.commit(async tx=>{(await tx.doc(AgentStartSnapshot,child.id)).profile!.photo=null;},ctx);assert.equal((await f.read())[0].photo,undefined,'no borrowed/simulated photo');
  await child.commit(async tx=>{const p=(await tx.doc(AgentStartSnapshot,child.id)).profile!;p.photo=otherPhoto;p.id='wrong';},ctx);assert.equal((await f.read())[0].photo,undefined,'snapshot ID must match dispatched edge');
  await child.commit(async tx=>{const p=(await tx.doc(AgentStartSnapshot,child.id)).profile!;p.id='snapshot';p.photo='https://invalid.example/photo';},ctx);assert.equal((await f.read())[0].photo,undefined,'reuse safe PNG contract');
  await child.commit(async tx=>{(await tx.doc(AgentStartSnapshot,child.id)).profile!.photo=otherPhoto;},ctx);
  app=await serve(f.state,{port:0,runtime:f.runtime});const pair=f.state.pair(f.state.invite().token,'portrait test'),url=`http://127.0.0.1:${(app.server.address() as any).port}/v1/chats/${f.root.id}`,headers={authorization:`Bearer ${pair.credential}`,'x-bob-backend':f.state.id};
  assert.equal((await fetch(url)).status,401);
  const response=await fetch(url,{headers});assert.equal(response.status,200);const body=await response.json();
  assert.deepEqual(body.view.docs['bob.helper-portraits'],await f.read());
  assert.equal(body.view.docs['bob.saved-agents'][0].photo,undefined,'no photos in legacy registry');
  assert.doesNotMatch(JSON.stringify(body.view.docs['bob.helper-portraits']),/PRIVATE|instructions|route|purpose/);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
   const stream=await fetch(url+'/events?heartbeats=1',{headers,signal:controller.signal});assert.equal(stream.status,200);
   const reader=stream.body!.getReader(),decoder=new TextDecoder();let pending='';
   async function nextSnapshot(){
    for(;;){
     const boundary=pending.indexOf('\n\n');
     if(boundary>=0){const frame=pending.slice(0,boundary);pending=pending.slice(boundary+2);if(frame.startsWith('event: snapshot\n'))return JSON.parse(frame.split('\n').find(line=>line.startsWith('data: '))!.slice(6));continue;}
     const chunk=await reader.read();assert.equal(chunk.done,false,'SSE remains connected');pending+=decoder.decode(chunk.value,{stream:true});
    }
   }
   assert.equal((await nextSnapshot()).view.docs['bob.helper-portraits'][0].photo,otherPhoto);
   // Only the child document changes: the parent native watch need not wake.
   // Existing periodic Bob-doc projection must still clear a completed helper.
   await child.commit(async tx=>{delete (await tx.doc(LiveDoc,child.id)).run;},ctx);
   let final=await nextSnapshot();
   while(final.view.docs['bob.helper-portraits'].length)final=await nextSnapshot();
   assert.deepEqual(final.view.docs['bob.helper-portraits'],[]);
  }finally{clearTimeout(timeout);controller.abort();}
 }finally{if(app)await app.close();else await f.runtime.close();f.state.close();rmSync(f.dir,{recursive:true,force:true});}
});

test('helperPortraits propagates mascot from AgentStartSnapshot and uniqueRoleMascot fallback',{timeout:30000},async()=>{
 const f=await fixture();try{
  await f.h.commit(async tx=>{
   const book=await tx.doc(AgentProfiles,f.runtime.library.id);
   book.profiles.worker=profile('worker','Worker',undefined,mascotA);
  },ctx);
  // Role-based helper picks up mascot via uniqueRoleMascot fallback.
  const roleChild=await f.child('delegate-1','worker');
  assert.deepEqual(await f.read(),[{name:'delegate-1',conversationId:roleChild.id,status:'working',mascot:mascotA}]);
  // Saved dispatch uses immutable AgentStartSnapshot mascot (not live catalogue).
  const anchor=await f.root.commit(tx=>tx.createTask(AgentRunAnchor,null,{ownership:{kind:'conversation'},background:true}),ctx);
  const savedChild=await f.h.createConversation({ownership:{kind:'task',taskId:anchor}},ctx);
  await savedChild.commit(async tx=>{
   (await tx.doc(AgentStartSnapshot,savedChild.id)).profile=profile('saved-1','Worker',undefined,mascotB);
   const taskId=await tx.createTask(held,null,{ownership:{kind:'conversation'},background:true});
   (await tx.doc(LiveDoc,savedChild.id)).run={taskId,inputs:[],turns:0};
  },ctx);
  await f.h.commit(async tx=>{
   (await tx.doc(AgentRunLedger,f.root.id)).root={conversation:f.root.id,task:anchor,epoch:1,request:'fixture',expires:Date.now()+10000,maxActive:4,maxDispatches:4,revoked:false,edges:{one:{parent:f.root.id,parentTask:anchor,profile:'saved-1',depth:1,ancestry:[],status:'attached',child:savedChild.id,anchor}}};
  },ctx);
  const portraits=await f.read();
  assert.deepEqual(portraits.find(p=>p.conversationId===savedChild.id)?.mascot,mascotB);
  assert.deepEqual(portraits.find(p=>p.conversationId===roleChild.id)?.mascot,mascotA);
 }finally{await f.close();}
});

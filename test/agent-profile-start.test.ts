import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {AgentStartSnapshot,pruneUnusedAgentPhotos} from '../src/agent-profile-start.js';
import {sessionPresentation} from '../src/agent-overview.js';

test('profile HTTP management and atomic device-scoped starts survive restart',{timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-http-')),state=new State(dir);
 let runtime=await openRuntime(state),app=await serve(state,{port:0,runtime});
 const device=state.pair(state.invite().token,'owner'),other=state.pair(state.invite().token,'other');
 const call=async(path:string,method='GET',body?:unknown,credential=device.credential,backend=state.id)=>{
  const response=await fetch(`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/${path}`,{method,headers:{authorization:`Bearer ${credential}`,'x-bob-backend':backend,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,body:await response.json() as any};
 };
 const value={name:'Researcher',purpose:'Find facts',instructions:'Original private instructions',wisp:{variant:'classic',palette:'sage'}};
 try{
  assert.equal((await call('agent-profiles','GET',undefined,'invalid')).status,401);
  assert.equal((await call('agent-profiles','GET',undefined,device.credential,'wrong')).status,409);
  assert.deepEqual((await call('agent-profiles')).body,{profiles:[]});
  assert.equal((await call('agent-profiles','POST',{...value,route:{provider:'unknown',model:'unknown'}})).status,400);
  const created=await call('agent-profiles','POST',value);assert.equal(created.status,201);const id=created.body.profile.id;
  const op=randomUUID();const starts=await Promise.all(Array.from({length:8},()=>call(`agent-profiles/${id}/start`,'POST',{requestId:op})));
  assert.ok(starts.every(x=>x.status===200));const chatId=starts[0].body.conversationId;assert.ok(starts.every(x=>x.body.conversationId===chatId));
  const chat=(await runtime.harness.conversation(chatId,ctx))!,agent=await chat.agent(ctx);
  assert.equal(agent.instructions,value.instructions);
  const normal=await call('chats','POST',{title:'Normal'}),normalAgent=await (await runtime.harness.conversation(normal.body.id,ctx))!.agent(ctx);
  assert.deepEqual(agent.tools.map(t=>t.name),normalAgent.tools.map(t=>t.name));
  assert.deepEqual(agent.callable.map(t=>t.name),normalAgent.callable.map(t=>t.name));
  assert.deepEqual(agent.deferred.map(t=>t.name),normalAgent.deferred.map(t=>t.name));
  assert.deepEqual(agent.extensions.map(e=>e.name),normalAgent.extensions.map(e=>e.name));
  assert.equal((await runtime.harness.snapshot(AgentStartSnapshot,chat.id,ctx))?.profile?.instructions,value.instructions);
  const edit=await call(`agent-profiles/${id}`,'PATCH',{expectedRevision:1,value:{...value,instructions:'Changed'}});assert.equal(edit.status,200);
  const otherStart=await call(`agent-profiles/${id}/start`,'POST',{requestId:op},other.credential);assert.equal(otherStart.status,200);assert.notEqual(otherStart.body.conversationId,chatId);
  assert.equal((await runtime.harness.snapshot(AgentStartSnapshot,otherStart.body.conversationId,ctx))?.profile?.instructions,'Changed');
  assert.equal((await call(`agent-profiles/${id}`,'PATCH',{expectedRevision:1,value})).status,409);
  assert.equal((await call(`agent-profiles/${id}/archive`,'POST',{expectedRevision:2,archived:true})).status,200);
  assert.equal((await call(`agent-profiles/${id}/start`,'POST',{requestId:randomUUID()})).status,404);
  assert.equal((await call(`agent-profiles/${id}/start`,'POST',{requestId:op})).body.conversationId,chatId);
  assert.equal((await runtime.harness.snapshot(AgentStartSnapshot,chat.id,ctx))?.profile?.instructions,value.instructions);
  assert.equal((await call(`agent-profiles/${id}/start`,'POST',{requestId:op},other.credential)).body.conversationId,otherStart.body.conversationId);
  const second=(await call('agent-profiles','POST',value)).body.profile;
  assert.equal((await call(`agent-profiles/${second.id}/start`,'POST',{requestId:op})).status,409);
  const {deleteAgentProfile}=await import('../src/agent-profiles.js');await deleteAgentProfile(runtime.library,id,3);
  assert.equal((await call(`agent-profiles/${id}/start`,'POST',{requestId:op})).body.conversationId,chatId);
  await app.close();runtime=await openRuntime(state);app=await serve(state,{port:0,runtime});
  assert.equal((await call(`agent-profiles/${id}/start`,'POST',{requestId:op})).body.conversationId,chatId);
  assert.equal((await runtime.harness.snapshot(AgentStartSnapshot,chat.id,ctx))?.profile?.instructions,value.instructions);
 }finally{await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

test('stalled availability is outside mutation line; edits, archives and revocation fence pending launches',{timeout:20000},async()=>{
 const {createModels}=await import('@earendil-works/pi-ai/models');
 const {fauxProvider}=await import('@earendil-works/pi-ai/providers/faux');
 const {createAgentProfile,updateAgentProfile,archiveAgentProfile,listAgentProfiles}=await import('../src/agent-profiles.js');
 const {startAgentProfile}=await import('../src/agent-profile-start.js');
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-races-')),state=new State(dir),models=createModels();models.setProvider(fauxProvider().provider);
 const runtime=await openRuntime(state,models),device=state.pair(state.invite().token,'race');
 const fence=()=>{if(!state.authenticate(device.credential))throw new Error('revoked');};
 const value={name:'Test',purpose:'Test',instructions:'Original',wisp:{variant:'classic',palette:'sage'}};
 let entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),signal:AbortSignal|undefined;
 const model=models.getModel('faux','faux-1')!;assert.ok(model);
 const blocked=new Proxy(runtime.models,{get(target,key,receiver){if(key==='getAvailable')return async (_provider:string,options:{signal:AbortSignal})=>{signal=options.signal;entered.resolve();await release.promise;return [model];};return Reflect.get(target,key,receiver);}});
 const testRuntime={...runtime,models:blocked};
 try{
  const p=await createAgentProfile(runtime.library,value);
  // Install a valid route without a network wait using the real model registry.
  const immediate=new Proxy(runtime.models,{get(target,key,receiver){if(key==='getAvailable')return async()=>[model];return Reflect.get(target,key,receiver);}});
  await updateAgentProfile(runtime.library,p.id,1,{...value,route:{provider:'faux',model:'faux-1'}},immediate);
  const replayId=randomUUID(),started=await startAgentProfile({...runtime,models:immediate},state,device.deviceId,p.id,replayId,fence);
  const configured=await (await runtime.harness.conversation(started.conversationId as any,ctx))!.agent(ctx);
  assert.deepEqual(configured.model,{provider:'faux',modelId:'faux-1'});
  assert.deepEqual(await startAgentProfile(testRuntime,state,device.deviceId,p.id,replayId,fence),started);
  const pending=startAgentProfile(testRuntime,state,device.deviceId,p.id,randomUUID(),fence);await entered.promise;
  const edited=await updateAgentProfile(runtime.library,p.id,2,{...value,instructions:'edited'});
  assert.equal(edited.revision,3);release.resolve();await assert.rejects(pending,/changed/);
  await updateAgentProfile(runtime.library,p.id,3,{...value,route:{provider:'faux',model:'faux-1'}},immediate);
  entered=Promise.withResolvers<void>();release=Promise.withResolvers<void>();
  const archived=startAgentProfile(testRuntime,state,device.deviceId,p.id,randomUUID(),fence);await entered.promise;
  await archiveAgentProfile(runtime.library,p.id,4,true);release.resolve();await assert.rejects(archived,/not found/);
  await archiveAgentProfile(runtime.library,p.id,5,false);
  entered=Promise.withResolvers<void>();release=Promise.withResolvers<void>();
  const revoked=startAgentProfile(testRuntime,state,device.deviceId,p.id,randomUUID(),fence);await entered.promise;
  state.revoke(device.deviceId);release.resolve();await assert.rejects(revoked,/revoked/);
  assert.equal((await listAgentProfiles(runtime.library))[0].revision,6);
  const delayedDevice=state.pair(state.invite().token,'delayed create'),delayedFence=()=>{if(!state.authenticate(delayedDevice.credential))throw new Error('revoked');};
  entered=Promise.withResolvers<void>();release=Promise.withResolvers<void>();
  const creating=createAgentProfile(runtime.library,{...value,route:{provider:'faux',model:'faux-1'}},blocked,delayedFence);await entered.promise;
  state.revoke(delayedDevice.deviceId);release.resolve();await assert.rejects(creating,/revoked/);
  const updateDevice=state.pair(state.invite().token,'delayed update'),updateFence=()=>{if(!state.authenticate(updateDevice.credential))throw new Error('revoked');};
  entered=Promise.withResolvers<void>();release=Promise.withResolvers<void>();
  const updating=updateAgentProfile(runtime.library,p.id,6,{...value,route:{provider:'faux',model:'faux-1'}},blocked,updateFence);await entered.promise;
  state.revoke(updateDevice.deviceId);release.resolve();await assert.rejects(updating,/revoked/);
  assert.equal((await listAgentProfiles(runtime.library)).length,1);
  const inspection=await runtime.harness.commit(tx=>tx.scanConversations({order:'descending'},100),ctx);
  assert.equal(inspection.items.filter(c=>c.owner===undefined&&c.id!==runtime.library.id).length,1);
  entered=Promise.withResolvers<void>();release=Promise.withResolvers<void>();
  const timeout=createAgentProfile(runtime.library,{...value,route:{provider:'faux',model:'faux-1'}},blocked);await entered.promise;
  await assert.rejects(timeout,/availability cannot be checked/);assert.equal(signal?.aborted,true);release.resolve();
 }finally{release.resolve();await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

test('receipt capacity rejects new IDs without evicting replayable receipts',{timeout:30000},async()=>{
 const {createAgentProfile}=await import('../src/agent-profiles.js');
 const {startAgentProfile,AgentStartReceipts,MAX_AGENT_START_RECEIPTS}=await import('../src/agent-profile-start.js');
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-cap-')),state=new State(dir),runtime=await openRuntime(state);
 try{
  const value={name:'Test',purpose:'Test',instructions:'',wisp:{variant:'classic',palette:'sage'}},p=await createAgentProfile(runtime.library,value);
  const op=randomUUID(),first=await startAgentProfile(runtime,state,'device',p.id,op);
  await runtime.library.commit(async tx=>{const doc=await tx.doc(AgentStartReceipts,runtime.library.id);for(let i=1;i<MAX_AGENT_START_RECEIPTS-1;i++)doc.requests[`seed:${i}`]={profileId:p.id,conversationId:first.conversationId};},ctx);
  const lastOp=randomUUID(),last=await startAgentProfile(runtime,state,'device',p.id,lastOp);assert.notEqual(last.conversationId,first.conversationId);
  assert.deepEqual(await startAgentProfile(runtime,state,'device',p.id,op),first);
  assert.deepEqual(await startAgentProfile(runtime,state,'device',p.id,lastOp),last);
  await assert.rejects(startAgentProfile(runtime,state,'device',p.id,randomUUID()),/receipt limit/);
  assert.deepEqual(await startAgentProfile(runtime,state,'device',p.id,op),first);
 }finally{await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

test('revocation during HTTP body receipt and final mutation fence cannot write',{timeout:20000},async()=>{
 const {request}=await import('node:http');
 const {createAgentProfile,updateAgentProfile,archiveAgentProfile,listAgentProfiles}=await import('../src/agent-profiles.js');
 const {startAgentProfile}=await import('../src/agent-profile-start.js');
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-revoke-')),state=new State(dir),runtime=await openRuntime(state),app=await serve(state,{port:0,runtime});
 const value={name:'Test',purpose:'Test',instructions:'',wisp:{variant:'classic',palette:'sage'}};
 try{
  const profile=await createAgentProfile(runtime.library,value),denied=()=>{throw new Error('revoked');};
  await assert.rejects(createAgentProfile(runtime.library,value,undefined,denied),/revoked/);
  await assert.rejects(updateAgentProfile(runtime.library,profile.id,1,{...value,name:'changed'},undefined,denied),/revoked/);
  await assert.rejects(archiveAgentProfile(runtime.library,profile.id,1,true,denied),/revoked/);
  // The fourth fence runs after all native conversation/document writes, exercising rollback.
  let checks=0;await assert.rejects(startAgentProfile(runtime,state,'device',profile.id,randomUUID(),()=>{if(++checks===4)denied();}),/revoked/);
  assert.equal(checks,4);
  const before=await listAgentProfiles(runtime.library);assert.deepEqual(before,[profile]);
  const cases=[['POST','agent-profiles',value],['PATCH',`agent-profiles/${profile.id}`,{expectedRevision:1,value:{...value,name:'changed'}}],['POST',`agent-profiles/${profile.id}/archive`,{expectedRevision:1,archived:true}],['POST',`agent-profiles/${profile.id}/start`,{requestId:randomUUID()}]] as const;
  for(const [method,path,body] of cases){
   const device=state.pair(state.invite().token,'body race');
   const result=Promise.withResolvers<number>();
   const req=request({host:'127.0.0.1',port:(app.server.address() as {port:number}).port,path:'/v1/'+path,method,headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json','transfer-encoding':'chunked'}},res=>{res.resume();res.on('end',()=>result.resolve(res.statusCode!));});
   req.on('error',result.reject);req.flushHeaders();
   await new Promise(resolve=>setTimeout(resolve,30));state.revoke(device.deviceId);req.end(JSON.stringify(body));
   assert.equal(await result.promise,401);
  }
  assert.deepEqual(await listAgentProfiles(runtime.library),before);
  const inspection=await runtime.harness.commit(tx=>tx.scanConversations({order:'descending'},100),ctx);
  assert.equal(inspection.items.filter(c=>c.owner===undefined&&c.id!==runtime.library.id).length,0);
 }finally{await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

test('agent-profiles conditional ifNoneMatch avoids resending unchanged photos and refreshes on edit',{timeout:20000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-etag-')),state=new State(dir),runtime=await openRuntime(state),app=await serve(state,{port:0,runtime});
 try{
  const device=state.pair(state.invite().token,'etag-phone');
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`;
  const call=async(path:string,method='GET',body?:unknown)=>{const r=await fetch(base+path,{method,headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const first=await call('agent-profiles?photos=1');
  assert.equal(first.status,200);
  assert.match(first.body.etag,/^[a-f0-9]{32}$/);
  const same=await call(`agent-profiles?photos=1&ifNoneMatch=${encodeURIComponent(first.body.etag)}`);
  assert.equal(same.status,200);
  assert.deepEqual(same.body,{notModified:true,etag:first.body.etag});
  const created=await call('agent-profiles','POST',{name:'Reviewer',purpose:'Review',instructions:'',wisp:{variant:'orbit',palette:'rose'}});
  assert.equal(created.status,201);
  const changed=await call(`agent-profiles?photos=1&ifNoneMatch=${encodeURIComponent(first.body.etag)}`);
  assert.equal(changed.status,200);
  assert.equal(changed.body.notModified,undefined);
  assert.notEqual(changed.body.etag,first.body.etag);
  assert.equal(changed.body.profiles.length,1);
  assert.equal(changed.body.profiles[0].name,'Reviewer');
 }finally{await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

test('mascot snapshots into AgentStartSnapshot, projects in sessionPresentation and patches via bob-photo HTTP',{timeout:20000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-mascot-http-')),state=new State(dir),runtime=await openRuntime(state),app=await serve(state,{port:0,runtime});
 try{
  const device=state.pair(state.invite().token,'mascot-phone');
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`;
  const call=async(path:string,method='GET',body?:unknown)=>{const r=await fetch(base+path,{method,headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json() as any};};
  const agentMascot={body:'cat',eyes:'happy',hat:'beanie',palette:'terracotta'} as const;
  const bobMascot={body:'sprout',eyes:'dots',hat:'leaf',palette:'sage'} as const;
  const created=await call('agent-profiles','POST',{name:'Scout',purpose:'Explore',instructions:'Be curious',wisp:{variant:'classic',palette:'sage'},mascot:agentMascot});
  assert.equal(created.status,201);
  assert.deepEqual(created.body.profile.mascot,agentMascot);
  const started=await call(`agent-profiles/${created.body.profile.id}/start`,'POST',{requestId:randomUUID()});
  assert.equal(started.status,200);
  const agentChatId=started.body.conversationId;
  assert.deepEqual((await runtime.harness.snapshot(AgentStartSnapshot,agentChatId,ctx))?.profile?.mascot,agentMascot);
  const agentPres=await sessionPresentation(runtime.harness,agentChatId,true,runtime.library.id);
  assert.deepEqual(agentPres.mascot,agentMascot);
  // Patch Bob's mascot without sending photo; reject empty patch.
  assert.equal((await call('agent-profiles/bob-photo','PATCH',{expectedRevision:0})).status,400);
  const patched=await call('agent-profiles/bob-photo','PATCH',{expectedRevision:0,mascot:bobMascot});
  assert.equal(patched.status,200);
  assert.deepEqual(patched.body.bobPhoto,{revision:1,photo:null,mascot:bobMascot});
  // GET /v1/agent-profiles includes mascot on profiles and bobPhoto even without photos=1.
  const listed=await call('agent-profiles?photos=0');
  assert.equal(listed.status,200);
  assert.deepEqual(listed.body.profiles[0].mascot,agentMascot);
  assert.deepEqual(listed.body.bobPhoto,{revision:1,photo:null,mascot:bobMascot});
  // Built-in Bob chat projects Bob's mascot in sessionPresentation.
  const bobChat=await call('chats','POST',{title:'Hello Bob'});
  assert.equal(bobChat.status,201);
  const bobPres=await sessionPresentation(runtime.harness,bobChat.body.id,true,runtime.library.id);
  assert.deepEqual(bobPres.mascot,bobMascot);
  // Clear Bob's mascot via HTTP.
  const cleared=await call('agent-profiles/bob-photo','PATCH',{expectedRevision:1,mascot:null});
  assert.equal(cleared.status,200);
  assert.deepEqual(cleared.body.bobPhoto,{revision:2,photo:null});
  const bobPresAfter=await sessionPresentation(runtime.harness,bobChat.body.id,true,runtime.library.id);
  assert.equal(bobPresAfter.mascot,undefined);
 }finally{await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

test('switching a saved agent from uploaded photo to pixel mascot updates existing chats and deletes unused snapshot photos',{timeout:20000},async()=>{
 const {deflateSync}=await import('node:zlib');
 function tinyPng(){
  function chunk(type:string,data:Buffer){const name=Buffer.from(type);let c=0xffffffff;for(const byte of Buffer.concat([name,data])){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}const n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([n,name,data,crc]);}
  const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
  return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,30,80,120,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');
 }
 const dir=mkdtempSync(join(tmpdir(),'bob-profile-photo-prune-')),state=new State(dir),runtime=await openRuntime(state),app=await serve(state,{port:0,runtime});
 try{
  const device=state.pair(state.invite().token,'prune-phone');
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`;
  const call=async(path:string,method='GET',body?:unknown)=>{const r=await fetch(base+path,{method,headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json() as any};};
  const oldPhoto=tinyPng();
  const mascot={body:'bot',eyes:'visor',hat:'antenna',palette:'cobalt'} as const;
  const switching=await call('agent-profiles','POST',{name:'Coder',purpose:'Write code',instructions:'Keep instructions',wisp:{variant:'classic',palette:'sage'},photo:oldPhoto});
  const keeping=await call('agent-profiles','POST',{name:'Artist',purpose:'Keep photo',instructions:'Art',wisp:{variant:'orbit',palette:'rose'},photo:oldPhoto});
  assert.equal(switching.status,201);assert.equal(keeping.status,201);
  const oldChat=(await call(`agent-profiles/${switching.body.profile.id}/start`,'POST',{requestId:randomUUID()})).body.conversationId;
  const keepChat=(await call(`agent-profiles/${keeping.body.profile.id}/start`,'POST',{requestId:randomUUID()})).body.conversationId;
  assert.equal((await sessionPresentation(runtime.harness,oldChat,true,runtime.library.id)).photo,oldPhoto);
  // Switch Coder from uploaded photo to pixel mascot.
  const patched=await call(`agent-profiles/${switching.body.profile.id}`,'PATCH',{expectedRevision:1,value:{name:'Coder',purpose:'Write code',instructions:'New instructions',wisp:{variant:'classic',palette:'sage'},photo:null,mascot}});
  assert.equal(patched.status,200);
  // Existing chat immediately shows the new pixel mascot and drops the old photo.
  const pres=await sessionPresentation(runtime.harness,oldChat,true,runtime.library.id);
  assert.deepEqual(pres.mascot,mascot);
  assert.equal(pres.photo,undefined);
  // Unused photo is deleted from oldChat's start snapshot while launch instructions remain intact,
  // and Artist's still-in-use photo is preserved.
  await pruneUnusedAgentPhotos(runtime.harness,runtime.library.id);
  const oldSnap=(await runtime.harness.snapshot(AgentStartSnapshot,oldChat,ctx))?.profile;
  assert.equal(oldSnap?.photo,null);
  assert.equal(oldSnap?.instructions,'Keep instructions');
  const keepSnap=(await runtime.harness.snapshot(AgentStartSnapshot,keepChat,ctx))?.profile;
  assert.equal(keepSnap?.photo,oldPhoto);
 }finally{await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

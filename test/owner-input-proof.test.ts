import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import * as schema from '@earendil-works/pi-schema';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import {defineExtension,defineTool,configure,LiveDoc} from '@earendil-works/pi-durable';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {ownerRootCatalogueAuthority} from '../src/agent-catalogue-authority.js';
import {ownerInputProof,OwnerInputReceipts} from '../src/owner-input-proof.js';

test('authenticated atomic receipts work in native tools, steers and queued runs; revocation fails closed',{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-proof-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models),authority=ownerRootCatalogueAuthority(ownerInputProof(state));
 const entered=[Promise.withResolvers<void>(),Promise.withResolvers<void>()],release=[Promise.withResolvers<void>(),Promise.withResolvers<void>()];
 const observed:number[][]=[];let stale:any;
 const tool=defineTool({name:'agent_catalogue',description:'native proof fixture',parameters:schema.obj({stage:schema.num()}),replay:'safe',execute:async(args,api)=>{
  await runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx);
  observed.push((await runtime.harness.snapshot(LiveDoc,api.conversationId,ctx))!.run!.inputs.map(Number));
  stale={conversation:api.conversationId,task:api.taskId};
  entered[args.stage-1]!.resolve();await release[args.stage-1]!.promise;
  if(args.stage===2)await assert.rejects(runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx),/not proven/);
  return {output:[{type:'text' as const,text:'ok'}]};
 }});
 const ext=defineExtension({name:'fixture.owner-proof',tools:[tool]});runtime.registry.install(ext);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{stage:1})],{stopReason:'toolUse'}),fauxAssistantMessage([fauxToolCall('agent_catalogue',{stage:2})],{stopReason:'toolUse'}),fauxAssistantMessage('answer'),fauxAssistantMessage('queued answer')]);
 const app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner proof');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const call=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return {status:r.status,value:await r.json() as any};};
 try{
  const {value:{id}}=await call('chats',{title:'owner proof',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  await chat.commit(tx=>configure(tx,chat.id,{extensions:{add:[ext]}}),ctx);
  const send=(requestId:string,text:string,mode:string)=>call(`chats/${id}/messages`,{requestId,text,mode,allowSubagents:false});
  const request=randomUUID(),first=await send(request,'first','followUp');await entered[0]!.promise;
  const duplicate=await send(request,'different retry','followUp');assert.equal(duplicate.status,200);assert.equal(duplicate.value.id,first.value.id);
  const steer=await send(randomUUID(),'steer','steer'),followId=randomUUID();
  const [follow,followRetry]=await Promise.all([send(followId,'follow','followUp'),send(followId,'follow','followUp')]);
  assert.equal(follow.value.id,followRetry.value.id);assert.deepEqual([follow.status,followRetry.status].sort(),[200,202]);
  release[0]!.resolve();await entered[1]!.promise;
  assert.deepEqual(observed[0],[first.value.id]);assert.deepEqual(observed[1],[first.value.id,steer.value.id]);assert.ok(!observed[1].includes(follow.value.id));
  const receipts=await runtime.harness.snapshot(OwnerInputReceipts,chat.id,ctx);assert.equal(receipts!.items.length,3);
  const receipt=receipts!.items[0]!,p={conversationId:chat.id,submissionId:receipt.submissionId,requestId:receipt.requestId,clientRequestId:receipt.clientRequestId,deviceId:receipt.deviceId};
  assert.equal(await runtime.harness.commit(tx=>ownerInputProof(state)(tx,p),ctx),true);
  const original=state.db.prepare('SELECT hash FROM devices WHERE id=?').get(device.deviceId)!;
  state.db.prepare('UPDATE devices SET hash=? WHERE id=?').run('changed-pairing',device.deviceId);
  assert.equal(await runtime.harness.commit(tx=>ownerInputProof(state)(tx,p),ctx),false);
  state.db.prepare('UPDATE devices SET hash=? WHERE id=?').run(original.hash as string,device.deviceId);
  state.revoke(device.deviceId);release[1]!.resolve();await chat.waitForIdle(ctx);
  await assert.rejects(runtime.harness.commit(tx=>authority(tx,stale.conversation,stale.task),ctx),/not proven/);
 }finally{release.forEach(x=>x.resolve());await app.close();state.close();}
});

test('forged and pre-existing native submissions never acquire an HTTP receipt',{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-forgery-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models),device=state.pair(state.invite().token,'owner proof'),proof=ownerInputProof(state),app=await serve(state,{port:0,runtime});
 try{
  const chat=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx),clientRequestId=randomUUID(),requestId=`device:${device.deviceId}:${clientRequestId}`;
  const sub=await chat.submit({type:'input',content:'forged',requestId,entry:{kind:'bob.user',data:{requestId:clientRequestId}}},ctx);
  const s=await sub.status(ctx);
  const p={conversationId:chat.id,submissionId:s.id,requestId,clientRequestId,deviceId:device.deviceId};
  assert.equal(await runtime.harness.commit(tx=>proof(tx,p),ctx),false);
  const response=await fetch(`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/chats/${chat.id}/messages`,{method:'POST',headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'},body:JSON.stringify({requestId:clientRequestId,text:'retry',mode:'followUp',allowSubagents:false})});
  assert.equal(response.status,200);assert.equal((await response.json() as any).id,s.id);
  assert.equal(await runtime.harness.commit(tx=>proof(tx,p),ctx),false);
 }finally{await app.close();state.close();}
});

for(const kind of ['bob.user','bob.peer-reply','bob.schedule-input'])test(`${kind} without admission receipt cannot borrow an authenticated input`,{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-mixed-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models),authority=ownerRootCatalogueAuthority(ownerInputProof(state));
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),checked=Promise.withResolvers<void>();
 const ext=defineExtension({name:'fixture.owner-mixed',tools:[defineTool({name:'agent_catalogue',description:'proof fixture',parameters:schema.obj({stage:schema.num()}),replay:'safe',execute:async(args,api)=>{
  if(args.stage===1){await runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx);entered.resolve();await release.promise;}
  else{await assert.rejects(runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx),/not proven/);checked.resolve();}
  return {output:[{type:'text' as const,text:'ok'}]};
 }})]});runtime.registry.install(ext);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{stage:1})],{stopReason:'toolUse'}),fauxAssistantMessage([fauxToolCall('agent_catalogue',{stage:2})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
 const app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const call=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
 try{
  const {id}=await call('chats',{title:'mixed',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  await chat.commit(tx=>configure(tx,id,{extensions:{add:[ext]}}),ctx);
  await call(`chats/${id}/messages`,{requestId:randomUUID(),text:'real',mode:'followUp',allowSubagents:false});await entered.promise;
  await chat.submit({type:'input',content:'untrusted',whenBusy:'steer',requestId:kind==='bob.peer-reply'?'peer-reply:123':kind==='bob.schedule-input'?'schedule:123:1':`device:${device.deviceId}:forged`,entry:{kind,data:{requestId:'forged'}}},ctx);
  release.resolve();await checked.promise;await chat.waitForIdle(ctx);
 }finally{release.resolve();await app.close();state.close();}
});

test('queued authenticated input becomes an independently proven next run',{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-queued-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models),authority=ownerRootCatalogueAuthority(ownerInputProof(state));
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),verified=Promise.withResolvers<number[]>();
 const ext=defineExtension({name:'fixture.owner-queued',tools:[defineTool({name:'agent_catalogue',description:'proof fixture',parameters:schema.obj({stage:schema.num()}),replay:'safe',execute:async(args,api)=>{
  await runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx);
  if(args.stage===1){entered.resolve();await release.promise;}else verified.resolve((await runtime.harness.snapshot(LiveDoc,api.conversationId,ctx))!.run!.inputs.map(Number));
  return {output:[{type:'text' as const,text:'ok'}]};
 }})]});runtime.registry.install(ext);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{stage:1})],{stopReason:'toolUse'}),fauxAssistantMessage('first done'),fauxAssistantMessage([fauxToolCall('agent_catalogue',{stage:2})],{stopReason:'toolUse'}),fauxAssistantMessage('second done')]);
 const app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const call=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
 try{
  const {id}=await call('chats',{title:'queued',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  await chat.commit(tx=>configure(tx,id,{extensions:{add:[ext]}}),ctx);
  await call(`chats/${id}/messages`,{requestId:randomUUID(),text:'first',mode:'followUp',allowSubagents:false});await entered.promise;
  const queued=await call(`chats/${id}/messages`,{requestId:randomUUID(),text:'second',mode:'followUp',allowSubagents:false});
  release.resolve();assert.deepEqual(await verified.promise,[queued.id]);await chat.waitForIdle(ctx);
 }finally{release.resolve();await app.close();state.close();}
});

test('retirement after real admission fences catalogue reads in the same native tool',{timeout:30000},async()=>{
 const {RetiredChat,RETIRED_LOCAL_PROFILE}=await import('../src/retired-chat-profile.js');
 const {readAuthorizedCatalogue}=await import('../src/agent-catalogue.js');
 const {createAgentProfile}=await import('../src/agent-profiles.js');
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-retirement-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models),authority=ownerRootCatalogueAuthority(ownerInputProof(state));
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),checked=Promise.withResolvers<void>();
 const ext=defineExtension({name:'fixture.owner-retirement',tools:[defineTool({name:'agent_catalogue',description:'proof fixture',parameters:schema.obj({}),replay:'safe',execute:async(_args,api)=>{
  const read=()=>readAuthorizedCatalogue(runtime.harness,runtime.library.id,api.conversationId,api.taskId,authority,ctx);
  assert.equal((await read()).length,1);entered.resolve();await release.promise;
  await assert.rejects(read(),/not proven/);checked.resolve();return {output:[{type:'text' as const,text:'ok'}]};
 }})]});runtime.registry.install(ext);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
 const app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const call=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
 try{
  await createAgentProfile(runtime.library,{name:'Private agent',purpose:'Private purpose',instructions:'secret',wisp:{variant:'classic',palette:'sage'}});
  const {id}=await call('chats',{title:'retire',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  await chat.commit(tx=>configure(tx,id,{extensions:{add:[ext]}}),ctx);
  await call(`chats/${id}/messages`,{requestId:randomUUID(),text:'owner',mode:'followUp',allowSubagents:false});await entered.promise;
  await chat.commit(async tx=>{(await tx.doc(RetiredChat,id)).profile=RETIRED_LOCAL_PROFILE;},ctx);
  release.resolve();await checked.promise;await chat.waitForIdle(ctx);
 }finally{release.resolve();await app.close();state.close();}
});

test('provider fence redacts legacy raw catalogue output after revocation',{timeout:30000},async()=>{
 const {readAuthorizedCatalogue}=await import('../src/agent-catalogue.js');
 const {createAgentProfile}=await import('../src/agent-profiles.js');
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-revoke-race-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models),authority=ownerRootCatalogueAuthority(ownerInputProof(state));
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),providerSaw=Promise.withResolvers<boolean>();
 const ext=defineExtension({name:'fixture.owner-revoke-race',tools:[defineTool({name:'agent_catalogue',description:'proof fixture',parameters:schema.obj({}),replay:'safe',execute:async(_args,api)=>{
  const read=()=>readAuthorizedCatalogue(runtime.harness,runtime.library.id,api.conversationId,api.taskId,authority,ctx);
  const result=await read();entered.resolve();await release.promise;
  await assert.rejects(read(),/not proven/);
  // Models native tool scheduling after execute has already obtained a result.
  return {output:[{type:'text' as const,text:JSON.stringify(result)}]};
 }})]});runtime.registry.install(ext);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{})],{stopReason:'toolUse'}),(context:any)=>{providerSaw.resolve(JSON.stringify(context.messages).includes('RACE_MARKER_AGENT'));return fauxAssistantMessage('done');}]);
 const app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const call=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
 try{
  await createAgentProfile(runtime.library,{name:'RACE_MARKER_AGENT',purpose:'race proof',instructions:'secret',wisp:{variant:'classic',palette:'sage'}});
  const {id}=await call('chats',{title:'race',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  await chat.commit(tx=>configure(tx,id,{extensions:{add:[ext]}}),ctx);
  await call(`chats/${id}/messages`,{requestId:randomUUID(),text:'owner',mode:'followUp',allowSubagents:false});await entered.promise;
  state.revoke(device.deviceId);release.resolve();assert.equal(await providerSaw.promise,false);await chat.waitForIdle(ctx);
 }finally{release.resolve();await app.close();state.close();}
});

test('revocation while HTTP request body is streaming returns typed 401 without admitting input',{timeout:30000},async()=>{
 const {request}=await import('node:http');
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-owner-auth-race-'))),runtime=await openRuntime(state),app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 try{
  const chat=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx),payload=JSON.stringify({requestId:randomUUID(),text:'hello',mode:'followUp'});
  const result=Promise.withResolvers<{status:number;body:string}>(),authenticated=Promise.withResolvers<void>();
  const originalAuthenticate=state.authenticate.bind(state);
  state.authenticate=(token:string)=>{const value=originalAuthenticate(token);authenticated.resolve();return value;};
  const req=request({host:'127.0.0.1',port:(app.server.address() as {port:number}).port,path:`/v1/chats/${chat.id}/messages`,method:'POST',headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json','content-length':Buffer.byteLength(payload)}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>result.resolve({status:res.statusCode!,body}));});
  req.on('error',result.reject);req.flushHeaders();req.write(payload.slice(0,1));
  // The incomplete body keeps admission blocked after the actual auth check.
  await authenticated.promise;state.revoke(device.deviceId);req.end(payload.slice(1));
  const response=await result.promise;assert.equal(response.status,401);assert.match(response.body,/authorization/i);
  assert.equal((await runtime.harness.snapshot(OwnerInputReceipts,chat.id,ctx)),undefined);
 }finally{await app.close();state.close();}
});

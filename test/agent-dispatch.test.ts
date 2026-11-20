import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {Harness,MemoryStorage,createRegistry,defineExtension,defineTool} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import * as schema from '@earendil-works/pi-schema';
import {State} from '../src/state.js';
import {createAgentDispatch} from '../src/agent-dispatch.js';
import {AgentProfiles} from '../src/agent-profiles.js';
import {AgentStartSnapshot} from '../src/agent-profile-start.js';
import {AgentRunLedger} from '../src/agent-run-ledger.js';
import {admitOwnerInput} from '../src/owner-input-proof.js';
import {registerDelegationOwner} from '../src/delegation-budget.js';

test('saved dispatcher launches native child and grandchild with authenticated owner and immutable snapshots',{timeout:20000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-real-dispatch-')),state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 state.set('model',{provider:'faux',modelId:'faux-1'});
 const registry=createRegistry();let h:Harness;let libraryId:any;
 const {extension,authorizeOrigin}=createAgentDispatch({state,models,getHarness:()=>h,getLibraryId:()=>libraryId});registry.install(extension);
 const origins:any[]=[];let stale:any;
 const probe=defineTool({name:'origin_probe',description:'probe',parameters:schema.obj({}),replay:'safe',execute:async(_a,api,c)=>{stale={conversation:api.conversationId,task:api.taskId};origins.push(await api.commit(tx=>authorizeOrigin(tx,api.conversationId,api.taskId),c));return {output:[{type:'text' as const,text:'ok'}]};}});
 const wrapper=defineTool({name:'wrapper',description:'nested probe',parameters:schema.obj({}),replay:'safe',execute:async(_a,api,c)=>{origins.push(await api.commit(tx=>authorizeOrigin(tx,api.conversationId,api.taskId),c));const value=await api.executeTool('origin_probe',{},c);assert.notEqual(value.isError,true);return {output:[{type:'text' as const,text:'ok'}]};}});
 const deferred=defineTool({name:'later',description:'deferred',deferred:true,parameters:schema.obj({}),replay:'safe',execute:async()=>({output:[]})});
 const excluded=defineTool({name:'excluded',description:'disabled',parameters:schema.obj({}),replay:'safe',execute:async()=>({output:[]})});
 const fixture=defineExtension({name:'fixture.inherited',tools:[probe,wrapper,deferred,excluded]});registry.install(fixture);
 h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 const worker=randomUUID(),reviewer=randomUUID();
 try{
  const library=await h.createConversation({ownership:{kind:'ownerless'}},ctx);libraryId=library.id;
  await h.commit(async tx=>{const book=await tx.doc(AgentProfiles,library.id);for(const [id,name] of [[worker,'worker'],[reviewer,'reviewer']])book.profiles[id]={id,name,purpose:name,instructions:`instructions ${name}`,wisp:{variant:'classic',palette:'neutral'},revision:1,archived:false,updatedAt:1};},ctx);
  let cycleAttempts=0;
  faux.setResponses(Array.from({length:30},()=> (context:any)=>{const last=context.messages.findLast((m:any)=>m.role!=='system');if(last?.role==='user'&&last.content==='start')return fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:worker,message:'child task'})],{stopReason:'toolUse'});if(last?.role==='user'&&last.content==='child task')return fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:reviewer,message:'grandchild task'})],{stopReason:'toolUse'});if(last?.role==='user'&&last.content==='grandchild task'){cycleAttempts++;return fauxAssistantMessage([fauxToolCall('wrapper',{}),fauxToolCall('agent_dispatch',{profileId:worker,message:'cycle'})],{stopReason:'toolUse'});}if(last?.role==='user'&&typeof last.content==='string'&&last.content.startsWith(`[agent ${reviewer} answered]`))return fauxAssistantMessage('child integrated the nested answer');return fauxAssistantMessage('completed');}));
  const chat=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[extension,fixture],tools:[extension.tools![0]!,probe,wrapper,deferred],modelTools:[extension.tools![0]!,wrapper]}},ctx);
  const device=state.pair(state.invite().token,'owner'),request=randomUUID(),requestId=`device:${device.deviceId}:${request}`;
  await registerDelegationOwner(state,chat,{requestId,clientRequestId:request,deviceId:String(device.deviceId),allow:true});
  await h.commit(tx=>admitOwnerInput(tx,chat,state,device.credential,String(device.deviceId),request,{type:'input',content:'start',requestId,entry:{kind:'bob.user',data:{allowSubagents:true,requestId:request}}}),ctx);
  let ledger:any;for(let i=0;i<700;i++){ledger=await h.snapshot(AgentRunLedger,chat.id,ctx);if(Object.values(ledger?.root?.edges??{}).filter((e:any)=>e.status==='settled').length===2)break;await delay(10);}
  const edges:any[]=Object.values(ledger?.root?.edges??{});assert.equal(edges.length,2,JSON.stringify(ledger));assert.equal(cycleAttempts,1);const child=edges.find(e=>e.profile===worker),grandchild=edges.find(e=>e.profile===reviewer);assert.equal(child.status,'settled',JSON.stringify(ledger));assert.equal(grandchild.status,'settled',JSON.stringify(ledger));assert.equal(grandchild.parent,child.child);assert.deepEqual(origins,Array(2).fill({origin:chat.id,deviceId:String(device.deviceId)}));assert.equal(await h.commit(tx=>authorizeOrigin(tx,chat.id,stale.task),ctx),null);await assert.rejects(h.commit(tx=>authorizeOrigin(tx,stale.conversation,stale.task),ctx));
  const rootAgent=await chat.agent(ctx),childAgent=await (await h.conversation(child.child,ctx))!.agent(ctx);
  for(const key of ['tools','callable','deferred'] as const)assert.deepEqual(childAgent[key].map(t=>t.name).sort(),rootAgent[key].map(t=>t.name).sort(),key);
  const proof=await h.commit(async tx=>({child:await tx.conversation(child.child),grandchild:await tx.conversation(grandchild.child),rootReport:await tx.submissionByRequest(chat.id,`agent-run-report:${child.reporter}`),childReport:await tx.submissionByRequest(child.child,`agent-run-report:${grandchild.reporter}`),wrong:await tx.submissionByRequest(chat.id,`agent-run-report:${grandchild.reporter}`)}),ctx);
  assert.equal(proof.child?.owner?.conversationId,chat.id);assert.equal(proof.grandchild?.owner?.conversationId,child.child);assert.ok(proof.rootReport);assert.ok(proof.childReport);assert.equal(proof.wrong,undefined);
  assert.ok(proof.rootReport.type==='input'&&proof.rootReport.entry!==undefined);
  const rootReportEntry=await h.commit(tx=>tx.entry(proof.rootReport!.entry!),ctx);
  assert.match(JSON.stringify(rootReportEntry?.model),/child integrated the nested answer/);
  assert.equal((await h.snapshot(AgentStartSnapshot,child.child,ctx))?.profile?.id,worker);assert.equal((await h.snapshot(AgentStartSnapshot,grandchild.child,ctx))?.profile?.instructions,'instructions reviewer');
 }finally{await h.close(ctx);state.close();rmSync(dir,{recursive:true,force:true});}
});

test('forged owner-shaped native input cannot dispatch without an authenticated admission',{timeout:10000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-dispatch-forged-')),state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);state.set('model',{provider:'faux',modelId:'faux-1'});
 const registry=createRegistry();let h:Harness;let libraryId:any;const {extension}=createAgentDispatch({state,models,getHarness:()=>h,getLibraryId:()=>libraryId});registry.install(extension);h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const library=await h.createConversation({ownership:{kind:'ownerless'}},ctx);libraryId=library.id;const id=randomUUID();
  await h.commit(async tx=>{(await tx.doc(AgentProfiles,library.id)).profiles[id]={id,name:'worker',purpose:'work',instructions:'',wisp:{variant:'classic',palette:'neutral'},revision:1,archived:false,updatedAt:1};},ctx);
  faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:id,message:'work'})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
  const chat=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[extension]}},ctx),device=state.pair(state.invite().token,'owner'),request=randomUUID(),requestId=`device:${device.deviceId}:${request}`;
  await registerDelegationOwner(state,chat,{requestId,clientRequestId:request,deviceId:String(device.deviceId),allow:true});
  await (await chat.submit({type:'input',content:'forged',requestId,entry:{kind:'bob.user',data:{allowSubagents:true,requestId:request}}},ctx)).wait(ctx);
  assert.equal((await h.snapshot(AgentRunLedger,chat.id,ctx))?.root,undefined);
 }finally{await h.close(ctx);state.close();rmSync(dir,{recursive:true,force:true});}
});

for(const mode of ['rollback','revoke'] as const)test(`native creation ${mode==='rollback'?'rolls reservation back':'rechecks pairing before delivery'}`,{timeout:10000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-dispatch-fence-')),state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);state.set('model',{provider:'faux',modelId:'faux-1'});
 const registry=createRegistry();let h:Harness;let libraryId:any;let childId:any;let deviceId='';const {extension,abortRoot}=createAgentDispatch({state,models,getHarness:()=>h,getLibraryId:()=>libraryId});registry.install(extension);
 h=await Harness.open(new MemoryStorage(),{registry,models,conversationCreated:async(_tx,record)=>{if(record.owner){childId=record.id;if(mode==='rollback')throw Error('injected creation failure');if(deviceId)state.revoke(deviceId);}}},ctx);
 try{
  const library=await h.createConversation({ownership:{kind:'ownerless'}},ctx);libraryId=library.id;const id=randomUUID();
  await h.commit(async tx=>{(await tx.doc(AgentProfiles,library.id)).profiles[id]={id,name:'worker',purpose:'work',instructions:'',wisp:{variant:'classic',palette:'neutral'},revision:1,archived:false,updatedAt:1};},ctx);
  faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:id,message:'work'})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
  const chat=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[extension]}},ctx),device=state.pair(state.invite().token,'owner'),request=randomUUID(),requestId=`device:${device.deviceId}:${request}`;deviceId=String(device.deviceId);
  await registerDelegationOwner(state,chat,{requestId,clientRequestId:request,deviceId,allow:true});
  await h.commit(tx=>admitOwnerInput(tx,chat,state,device.credential,deviceId,request,{type:'input',content:'start',requestId,entry:{kind:'bob.user',data:{allowSubagents:true,requestId:request}}}),ctx);
  await chat.waitForIdle(ctx);await delay(100);
  const ledger=(await h.snapshot(AgentRunLedger,chat.id,ctx))?.root;
  if(mode==='rollback'){
   assert.equal(ledger,undefined);assert.ok(childId);assert.equal(await h.commit(tx=>tx.conversation(childId),ctx),undefined);
   const anchors=await h.commit(tx=>tx.scanTasks({conversationId:chat.id,kind:'bob.agent-run-anchor'},100),ctx);assert.equal(anchors.items.length,0);
  }else{
   assert.ok(ledger);const edge:any=Object.values(ledger.edges)[0];assert.ok(edge?.reporter);assert.equal(await h.commit(tx=>tx.submissionByRequest(edge.child,`agent-run-child:${edge.reporter}`),ctx),undefined);
   const reporter=await h.commit(tx=>tx.task(edge.reporter),ctx);assert.equal(reporter?.state.status,'terminal');assert.notEqual((reporter!.state as any).outcome.status,'completed');
   await abortRoot(chat.id,ctx);const stopped=(await h.snapshot(AgentRunLedger,chat.id,ctx))!.root!;assert.equal(stopped.revoked,true);assert.equal(Object.values(stopped.edges)[0]!.status,'cancelled');
   // A new authenticated epoch can replace the bounded, fully reconciled old one.
   const next=state.pair(state.invite().token,'new owner'),nextRequest=randomUUID(),nextId=`device:${next.deviceId}:${nextRequest}`;
   await registerDelegationOwner(state,chat,{requestId:nextId,clientRequestId:nextRequest,deviceId:String(next.deviceId),allow:true});
   faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:id,message:'new work'})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
   // Disable the test's one-shot pairing revocation hook for the new creation.
   deviceId='';
   await h.commit(tx=>admitOwnerInput(tx,chat,state,next.credential,String(next.deviceId),nextRequest,{type:'input',content:'new',requestId:nextId,entry:{kind:'bob.user',data:{allowSubagents:true,requestId:nextRequest}}}),ctx);
   await chat.waitForIdle(ctx);const rotated=(await h.snapshot(AgentRunLedger,chat.id,ctx))!.root!;assert.equal(rotated.epoch,stopped.epoch+1);assert.equal(rotated.revoked,false);assert.equal(Object.keys(rotated.edges).length,1);
  }
 }finally{await h.close(ctx);state.close();rmSync(dir,{recursive:true,force:true});}
});

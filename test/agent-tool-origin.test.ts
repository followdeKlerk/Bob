import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {withCancel} from '@earendil-works/chord/context';
import type {TaskId} from '@earendil-works/pi-durable';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {agentPhoneLocation,bindLocationDevice,locationAvailability,pendingLocations,respondLocation} from '../src/phone-location.js';
import type {AgentToolOriginResolver} from '../src/agent-tool-origin.js';

test('location adapter rechecks injected authority at publication and preserves child task identity',{timeout:15000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-origin-'))),runtime=await openRuntime(state),device=state.pair(state.invite().token,'fixture');
 try{
  const root=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx),child=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx),grandchild=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx);
  await bindLocationDevice(root,device.deviceId);await locationAvailability(runtime.library,device.deviceId,true);
  let calls=0,valid=true;
  const resolver:AgentToolOriginResolver=async(_tx,source,tool)=>{calls++;if(!valid||![child.id,grandchild.id].includes(source)||![101,102].includes(tool))throw Error('denied');return {origin:root.id,deviceId:device.deviceId};};
  for(const [source,task] of [[child.id,101],[grandchild.id,102]] as const){
   const waiting=agentPhoneLocation(state,runtime.harness,runtime.library,source,task as TaskId,{purpose:'fixture'},ctx,resolver);
   let requests:any[]=[];for(let i=0;i<100;i++){requests=(await pendingLocations(runtime.library,device.deviceId,resolver)).requests;if(requests.length)break;await new Promise(r=>setTimeout(r,10));}
   assert.equal(requests.length,1);await respondLocation(runtime.library,device.deviceId,{id:requests[0].id,status:'unavailable',reason:'timeout'},resolver);assert.deepEqual(await waiting,{status:'unavailable',reason:'timeout'});
  }
  assert.ok(calls>=8);
  const changing:AgentToolOriginResolver=async(_tx,source,tool)=>{if(++calls%2===0)throw Error('revoked');return resolver(_tx,source,tool);};
  // Explicitly revoke between initial lookup and publication.
  let step=0;const revoked:AgentToolOriginResolver=async()=>{if(++step===2)throw Error('revoked');return {origin:root.id,deviceId:device.deviceId};};
  await assert.rejects(agentPhoneLocation(state,runtime.harness,runtime.library,child.id,101 as TaskId,{purpose:'fixture'},ctx,revoked),/revoked/);
  valid=false;await assert.rejects(agentPhoneLocation(state,runtime.harness,runtime.library,child.id,101 as TaskId,{purpose:'fixture'},ctx,resolver),/denied/);
  const cancelled=withCancel(ctx);cancelled.cancel();await assert.rejects(agentPhoneLocation(state,runtime.harness,runtime.library,child.id,101 as TaskId,{purpose:'fixture'},cancelled.context,changing));
  assert.deepEqual((await pendingLocations(runtime.library,device.deviceId)).requests,[]);
 }finally{await runtime.close();state.close();}
});

test('tagged handoffs fail closed after revocation; claimed phone results still reconcile',{timeout:15000},async()=>{
 const {agentPhoneOperation,phoneToolsAvailability,phoneToolsView,claimPhoneTool}=await import('../src/phone-tools.js');
 const {agentRequestDiagnostics,diagnosticView,respondDiagnostics}=await import('../src/app-diagnostics.js');
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-handoff-'))),runtime=await openRuntime(state),device=state.pair(state.invite().token,'fixture');
 try{
  const root=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx),child=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx);
  await bindLocationDevice(root,device.deviceId);await locationAvailability(runtime.library,device.deviceId,true);await phoneToolsAvailability(runtime.library,device.deviceId,{enabled:true},ctx);
  let valid=true;const resolver:AgentToolOriginResolver=async(_tx,source)=>{if(!valid||source!==child.id)throw Error('revoked');return {origin:root.id,deviceId:device.deviceId};};
  valid=false;
  await assert.rejects(agentPhoneOperation(state,runtime.harness,runtime.library,child,199 as TaskId,{action:'device_info'},ctx,resolver),/revoked/);
  await assert.rejects(agentRequestDiagnostics(state,child,200 as TaskId,'diagnose',ctx,async(id,c)=>runtime.harness.conversation(id,c),resolver),/revoked/);
  valid=true;
  const waitUntil=async<T>(fn:()=>Promise<T|undefined>)=>{for(let i=0;i<150;i++){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,10));}throw Error('request not published');};
  const stop=withCancel(ctx),location=agentPhoneLocation(state,runtime.harness,runtime.library,child.id,201 as TaskId,{purpose:'nearby'},stop.context,resolver);location.catch(()=>{});
  const loc=await waitUntil(async()=> (await pendingLocations(runtime.library,device.deviceId,resolver)).requests[0]);
  valid=false;await assert.rejects(respondLocation(runtime.library,device.deviceId,{id:loc.id,status:'unavailable',reason:'timeout'},resolver),/unavailable/);
  assert.deepEqual((await pendingLocations(runtime.library,device.deviceId,resolver)).requests,[]);stop.cancel();await assert.rejects(location);
  valid=true;const pStop=withCancel(ctx),phone=agentPhoneOperation(state,runtime.harness,runtime.library,child,202 as TaskId,{action:'device_info'},pStop.context,resolver);phone.catch(()=>{});
  const item=await waitUntil(async()=>(await phoneToolsView(runtime.harness,root,device.deviceId,ctx,resolver)).requests[0]);
  assert.deepEqual((await phoneToolsView(runtime.harness,root,device.deviceId,ctx)).requests,[]);
  valid=false;assert.equal((await claimPhoneTool(runtime.harness,runtime.library,root,device.deviceId,{id:item.id,action:'claim'},ctx,resolver)).execute,false);pStop.cancel();await assert.rejects(phone);
  valid=true;const p2Stop=withCancel(ctx),phone2=agentPhoneOperation(state,runtime.harness,runtime.library,child,203 as TaskId,{action:'device_info'},p2Stop.context,resolver);phone2.catch(()=>{});
  const item2=await waitUntil(async()=>(await phoneToolsView(runtime.harness,root,device.deviceId,ctx,resolver)).requests[0]);
  assert.equal((await claimPhoneTool(runtime.harness,runtime.library,root,device.deviceId,{id:item2.id,action:'claim'},ctx,resolver)).execute,true);
  valid=false;p2Stop.cancel();await assert.rejects(phone2);
  assert.equal((await claimPhoneTool(runtime.harness,runtime.library,root,device.deviceId,{id:item2.id,action:'result',result:{status:'ok'}},ctx,resolver)).accepted,true);
  valid=true;const dStop=withCancel(ctx),diag=agentRequestDiagnostics(state,child,204 as TaskId,'diagnose',dStop.context,async(id,c)=>runtime.harness.conversation(id,c),resolver);diag.catch(()=>{});
  const request=await waitUntil(async()=>(await diagnosticView(runtime.harness,root,device.deviceId,resolver)).requests.find(r=>r.status==='pending'));
  assert.deepEqual((await diagnosticView(runtime.harness,root,device.deviceId)).requests,[]);
  valid=false;await assert.rejects(respondDiagnostics(state,root,device.deviceId,{id:request.id,action:'approve'},resolver),/authorized/);
  assert.deepEqual((await diagnosticView(runtime.harness,root,device.deviceId,resolver)).requests,[]);
  valid=true;const other=state.pair(state.invite().token,'other phone');await assert.rejects(respondDiagnostics(state,root,other.deviceId,{id:request.id,action:'approve'},resolver),/not found/);
  assert.equal((await respondDiagnostics(state,root,device.deviceId,{id:request.id,action:'approve'},resolver)).status,'approved');
  valid=false;const report={schema:1,collectedAt:Date.now(),versionName:'1',versionCode:1,androidSdk:34,webViewVersion:'unavailable',events:[],exits:[],inline:[]};
  await assert.rejects(respondDiagnostics(state,root,device.deviceId,{id:request.id,action:'upload',report},resolver),/authorized/);dStop.cancel();await assert.rejects(diag);
 }finally{await runtime.close();state.close();}
});

test('native model tool tasks at two owned-child depths reach fake location transport',{timeout:20000},async()=>{
 const {Harness,MemoryStorage,createRegistry,defineExtension,defineTool,configure}=await import('@earendil-works/pi-durable');
 const schema=await import('@earendil-works/pi-schema');const {createModels}=await import('@earendil-works/pi-ai/models');
 const {fauxProvider,fauxAssistantMessage,fauxToolCall}=await import('@earendil-works/pi-ai/providers/faux');
 const {AgentRunAnchor}=await import('../src/agent-run-delivery.js');
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-native-origin-'))),device=state.pair(state.invite().token,'fixture');
 let h:InstanceType<typeof Harness>,root:any,library:any,child:any,grandchild:any;const observed:number[]=[];
 const resolver:AgentToolOriginResolver=async(tx,source,tool)=>{
  const task=await tx.task(tool),conversation=await tx.conversation(source);
  if(!task||task.kind!=='pi.tool'||task.conversationId!==source||task.state.status!=='running'||!conversation?.owner||![child.id,grandchild.id].includes(source))throw Error('fixture authority denied');
  observed.push(tool);return {origin:root.id,deviceId:device.deviceId};
 };
 const tool=defineTool({name:'fixture_location',description:'test native handoff',parameters:schema.obj({}),execute:async(_args,api,context)=>({output:[{type:'text' as const,text:JSON.stringify(await agentPhoneLocation(state,h,library,api.conversationId,api.taskId,{purpose:'fixture native'},context,resolver))}]})});
 const ext=defineExtension({name:'fixture.native-origin',tools:[tool],tasks:[AgentRunAnchor]}),registry=createRegistry();registry.install(ext);
 const models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('fixture_location',{})],{stopReason:'toolUse'}),fauxAssistantMessage('done'),fauxAssistantMessage([fauxToolCall('fixture_location',{})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
 h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  root=await h.createConversation({ownership:{kind:'ownerless'}},ctx);library=await h.createConversation({ownership:{kind:'ownerless'}},ctx);
  let c:any,g:any;await h.commit(async tx=>{
   const a=await tx.createTask(AgentRunAnchor,null,{conversationId:root.id,ownership:{kind:'conversation',conversationId:root.id},background:true});
   c=await tx.createConversation({ownership:{kind:'task',taskId:a}});await configure(tx,c.id,{model:{provider:'faux',modelId:'faux-1'},extensions:[ext]});
   const b=await tx.createTask(AgentRunAnchor,null,{conversationId:c.id,ownership:{kind:'conversation',conversationId:c.id},background:true});
   g=await tx.createConversation({ownership:{kind:'task',taskId:b}});await configure(tx,g.id,{model:{provider:'faux',modelId:'faux-1'},extensions:[ext]});
  },ctx);
  child=(await h.conversation(c.id,ctx))!;grandchild=(await h.conversation(g.id,ctx))!;
  await bindLocationDevice(root,device.deviceId);await locationAvailability(library,device.deviceId,true);
  for(const chat of [child,grandchild]){
   const submitted=await chat.submit({type:'input',content:'use fixture'},ctx),done=submitted.wait(ctx);
   let request:any;for(let i=0;i<300;i++){request=(await pendingLocations(library,device.deviceId,resolver)).requests[0];if(request)break;await new Promise(r=>setTimeout(r,10));}
   assert.ok(request);await respondLocation(library,device.deviceId,{id:request.id,status:'unavailable',reason:'timeout'},resolver);await done;
  }
  assert.equal(new Set(observed).size,2);
 }finally{await h.close(ctx);state.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Harness,MemoryStorage,createRegistry,defineExtension,defineTool,configure,type ConversationId,type TaskId} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx,withCancel} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import * as schema from '@earendil-works/pi-schema';
import {createResources,QuestionChoices} from '@bob-local/resources';
import {Questions} from '@bob-local/core/documents';
import {State} from '../src/state.js';
import {AgentRunAnchor} from '../src/agent-run-delivery.js';
import {agentOwnerSurfaceWrappers,agentSendFile,publishAgentQuestion,agentMaintenanceRequest} from '../src/agent-owner-surfaces.js';
import type {AgentToolOriginResolver} from '../src/agent-tool-origin.js';

test('native owned child question publishes real task ID; next owner answer is handled by root, never resumed in child',{timeout:15000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agent-question-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 let root!:ConversationId,child!:ConversationId,task!:TaskId,seen:any;const resolver:AgentToolOriginResolver=async(tx,source,id)=>{
  if(source===root)return null;const t=await tx.task(id),c=await tx.conversation(source);if(source!==child||!c?.owner||t?.kind!=='pi.tool'||t.conversationId!==source)throw Error('denied');task=id;return {origin:root,deviceId:'fixture'};
 };
 const resources=createResources(()=>root),wrappers=agentOwnerSurfaceWrappers(resources,state,resolver),registry=createRegistry();registry.install(resources);registry.install(wrappers);registry.install(defineExtension({name:'fixture.anchor',tasks:[AgentRunAnchor]}));
 faux.setResponses([fauxAssistantMessage([fauxToolCall('ask_user',{question:'Which colour?',options:['Blue','Red']})],{stopReason:'toolUse'}),fauxAssistantMessage('Helper done.'),(context:any)=>{seen=context.messages;return fauxAssistantMessage('Root received Blue.');}]);
 const h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const origin=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[resources,wrappers]}},ctx);root=origin.id;
  let c:any;await h.commit(async tx=>{const a=await tx.createTask(AgentRunAnchor,null,{conversationId:root,ownership:{kind:'conversation',conversationId:root},background:true});c=await tx.createConversation({ownership:{kind:'task',taskId:a}});await configure(tx,c.id,{model:{provider:'faux',modelId:'faux-1'},extensions:[resources,wrappers]});},ctx);child=c.id;
  const worker=(await h.conversation(child,ctx))!;await (await worker.submit({type:'input',content:'ask owner'},ctx)).wait(ctx);
  assert.equal((await h.snapshot(Questions,root,ctx))?.pending?.id,String(task));assert.equal((await h.snapshot(Questions,child,ctx))?.pending,undefined);assert.deepEqual((await h.snapshot(QuestionChoices,root,ctx))?.options,['Blue','Red']);
  const before=await worker.entries({},100,undefined,ctx);await origin.commit(async tx=>{delete (await tx.doc(Questions,root)).pending;},ctx);
  await (await origin.submit({type:'input',content:'Blue'},ctx)).wait(ctx);
  assert.match(JSON.stringify(seen),/Which colour\?/);assert.match(JSON.stringify(seen),/Blue/);assert.deepEqual(await worker.entries({},100,undefined,ctx),before);
  await assert.rejects(h.commit(tx=>publishAgentQuestion(tx,{source:child,tool:task},{origin:root,deviceId:'fixture'},{question:'Which colour?',options:['Blue','Red']},resolver),ctx),/terminal/);
  assert.equal((await h.snapshot(Questions,root,ctx))?.pending,undefined,'terminal task cannot resurrect question');
 }finally{await h.close(ctx);state.close();}
});

test('guarded file publication rechecks authority and keeps child task identity',{timeout:15000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-agent-file-')),state=new State(dir),path=join(dir,'fixture.txt');writeFileSync(path,'fixture data');
 const registry=createRegistry(),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);let h:Harness,root!:ConversationId,child!:ConversationId,task!:TaskId,calls=0,valid=true,failAt=0;
 const resolver:AgentToolOriginResolver=async(tx,source,id)=>{if(!valid||source!==child||(await tx.task(id))?.kind!=='pi.tool')throw Error('denied');task=id;calls++;if(calls===failAt)throw Error('revoked at publication');return {origin:root,deviceId:'dev'};};
 const tool=defineTool({name:'fixture_send',description:'fixture',parameters:schema.obj({}),execute:async(_args,api,context)=>({output:[{type:'text' as const,text:JSON.stringify(await agentSendFile(state,h,api.conversationId,api.taskId,{path},context,resolver))}]})});
 const ext=defineExtension({name:'fixture.file',tools:[tool],tasks:[AgentRunAnchor]});registry.install(ext);faux.setResponses([fauxAssistantMessage([fauxToolCall('fixture_send',{})],{stopReason:'toolUse'}),fauxAssistantMessage('done'),fauxAssistantMessage([fauxToolCall('fixture_send',{})],{stopReason:'toolUse'}),fauxAssistantMessage('refused')]);h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const owner=await h.createConversation({ownership:{kind:'ownerless'}},ctx);root=owner.id;let c:any;await h.commit(async tx=>{const a=await tx.createTask(AgentRunAnchor,null,{conversationId:root,ownership:{kind:'conversation',conversationId:root},background:true});c=await tx.createConversation({ownership:{kind:'task',taskId:a}});await configure(tx,c.id,{model:{provider:'faux',modelId:'faux-1'},extensions:[ext]});},ctx);child=c.id;
  const worker=(await h.conversation(child,ctx))!;await (await worker.submit({type:'input',content:'send fixture'},ctx)).wait(ctx);await owner.waitForIdle(ctx);
  const files=(await owner.entries({},100,undefined,ctx)).items.filter(x=>x.kind==='bob.file');assert.equal(files.length,1);assert.ok(task);assert.ok(calls>=3);
  failAt=calls+3;await (await worker.submit({type:'input',content:'send again'},ctx)).wait(ctx);await owner.waitForIdle(ctx);assert.equal((await owner.entries({},100,undefined,ctx)).items.filter(x=>x.kind==='bob.file').length,1,'revocation at publication does not publish the second file');
  valid=false;await assert.rejects(agentSendFile(state,h,child,task,{path},ctx,resolver),/denied/);
  const stopped=withCancel(ctx);stopped.cancel();await assert.rejects(agentSendFile(state,h,child,task,{path},stopped.context,resolver));
 }finally{await h.close(ctx);state.close();}
});

test('child self-update makes one guarded journal admission in the owner conversation',async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agent-update-')));try{
  state.set('maintenanceHome',state.dir);
  writeFileSync(join(state.dir,'config.json'),JSON.stringify({backendId:state.id,stateDir:state.dir}));
  const h=await Harness.open(new MemoryStorage(),{registry:createRegistry(),models:createModels()},ctx);try{
   const source=await h.createConversation({ownership:{kind:'ownerless'}},ctx),root=await h.createConversation({ownership:{kind:'ownerless'}},ctx);
   let allowed=false;
   const resolver:AgentToolOriginResolver=async()=>{if(!allowed)throw Error('revoked');return {origin:root.id,deviceId:'fixture'};};
   const enqueue=()=>agentMaintenanceRequest(state,source.id,1 as TaskId,'update','android',ctx,(fn,c)=>source.commit(fn,c),resolver);
   await assert.rejects(enqueue(),/revoked/);
   const {updateStatus}=await import('../src/maintenance-port.js');
   assert.deepEqual(updateStatus(state).jobs,[]);
   allowed=true;
   assert.deepEqual(await enqueue(),await enqueue());
   const jobs=updateStatus(state).jobs;
   assert.equal(jobs?.length,1);assert.equal(jobs?.[0]?.conversationId,root.id);assert.equal(jobs?.[0]?.id,'tool-1');
  }finally{await h.close(ctx);}
 }finally{state.close();}
});

test('real saved dispatch verifier routes child question to root, whose later answer runs in root',{timeout:20000},async()=>{
 const {randomUUID}=await import('node:crypto'),{setTimeout:delay}=await import('node:timers/promises');
 const {createAgentDispatch}=await import('../src/agent-dispatch.js'),{AgentProfiles}=await import('../src/agent-profiles.js'),{AgentRunLedger}=await import('../src/agent-run-ledger.js');
 const {admitOwnerInput}=await import('../src/owner-input-proof.js'),{registerDelegationOwner}=await import('../src/delegation-budget.js');
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-question-dispatch-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);state.set('model',{provider:'faux',modelId:'faux-1'});
 let h:Harness,libraryId!:ConversationId,rootAnswerContext:any;
 const registry=createRegistry(),dispatch=createAgentDispatch({state,models,getHarness:()=>h,getLibraryId:()=>libraryId});registry.install(dispatch.extension);
 const resources=createResources(()=>libraryId),wrappers=agentOwnerSurfaceWrappers(resources,state,dispatch.authorizeOrigin);registry.install(resources);registry.install(wrappers);
 faux.setResponses(Array.from({length:20},()=> (context:any)=>{
  const last=context.messages.findLast((m:any)=>m.role!=='system');
  if(last?.role==='user'&&last.content==='start')return fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:profile,message:'ask child'})],{stopReason:'toolUse'});
  if(last?.role==='user'&&last.content==='ask child')return fauxAssistantMessage([fauxToolCall('ask_user',{question:'Choose a colour',options:['Blue','Red']})],{stopReason:'toolUse'});
  if(last?.role==='user'&&last.content==='Blue'){rootAnswerContext=context.messages;return fauxAssistantMessage('Root handles the answer.');}
  return fauxAssistantMessage('finished');
 }));
 h=await Harness.open(new MemoryStorage(),{registry,models},ctx);const profile=randomUUID();
 try{
  const library=await h.createConversation({ownership:{kind:'ownerless'}},ctx);libraryId=library.id;
  await h.commit(async tx=>{(await tx.doc(AgentProfiles,library.id)).profiles[profile]={id:profile,name:'helper',purpose:'ask',instructions:'',wisp:{variant:'classic',palette:'neutral'},revision:1,archived:false,updatedAt:1};},ctx);
  const root=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[dispatch.extension,resources,wrappers]}},ctx);
  const device=state.pair(state.invite().token,'owner'),request=randomUUID(),requestId=`device:${device.deviceId}:${request}`;
  await registerDelegationOwner(state,root,{requestId,clientRequestId:request,deviceId:String(device.deviceId),allow:true});
  await h.commit(tx=>admitOwnerInput(tx,root,state,device.credential,String(device.deviceId),request,{type:'input',content:'start',requestId,entry:{kind:'bob.user',data:{allowSubagents:true,requestId:request}}}),ctx);
  let edge:any;for(let i=0;i<700;i++){const ledger=(await h.snapshot(AgentRunLedger,root.id,ctx))?.root;edge=Object.values(ledger?.edges??{})[0];if(edge?.status==='settled')break;await delay(10);}
  assert.equal(edge?.status,'settled');const pending=(await h.snapshot(Questions,root.id,ctx))?.pending;assert.equal(pending?.text,'Choose a colour');
  const child=(await h.conversation(edge.child,ctx))!,before=await child.entries({},100,undefined,ctx);
  await root.commit(async tx=>{delete (await tx.doc(Questions,root.id)).pending;},ctx);
  await (await root.submit({type:'input',content:'Blue'},ctx)).wait(ctx);
  assert.match(JSON.stringify(rootAnswerContext),/Choose a colour/);assert.match(JSON.stringify(rootAnswerContext),/Blue/);assert.deepEqual(await child.entries({},100,undefined,ctx),before);
 }finally{await h.close(ctx);state.close();}
});

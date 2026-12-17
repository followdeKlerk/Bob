import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {Harness,MemoryStorage,createRegistry,defineExtension,configure,type ConversationId,type TaskId} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage} from '@earendil-works/pi-ai/providers/faux';
import {AgentRunLedger} from '../src/agent-run-ledger.js';
import {AgentRunAnchor,AgentRunReporter} from '../src/agent-run-delivery.js';
import {DelegationBudget} from '../src/delegation-budget.js';

test('native reporter admits child and routes its actual answer atomically to immediate parent',{timeout:10000},async()=>{
 const registry=createRegistry();registry.install(defineExtension({name:'fixture.agent-reporter',tasks:[AgentRunAnchor,AgentRunReporter]}));
 const models=createModels(),faux=fauxProvider();models.setProvider(faux.provider);faux.setResponses(Array.from({length:8},()=>fauxAssistantMessage('native result')));
 const h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const parent=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'}}},ctx);
  let child!:ConversationId,reporter!:TaskId,rootTask!:TaskId;
  await h.commit(async tx=>{
   // Deliberately seeded scope: tests reporter boundary, not authenticated admission or dispatcher.
   const doc=await tx.doc(AgentRunLedger,parent.id),budget=await tx.doc(DelegationBudget,parent.id);
   rootTask=await tx.createTask(AgentRunAnchor,null,{conversationId:parent.id,ownership:{kind:'conversation',conversationId:parent.id},background:true});
   const owner=await tx.appendEntry(parent.id,{kind:'bob.user',data:{allowSubagents:true,requestId:'req'}});
   await tx.createSubmission({conversationId:parent.id,requestId:'device:dev:req',type:'input',status:'placed',entry:owner.id});
   budget.epoch=1;budget.owner={requestId:'device:dev:req',clientRequestId:'req',deviceId:'dev',allow:true,adaptive:true,revision:1,fingerprint:'fixture'};
   const anchor=await tx.createTask(AgentRunAnchor,null,{conversationId:parent.id,ownership:{kind:'conversation',conversationId:parent.id},background:true});
   child=(await tx.createConversation({ownership:{kind:'task',taskId:anchor}})).id;
   await configure(tx,child,{model:{provider:'faux',modelId:'faux-1'}});
   reporter=await tx.createTask(AgentRunReporter,{root:parent.id,rootTask,edge:'one',child,message:'child task'},{conversationId:parent.id,ownership:{kind:'conversation',conversationId:parent.id},background:true});
   doc.root={conversation:parent.id,task:rootTask,epoch:1,request:'device:dev:req',expires:Date.now()+60000,maxActive:2,maxDispatches:3,revoked:false,edges:{one:{parent:parent.id,parentTask:rootTask,profile:'worker',depth:1,ancestry:[],status:'attached',child,anchor,reporter}}};
  },ctx);
  await h.waitForIdle(ctx);
  let result:any;
  for(let i=0;i<300;i++){result=await h.commit(tx=>tx.task(reporter),ctx);if(result?.state.status==='terminal')break;await delay(10);}
  assert.equal(result?.state.status,'terminal',JSON.stringify(result));assert.equal(result.state.outcome.status,'completed',JSON.stringify(result));
  const values=await h.commit(async tx=>({sent:await tx.submissionByRequest(child,`agent-run-child:${reporter}`),report:await tx.submissionByRequest(parent.id,`agent-run-report:${reporter}`)}),ctx);
  assert.equal(values.sent?.status,'done');assert.ok(values.report);
  const entry=await h.commit(tx=>tx.entry((values.report as any).entry),ctx);
  assert.equal(entry?.kind,'bob.agent-run-report');assert.equal(entry?.byTaskId,reporter);assert.match(JSON.stringify(entry?.model),/native result/);
  assert.equal((await h.snapshot(AgentRunLedger,parent.id,ctx))?.root?.edges.one.status,'settled');
 }finally{await h.close(ctx);}
});

test('real model tool dispatches root → child → grandchild and reports to each immediate parent',{timeout:30000},async()=>{
 const {defineTool}=await import('@earendil-works/pi-durable');const schema=await import('@earendil-works/pi-schema');
 const {fauxToolCall}=await import('@earendil-works/pi-ai/providers/faux');
 const {initializeAgentRunLedger,reserveAgentRun,authorizeAgentRunCreation,recordAgentRunCreated}=await import('../src/agent-run-ledger.js');
 let root!:ConversationId,rootTask!:TaskId,child!:ConversationId,grandchild!:ConversationId;const reporters:TaskId[]=[];
 const tool=defineTool({name:'agent_dispatch',description:'synthetic dispatch',parameters:schema.obj({}),replay:'unsafe',execute:async(_args,api,context)=>{
  const parent=api.conversationId,first=root===undefined;if(first){root=parent;rootTask=api.taskId;}
  const edge=first?'child':'grandchild',profile=first?'worker':'reviewer';
  await api.commit(async tx=>{
   if(first)await initializeAgentRunLedger(tx,{conversation:root,task:rootTask,epoch:1,request:'device:dev:req',expires:Date.now()+60000,maxActive:3,maxDispatches:3,profile:'root'},Date.now());
   await reserveAgentRun(tx,root,rootTask,{id:edge,parent,parentTask:api.taskId,profile},Date.now());
  },context);
  await api.commit(async tx=>{
   await authorizeAgentRunCreation(tx,root,rootTask,edge,Date.now());
   const anchor=await tx.createTask(AgentRunAnchor,null,{ownership:{kind:'conversation'},background:true});
   const created=await tx.createConversation({ownership:{kind:'task',taskId:anchor}});
   await configure(tx,created.id,{model:{provider:'faux',modelId:'faux-1'}});
   const reporter=await tx.createTask(AgentRunReporter,{root,rootTask,edge,child:created.id,message:first?'child task':'grandchild task'},{ownership:{kind:'conversation'},background:true});
   await recordAgentRunCreated(tx,root,rootTask,edge,created.id,anchor,reporter);reporters.push(reporter);
   if(first)child=created.id;else grandchild=created.id;
  },context);
  return {output:[{type:'text' as const,text:'started'}]};
 }});
 const ext=defineExtension({name:'fixture.nested',tools:[tool],tasks:[AgentRunAnchor,AgentRunReporter]}),registry=createRegistry();registry.install(ext);
 const models=createModels(),faux=fauxProvider();models.setProvider(faux.provider);
 const response=(context:any)=>{const last=context.messages.findLast((m:any)=>m.role!=='system');if(last?.role==='user'&&(last.content==='start'||last.content==='child task'))return fauxAssistantMessage([fauxToolCall('agent_dispatch',{})],{stopReason:'toolUse'});return fauxAssistantMessage(last?.content==='grandchild task'?'grandchild result':'completed');};
 faux.setResponses(Array.from({length:20},()=>response));
 const h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const chat=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[ext]}},ctx);
  await chat.commit(async tx=>{const b=await tx.doc(DelegationBudget,chat.id);b.epoch=1;b.owner={requestId:'device:dev:req',clientRequestId:'req',deviceId:'dev',allow:true,adaptive:true,revision:1,fingerprint:'fixture'};},ctx);
  await (await chat.submit({type:'input',content:'start',requestId:'device:dev:req',entry:{kind:'bob.user',data:{allowSubagents:true,requestId:'req'}}},ctx)).wait(ctx);
  // The outer reporter waits for its descendants. Observe its terminal outcome
  // directly instead of racing a snapshot polling budget against the test timer.
  assert.ok(reporters[0]);
  const outer=await h.waitForTask(reporters[0],ctx);
  assert.equal(outer.state.outcome.status,'completed',JSON.stringify(outer.state.outcome));
  const ledger=await h.snapshot(AgentRunLedger,chat.id,ctx);
  assert.equal(ledger?.root?.edges.child?.status,'settled',JSON.stringify(ledger));assert.equal(ledger?.root?.edges.grandchild?.status,'settled',JSON.stringify(ledger));
  assert.equal(reporters.length,2);
  const reports=await h.commit(async tx=>({root:await tx.submissionByRequest(root,`agent-run-report:${reporters[0]}`),child:await tx.submissionByRequest(child,`agent-run-report:${reporters[1]}`),wrong:await tx.submissionByRequest(root,`agent-run-report:${reporters[1]}`),grandchild:await tx.conversation(grandchild)}),ctx);
  assert.ok(reports.root);assert.ok(reports.child);assert.equal(reports.wrong,undefined);assert.equal(reports.grandchild?.owner?.conversationId,child);
 }finally{await h.close(ctx);}
});

test('revocation before reporter admission prevents the native child submission',{timeout:10000},async()=>{
 const registry=createRegistry();registry.install(defineExtension({name:'fixture.stop',tasks:[AgentRunAnchor,AgentRunReporter]}));
 const models=createModels(),faux=fauxProvider();models.setProvider(faux.provider);faux.setResponses([fauxAssistantMessage('should not run')]);
 const h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const parent=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'}}},ctx);let child!:ConversationId,reporter!:TaskId;
  await h.commit(async tx=>{
   const doc=await tx.doc(AgentRunLedger,parent.id),budget=await tx.doc(DelegationBudget,parent.id);
   const rootTask=await tx.createTask(AgentRunAnchor,null,{conversationId:parent.id,ownership:{kind:'conversation',conversationId:parent.id},background:true});
   const entry=await tx.appendEntry(parent.id,{kind:'bob.user',data:{allowSubagents:true,requestId:'req'}});await tx.createSubmission({conversationId:parent.id,requestId:'device:dev:req',type:'input',status:'placed',entry:entry.id});
   budget.epoch=1;budget.owner={requestId:'device:dev:req',clientRequestId:'req',deviceId:'dev',allow:true,adaptive:true,revision:1,fingerprint:'fixture'};
   const anchor=await tx.createTask(AgentRunAnchor,null,{conversationId:parent.id,ownership:{kind:'conversation',conversationId:parent.id},background:true});child=(await tx.createConversation({ownership:{kind:'task',taskId:anchor}})).id;
   reporter=await tx.createTask(AgentRunReporter,{root:parent.id,rootTask,edge:'x',child,message:'do not send'},{conversationId:parent.id,ownership:{kind:'conversation',conversationId:parent.id},background:true});
   doc.root={conversation:parent.id,task:rootTask,epoch:1,request:'device:dev:req',expires:Date.now()+60000,maxActive:1,maxDispatches:1,revoked:true,edges:{x:{parent:parent.id,parentTask:rootTask,profile:'worker',depth:1,ancestry:[],status:'attached',child,anchor,reporter}}};
  },ctx);
  await h.waitForIdle(ctx);for(let i=0;i<100;i++){const task=await h.commit(tx=>tx.task(reporter),ctx);if(task?.state.status==='terminal')break;await delay(10);}
  assert.equal(await h.commit(tx=>tx.submissionByRequest(child,`agent-run-child:${reporter}`),ctx),undefined);assert.equal(faux.state.callCount,0);
 }finally{await h.close(ctx);}
});

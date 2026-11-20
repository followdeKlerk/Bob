import test from 'node:test';
import assert from 'node:assert/strict';
import {Harness,MemoryStorage,createRegistry,defineExtension,defineTool,type TaskId} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import * as schema from '@earendil-works/pi-schema';
import {AgentRunLedger,agentRunBudgetUsage,initializeAgentRunLedger,reserveAgentRun,revokeAgentRunLedger,attachAgentRun,cancelPendingAgentRun} from '../src/agent-run-ledger.js';
import {DelegationBudget} from '../src/delegation-budget.js';

test('real running tool proves scope; parallel reservations include pending and stale epoch denies',{timeout:10000},async()=>{
 let task!:TaskId,success=0,rejected=0;
 const dispatch=defineTool({name:'agent_dispatch',description:'fixture',parameters:schema.obj({}),replay:'unsafe',execute:async(_args,api,context)=>{
  task=api.taskId;const id=api.conversationId;
  await api.commit(tx=>initializeAgentRunLedger(tx,{conversation:id,task,epoch:1,request:'device:dev:req',expires:Date.now()+60000,maxActive:1,maxDispatches:2,profile:'root'},Date.now()),context);
  for(const key of ['__proto__','constructor','toString'])await assert.rejects(api.commit(tx=>reserveAgentRun(tx,id,task,{id:key,parent:id,parentTask:task,profile:'x'},Date.now()),context));
  const attempt=(key:string)=>api.commit(tx=>reserveAgentRun(tx,id,task,{id:key,parent:id,parentTask:task,profile:key},Date.now()),context);
  const outcomes=await Promise.allSettled([attempt('a'),attempt('b')]);success=outcomes.filter(x=>x.status==='fulfilled').length;rejected=outcomes.filter(x=>x.status==='rejected').length;
  const winner=outcomes[0].status==='fulfilled'?'a':'b';assert.equal(await attempt(winner),'pending');
  await assert.rejects(api.commit(tx=>reserveAgentRun(tx,id,task,{id:'cycle',parent:id,parentTask:task,profile:'root'},Date.now()),context));
  return {output:[{type:'text' as const,text:'done'}]};
 }});
 const extension=defineExtension({name:'fixture.dispatch',tools:[dispatch]}),registry=createRegistry();registry.install(extension);
 const models=createModels(),faux=fauxProvider();models.setProvider(faux.provider);faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_dispatch',{})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
 const h=await Harness.open(new MemoryStorage(),{registry,models},ctx);
 try{
  const chat=await h.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'},extensions:[extension]}},ctx);
  await chat.commit(async tx=>{const b=await tx.doc(DelegationBudget,chat.id);b.epoch=1;b.owner={requestId:'device:dev:req',clientRequestId:'req',deviceId:'dev',allow:true,adaptive:true,revision:1,fingerprint:'fixture'};},ctx);
  const submitted=await chat.submit({type:'input',content:'go',requestId:'device:dev:req',entry:{kind:'bob.user',data:{requestId:'req',allowSubagents:true}}},ctx);await submitted.wait(ctx);
  assert.equal(success,1);assert.equal(rejected,1);assert.equal(Object.keys((await h.snapshot(AgentRunLedger,chat.id,ctx))!.root!.edges).length,1);
  assert.deepEqual(await chat.commit(tx=>agentRunBudgetUsage(tx,chat.id,1),ctx),{dispatches:1,active:1});
  await chat.commit(async tx=>{(await tx.doc(DelegationBudget,chat.id)).epoch=2;},ctx);
  assert.deepEqual(await chat.commit(tx=>agentRunBudgetUsage(tx,chat.id,2),ctx),{dispatches:0,active:1});
  await assert.rejects(chat.commit(tx=>reserveAgentRun(tx,chat.id,task,{id:'late',parent:chat.id,parentTask:task,profile:'x'},Date.now()),ctx));
  await chat.commit(tx=>revokeAgentRunLedger(tx,chat.id,task),ctx);assert.equal((await h.snapshot(AgentRunLedger,chat.id,ctx))?.root?.revoked,true);
 }finally{await h.close(ctx);}
});

test('native owned edges enforce terminal transitions and exact attachment replay',{timeout:10000},async()=>{
 const {AgentRunAnchor}=await import('../src/agent-run-delivery.js');
 const registry=createRegistry();registry.install(defineExtension({name:'fixture.transitions',tasks:[AgentRunAnchor]}));
 const h=await Harness.open(new MemoryStorage(),{registry,models:createModels()},ctx);
 try{
  const root=await h.createConversation({ownership:{kind:'ownerless'}},ctx),other=await h.createConversation({ownership:{kind:'ownerless'}},ctx);
  const fixture=await h.commit(async tx=>{
   const doc=await tx.doc(AgentRunLedger,root.id),budget=await tx.doc(DelegationBudget,root.id);
   const rootTask=await tx.createTask(AgentRunAnchor,null,{conversationId:root.id,ownership:{kind:'conversation',conversationId:root.id},background:true});
   const anchor=await tx.createTask(AgentRunAnchor,null,{conversationId:root.id,ownership:{kind:'conversation',conversationId:root.id},background:true});
   const child=await tx.createConversation({ownership:{kind:'task',taskId:anchor}});
   const settledAnchor=await tx.createTask(AgentRunAnchor,null,{conversationId:root.id,ownership:{kind:'conversation',conversationId:root.id},background:true});
   const settledChild=await tx.createConversation({ownership:{kind:'task',taskId:settledAnchor}});
   const unrelatedAnchor=await tx.createTask(AgentRunAnchor,null,{conversationId:other.id,ownership:{kind:'conversation',conversationId:other.id},background:true});
   const unrelated=await tx.createConversation({ownership:{kind:'task',taskId:unrelatedAnchor}});
   const owner=await tx.appendEntry(root.id,{kind:'bob.user',data:{allowSubagents:true,requestId:'req'}});
   await tx.createSubmission({conversationId:root.id,requestId:'device:dev:req',type:'input',status:'placed',entry:owner.id});
   budget.epoch=1;budget.owner={requestId:'device:dev:req',clientRequestId:'req',deviceId:'dev',allow:true,adaptive:true,revision:1,fingerprint:'fixture'};
   const base={parent:root.id,parentTask:rootTask,profile:'worker',depth:1,ancestry:[]};
   doc.root={conversation:root.id,task:rootTask,epoch:1,request:'device:dev:req',expires:Date.now()+60000,maxActive:5,maxDispatches:5,revoked:false,edges:{pending:{...base,status:'pending'},cancel:{...base,status:'pending'},settled:{...base,status:'settled',child:settledChild.id,anchor:settledAnchor},unrelated:{...base,status:'pending'}}};
   return {rootTask,anchor,child:child.id,settledChild:settledChild.id,settledAnchor,unrelated:unrelated.id,unrelatedAnchor};
  },ctx);
  const {rootTask,anchor,child,settledChild,settledAnchor,unrelated,unrelatedAnchor}=fixture;
  const attach=(id:string,c=child,a=anchor)=>h.commit(tx=>attachAgentRun(tx,root.id,rootTask,id,c,a,Date.now()),ctx);
  const cancel=(id:string)=>h.commit(tx=>cancelPendingAgentRun(tx,root.id,rootTask,id,Date.now()),ctx);
  await assert.rejects(attach('unrelated',unrelated,unrelatedAnchor)); // real child owned by another conversation
  await assert.rejects(attach('settled',settledChild,settledAnchor));await assert.rejects(cancel('settled'));
  await cancel('cancel');await cancel('cancel');await assert.rejects(attach('cancel'));
  await attach('pending');await attach('pending');await assert.rejects(attach('pending',unrelated,unrelatedAnchor));await assert.rejects(cancel('pending'));
  const edges=(await h.snapshot(AgentRunLedger,root.id,ctx))!.root!.edges;
  assert.equal(edges.pending.status,'attached');assert.equal(edges.settled.status,'settled');assert.equal(edges.cancel.status,'cancelled');assert.equal(edges.unrelated.status,'pending');
 }finally{await h.close(ctx);}
});

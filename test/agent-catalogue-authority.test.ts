import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import {defineExtension,defineTool,configure} from '@earendil-works/pi-durable';
import * as schema from '@earendil-works/pi-schema';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {ownerRootCatalogueAuthority} from '../src/agent-catalogue-authority.js';

test('native tool/generation proof requires an admission attestation and rejects stale task',{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-catalogue-proof-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const runtime=await openRuntime(state,models);let called=false;let accepted=false;let saved:any;
 const authority=ownerRootCatalogueAuthority(async(_tx,p)=>{called=true;assert.equal(p.requestId,'device:dev:req');return accepted;});
 const tool=defineTool({name:'agent_catalogue',description:'proof fixture',parameters:schema.obj({}),replay:'safe',execute:async(_args,api)=>{
  saved={conversation:api.conversationId,task:api.taskId};
  await assert.rejects(runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx),/not proven/);
  accepted=true;await runtime.harness.commit(tx=>authority(tx,api.conversationId,api.taskId),ctx);
  return {output:[{type:'text' as const,text:'ok'}]};
 }});
 const ext=defineExtension({name:'fixture.catalogue-proof',tools:[tool]});runtime.registry.install(ext);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
 try{
  const chat=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx);
  await chat.commit(tx=>configure(tx,chat.id,{model:{provider:'faux',modelId:'faux-1'},extensions:{add:[ext]}}),ctx);
  await chat.submit({type:'input',content:'hello',requestId:'device:dev:req',entry:{kind:'bob.user',data:{requestId:'req',allowSubagents:false}}},ctx);
  await chat.waitForIdle(ctx);assert.ok(called);assert.ok(saved);
  await assert.rejects(runtime.harness.commit(tx=>authority(tx,saved.conversation,saved.task),ctx),/not proven/);
 }finally{await runtime.close();state.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {createAgentProfile} from '../src/agent-profiles.js';

for (const mode of ['owner','revoked','peer'] as const) test(`nested catalogue protects handoff (${mode})`, {timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-catalogue-codemode-'));
 const state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const seen=Promise.withResolvers<string>(),entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
 models.setProvider({...faux.provider,auth:{apiKey:{name:'fixture',check:async()=>({type:'api_key' as const}),resolve:async()=>{if(faux.state.callCount===1){entered.resolve();await release.promise;}return {auth:{}};}}}});
 faux.setResponses([fauxAssistantMessage([fauxToolCall('codemode',{code:'const value=await tools.agent_catalogue({});store(\'opaque\',value);text(value);'})],{stopReason:'toolUse'}),context=>{seen.resolve(JSON.stringify(context.messages.filter(message=>message.role==='toolResult')));return fauxAssistantMessage('done');}]);
 const runtime=await openRuntime(state,models),app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const post=async(path:string,body:unknown)=>{const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(response.ok,await response.clone().text());return response.json() as Promise<any>;};
 try{
  await createAgentProfile(runtime.library,{name:'CODEMODE_CATALOGUE_FIXTURE',purpose:'test fixture',instructions:'private fixture instructions',wisp:{variant:'classic',palette:'sage'}});
  const {id}=await post('chats',{title:'fixture',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  if(mode==='peer')await chat.submit({type:'input',content:'unproven input',entry:{kind:'bob.peer-reply',data:{}}},ctx);
  else await post(`chats/${id}/messages`,{requestId:randomUUID(),text:'list agents',mode:'followUp',allowSubagents:false});
  await entered.promise;
  const stored=JSON.stringify(await chat.entries({},100,undefined,ctx));
  assert.doesNotMatch(stored,/CODEMODE_CATALOGUE_FIXTURE|private fixture instructions/);
  if(mode!=='peer'){
   assert.match(stored,/bob\.catalogue\.ref\.v1\./);
   const history=await fetch(base+`chats/${id}/history`,{headers});assert.equal(history.status,200);
   assert.doesNotMatch(await history.text(),/bob\.catalogue\.ref\.v1\.|CODEMODE_CATALOGUE_FIXTURE/);
  }
  if(mode==='revoked')state.revoke(device.deviceId);
  release.resolve();
  const transcript=await seen.promise;await chat.waitForIdle(ctx);
  if(mode==='owner')assert.match(transcript,/CODEMODE_CATALOGUE_FIXTURE/);
  else assert.doesNotMatch(transcript,/CODEMODE_CATALOGUE_FIXTURE/);
  if(mode==='peer')assert.match(transcript,/Catalogue owner authority not proven/);
  if(mode==='revoked')assert.match(transcript,/Agent catalogue result unavailable/);
  assert.doesNotMatch(transcript,/private fixture instructions/);
  if(mode==='owner'){
   const replay=Promise.withResolvers<string>();
   faux.setResponses([fauxAssistantMessage([fauxToolCall('codemode',{code:"text(load('opaque'));"})],{stopReason:'toolUse'}),request=>{replay.resolve(JSON.stringify(request.messages.filter(m=>m.role==='toolResult')));return fauxAssistantMessage('done');}]);
   await post(`chats/${id}/messages`,{requestId:randomUUID(),text:'check saved reference',mode:'followUp',allowSubagents:false});
   assert.doesNotMatch(await replay.promise,/CODEMODE_CATALOGUE_FIXTURE/);
   await chat.waitForIdle(ctx);
  }
 }finally{release.resolve();await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

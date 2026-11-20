import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {createAgentProfile} from '../src/agent-profiles.js';

for(const revoke of [false,true])test(`native HTTP catalogue is sealed until provider handoff (${revoke?'revoked':'authorized'})`,{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-sealed-native-'))),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),seen=Promise.withResolvers<string>();
 const provider={...faux.provider,auth:{apiKey:{name:'delayed',check:async()=>({type:'api_key' as const}),resolve:async()=>{if(faux.state.callCount===1){entered.resolve();await release.promise;}return {auth:{}};}}}};
 models.setProvider(provider);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{}, {id:'call_sealed'})],{stopReason:'toolUse'}),context=>{seen.resolve(JSON.stringify(context.messages));return fauxAssistantMessage('done');}]);
 const runtime=await openRuntime(state,models),app=await serve(state,{port:0,runtime}),device=state.pair(state.invite().token,'owner');
 const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const call=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
 try{
  await createAgentProfile(runtime.library,{name:'SEALED_PRIVATE_NAME',purpose:'SEALED_PRIVATE_PURPOSE',instructions:'NEVER_SHARE_BODY',wisp:{variant:'classic',palette:'sage'}});
  const {id}=await call('chats',{title:'sealed',model:{provider:'faux',modelId:'faux-1'}}),chat=(await runtime.harness.conversation(id,ctx))!;
  await call(`chats/${id}/messages`,{requestId:randomUUID(),text:'list agents',mode:'followUp',allowSubagents:false});
  await entered.promise;
  const entries=await chat.entries({},100,undefined,ctx),stored=JSON.stringify(entries);
  assert.match(stored,/bob\.catalogue\.sealed\.v1\./);assert.doesNotMatch(stored,/SEALED_PRIVATE_NAME|SEALED_PRIVATE_PURPOSE|NEVER_SHARE_BODY/);
  const history=await fetch(base+`chats/${id}/history`,{headers});assert.equal(history.status,200);
  const exported=await history.text();assert.doesNotMatch(exported,/bob\.catalogue\.sealed\.v1\.|SEALED_PRIVATE_NAME|SEALED_PRIVATE_PURPOSE|NEVER_SHARE_BODY/);
  if(revoke)state.revoke(device.deviceId);
  release.resolve();const transcript=await seen.promise;await chat.waitForIdle(ctx);
  if(revoke)assert.doesNotMatch(transcript,/SEALED_PRIVATE_NAME|SEALED_PRIVATE_PURPOSE/);
  else {assert.match(transcript,/SEALED_PRIVATE_NAME/);assert.match(transcript,/SEALED_PRIVATE_PURPOSE/);}
  assert.doesNotMatch(transcript,/NEVER_SHARE_BODY/);
  if(!revoke){
   const peerSeen=Promise.withResolvers<string>();
   faux.setResponses([context=>{peerSeen.resolve(JSON.stringify(context.messages));return fauxAssistantMessage('peer done');}]);
   await chat.submit({type:'input',content:'peer message',entry:{kind:'bob.peer-reply',data:{}}},ctx);
   const peerTranscript=await peerSeen.promise;await chat.waitForIdle(ctx);
   assert.doesNotMatch(peerTranscript,/SEALED_PRIVATE_NAME|SEALED_PRIVATE_PURPOSE/);
   await chat.commit(async tx=>{for(let i=0;i<120;i++)await tx.appendEntry(chat.id,{kind:'fixture.compaction',data:{i},model:[{role:'user',content:'filler '.repeat(200),timestamp:Date.now()}]});},ctx);
   const compactSeen=Promise.withResolvers<string>();
   faux.setResponses([context=>{compactSeen.resolve(JSON.stringify(context.messages));return fauxAssistantMessage('summary');}]);
   const task=await chat.compact(undefined,ctx),summaryInput=await compactSeen.promise;
   assert.doesNotMatch(summaryInput,/SEALED_PRIVATE_NAME|SEALED_PRIVATE_PURPOSE|NEVER_SHARE_BODY/);
   assert.match(summaryInput,/bob\.catalogue\.sealed\.v1\./);
   await runtime.harness.waitForTask(task,ctx);
  }
 }finally{release.resolve();await app.close();state.close();}
});

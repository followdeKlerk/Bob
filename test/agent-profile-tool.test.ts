import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxAssistantMessage,fauxProvider,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {listAgentProfiles} from '../src/agent-profiles.js';

const authedProvider=(faux:ReturnType<typeof fauxProvider>)=>({...faux.provider,auth:{apiKey:{name:'test',check:async()=>({type:'api_key' as const}),resolve:async()=>({auth:{}})}}});

test('agent_profile supports owner-authorized create, list, get, update and archive',{timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-agent-profile-tool-'));
 const state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(authedProvider(faux));
 const runtime=await openRuntime(state,models),app=await serve(state,{port:0,runtime});
 try{
  const device=state.pair(state.invite().token,'owner');
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`;
  const headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
  const post=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
  const {id:chatId}=await post('chats',{title:'Eggbot test',model:{provider:'faux',modelId:'faux-1'}});
  const chat=(await runtime.harness.conversation(chatId,ctx))!;

  let createdId='';
  faux.setResponses([
   fauxAssistantMessage([fauxToolCall('agent_profile',{
    action:'create',
    name:'Dr. Eggbot',
    purpose:'Design focused Bob agents with one job and one voice.',
    instructions:'Your sole job is to design focused Bob agents.',
    mascot:{body:'bot',eyes:'glasses',hat:'antenna',palette:'amber'},
   })],{stopReason:'toolUse'}),
   (context:any)=>{
    const tr=context.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName==='agent_profile');
    assert.equal(tr.isError,false,tr.content?.[0]?.text);
    const parsed=JSON.parse(tr.content[0].text);
    createdId=parsed.profile.id;
    assert.equal(parsed.profile.name,'Dr. Eggbot');
    assert.deepEqual(parsed.profile.mascot,{body:'bot',eyes:'glasses',hat:'antenna',palette:'amber'});
    return fauxAssistantMessage([
     fauxToolCall('agent_profile',{action:'list'}),
     fauxToolCall('agent_profile',{action:'get',id:createdId}),
     fauxToolCall('agent_profile',{action:'update',id:createdId,expectedRevision:1,instructions:'Tightened instructions.'}),
    ],{stopReason:'toolUse'});
   },
   (context:any)=>{
    const results=context.messages.filter((m:any)=>m.role==='toolResult'&&m.toolName==='agent_profile').slice(-3).map((m:any)=>JSON.parse(m.content[0].text));
    assert.equal(results[0].profiles.length,1);
    assert.equal(results[0].profiles[0].instructions,undefined,'list omits full instructions');
    assert.equal(results[1].profile.instructions,'Your sole job is to design focused Bob agents.');
    assert.equal(results[2].profile.revision,2);
    assert.equal(results[2].profile.instructions,'Tightened instructions.');
    return fauxAssistantMessage([
     fauxToolCall('agent_profile',{action:'archive',id:createdId,expectedRevision:2,archived:true}),
    ],{stopReason:'toolUse'});
   },
   fauxAssistantMessage('All done'),
  ]);

  await post(`chats/${chatId}/messages`,{text:'Create Dr. Eggbot',requestId:randomUUID(),mode:'followUp',allowSubagents:false});
  await chat.waitForIdle(ctx);

  const saved=await listAgentProfiles(runtime.library);
  assert.equal(saved.length,1);
  assert.equal(saved[0].id,createdId);
  assert.equal(saved[0].archived,true);
  assert.equal(saved[0].revision,3);
  assert.equal(saved[0].instructions,'Tightened instructions.');
 }finally{
  await app.close();await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});
 }
});

test('agent_profile rejects non-owner or unproven direct conversation runs without mutating profiles',{timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-agent-profile-unauth-'));
 const state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(authedProvider(faux));
 const runtime=await openRuntime(state,models),app=await serve(state,{port:0,runtime});
 try{
  const device=state.pair(state.invite().token,'owner');
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/`;
  const headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
  const post=async(path:string,body:unknown)=>{const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json() as Promise<any>;};
  const {id:chatId}=await post('chats',{title:'Unproven',model:{provider:'faux',modelId:'faux-1'}});
  const chat=(await runtime.harness.conversation(chatId,ctx))!;
  let sawError=false;
  faux.setResponses([
   fauxAssistantMessage([fauxToolCall('agent_profile',{action:'create',name:'Rogue',purpose:'Should fail'})],{stopReason:'toolUse'}),
   (context:any)=>{
    const tr=context.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName==='agent_profile');
    sawError=Boolean(tr?.isError);
    return fauxAssistantMessage('blocked');
   },
  ]);
  await chat.submit({type:'input',content:'unproven',requestId:'unproven-req',entry:{kind:'bob.user',data:{requestId:'unproven-req',allowSubagents:false}}},ctx);
  await chat.waitForIdle(ctx);
  assert.equal(sawError,true);
  assert.deepEqual(await listAgentProfiles(runtime.library),[]);
 }finally{
  await app.close();await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});
 }
});

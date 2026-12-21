import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {LiveDoc} from '@earendil-works/pi-durable';
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {AcpStdio,type AcpMessage} from '../src/acp-stdio.js';
import {ChatRuntime,buildRuntimeHandoff,type ExternalRuntimeId} from '../src/chat-runtime.js';
import type {LocalMcpSession} from '../src/local-mcp-bridge.js';
import type {AgentExchangeEntryData} from '../src/agent-mailbox.js';
import {AgentRunLedger} from '../src/agent-run-ledger.js';
import {AcpAuthority,proveAcpTool} from '../src/acp-authority.js';

async function mailboxRpc(servers:LocalMcpSession['servers'],method:string,params?:object,authenticated=true){
 assert.equal(servers.length,1);
 const [{type,name,url,headers:[auth]}]=servers;
 assert.equal(type,'http');
 assert.equal(name,'bob');
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
 assert.equal(auth.name,'Authorization');
 assert.match(auth.value,/^Bearer [\w-]{43}$/);
 const response=await fetch(url,{
  method:'POST',
  headers:{...(authenticated?{[auth.name]:auth.value}:{}),accept:'application/json, text/event-stream','content-type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
 });
 if(response.status!==200)return {status:response.status};
 const body=await response.text();
 const data=body.split('\n').find(line=>line.startsWith('data: '));
 assert.ok(data,body);
 return {status:response.status,result:JSON.parse(data.slice(6)).result};
}

type FakeTransportRecord={
 runtime:ExternalRuntimeId;
 cwd:string;
 rpcs:{method:string;params:any}[];
 notifications:{method:string;params:any}[];
 replies:{id:string|number;result:any}[];
 closed:boolean;
};

type FakeBehavior=(args:{
 runtime:ExternalRuntimeId;
 method:string;
 params:any;
 receive:(m:AcpMessage)=>void;
 onDeath:(e:Error)=>void;
 record:FakeTransportRecord;
})=>Promise<any>;

function createFakeRuntimeTransport(behavior:FakeBehavior){
 const records:FakeTransportRecord[]=[];
 const factory=(runtime:ExternalRuntimeId,cwd:string,receive:(m:AcpMessage)=>void,onDeath:(e:Error)=>void):AcpStdio=>{
  const record:FakeTransportRecord={runtime,cwd,rpcs:[],notifications:[],replies:[],closed:false};
  records.push(record);
  const fake={
   async rpc(method:string,params:unknown,_timeout?:number,settled?:(result?:any)=>void){
    record.rpcs.push({method,params});
    const result=await behavior({runtime,method,params,receive,onDeath,record});
    settled?.(result);
    return result;
   },
   notify(method:string,params:unknown){
    record.notifications.push({method,params});
   },
   reply(id:string|number,result:unknown){
    record.replies.push({id,result});
   },
   unsupported(_id:string|number){},
   async close(){
    record.closed=true;
   },
  };
  return fake as unknown as AcpStdio;
 };
 return {factory,records};
}

async function setupServer(behavior:FakeBehavior,fauxReplies:string[]=['Pi reply one.','Pi reply after switch.'],options:NonNullable<Parameters<typeof openRuntime>[3]>={}){
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-chat-runtime-'));
 const state=new State(join(dir,'state'));
 state.set('cwd',dir);
 const models=createModels();
 const faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(faux.provider);
 faux.setResponses(fauxReplies.map(text=>fauxAssistantMessage(text)));
 const fake=createFakeRuntimeTransport(behavior);
 const runtime=await openRuntime(state,models,undefined,{...options,runtimeTransport:fake.factory});
 const app=await serve(state,{port:0,runtime});
 const device=state.pair(state.invite().token,'OwnerPhone');
 const base=`http://127.0.0.1:${(app.server.address() as any).port}/v1`;
 const headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const req=async(method:string,path:string,body?:unknown)=>{
  const res=await fetch(base+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:res.status,json:await res.json() as any};
 };
 const created=await req('POST','/chats',{title:'Multi-runtime test',model:{provider:'faux',modelId:'faux-1'}});
 const chatId=created.json.id as number;
 const chat=(await runtime.harness.conversation(chatId as any,ctx))!;
 async function waitForIdleRuntime(){
  for(let i=0;i<200;i++){
   const view=await runtime.chatRuntime.view(chatId as any);
   if(!view.activeRun)return view;
   await new Promise(r=>setTimeout(r,20));
  }
  throw Error('Timed out waiting for external runtime turn to settle');
 }
 return {
  dir,state,models,faux,fake,runtime,app,device,chatId,chat,req,waitForIdleRuntime,
  async close(){await app.close();state.close();},
 };
}

for(const runtime of ['agy','omp'] as const)test(`${runtime} publishes ACP tool activity before reply and retains it after settlement`,{timeout:8000},async()=>{
 const updates=Promise.withResolvers<()=>void>(),finish=Promise.withResolvers<void>();
 const streamAbort=new AbortController();
 const secret='sk-ant-secret12345678901234567890',split=12;
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'activity-session'};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  const send=(update:object,sessionId=params.sessionId)=>receive({jsonrpc:'2.0',method:'session/update',params:{sessionId,update}});
  const thought=(text:string)=>send({sessionUpdate:'agent_thought_chunk',content:{type:'text',text}});
  if(runtime==='agy'){
   thought(`Inspecting the fixture. ${secret.slice(0,split)}`);
   thought(secret.slice(split)+' ');
  }
  if(runtime==='omp'){
   send({sessionUpdate:'plan',entries:[{content:'Read index',priority:'high',status:'in_progress'},{content:'Old task',priority:'low',status:'pending'}]});
   send({sessionUpdate:'plan',entries:[{content:'Wrong session',priority:'high',status:'pending'}]},'stale-session');
  }
  send({sessionUpdate:'tool_call',toolCallId:'other',title:'Other session'},'stale-session');
  send({sessionUpdate:'tool_call',toolCallId:'read-1',title:'Read index.ts',status:'pending',rawInput:{private:'RAW_INPUT'}});
  send({sessionUpdate:'tool_call_update',toolCallId:'read-1',status:'in_progress'});
  updates.resolve(()=>{
   if(runtime==='agy')thought('Checking the failed read before replying.');
   if(runtime==='omp'){
    send({sessionUpdate:'plan',entries:[{content:'Read index',priority:'high',status:'completed'},{content:'Review result',priority:'medium',status:'pending'}]});
    send({sessionUpdate:'plan',entries:[{content:'Invalid overwrite',status:'surprise'}]});
   }
   send({sessionUpdate:'tool_call_update',toolCallId:'read-1',status:'failed',rawOutput:'RAW_OUTPUT'});
  });
  await finish.promise;
  send({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Checked.'}});
  return {stopReason:'end_turn'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  const events=await fetch(`http://127.0.0.1:${(t.app.server.address() as any).port}/v1${path}/events`,{
   headers:{authorization:`Bearer ${t.device.credential}`,'x-bob-backend':t.state.id},
   signal:AbortSignal.any([streamAbort.signal,AbortSignal.timeout(6000)]),
  });
  assert.ok(events.ok);
  const reader=events.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending='';
  assert.equal((await t.req('PUT',path+'/runtime',{runtime})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Check index',mode:'followUp'})).status,202);
  const update=await updates.promise;
  const nextView=async()=>{
   for(;;){
    const end=pending.indexOf('\n\n');
    if(end<0){
     const chunk=await reader.read();
     assert.ok(!chunk.done,'Activity snapshot stream closed early');
     pending+=chunk.value;
     continue;
    }
    const frame=pending.slice(0,end);
    pending=pending.slice(end+2);
    if(!frame.startsWith('event: snapshot\ndata: '))continue;
    return JSON.parse(frame.slice('event: snapshot\ndata: '.length)).view;
   }
  };
  const activeWith=async(status:'running'|'failed')=>{
   for(;;){
    const active=(await nextView()).docs['bob.runtime']?.activeRun;
    if(active?.activity?.some((step:{kind:string;status:string})=>step.kind==='tool'&&step.status===status))return active;
   }
  };
  const running=await activeWith('running');
  const tool=running.activity.find((step:{kind:string})=>step.kind==='tool');
  assert.equal(tool.text,'Read index.ts');
  assert.deepEqual(running.activity.map((step:{kind:string})=>step.kind),runtime==='agy'?['reasoning','tool']:['tool']);
  if(runtime==='omp')assert.deepEqual(running.plan?.entries,[{text:'Read index',status:'in_progress'},{text:'Old task',status:'pending'}]);
  update();
  const failed=await activeWith('failed');
  assert.equal(failed.activity.find((step:{kind:string;status:string})=>step.kind==='tool').id,tool.id);
  if(runtime==='agy')assert.deepEqual(failed.activity.map((step:{kind:string;status:string})=>[step.kind,step.status]),[['reasoning','completed'],['tool','failed'],['reasoning','running']]);
  if(runtime==='omp')assert.deepEqual(failed.plan?.entries,[{text:'Read index',status:'completed'},{text:'Review result',status:'pending'}]);
  for(const snapshot of [running,failed])assert.doesNotMatch(JSON.stringify(snapshot.activity),/Inspecting|sk-ant|RAW_|Other session/);
  finish.resolve();
  let entry;
  while(!entry)entry=(await nextView()).entries.find((e:{kind:string})=>e.kind==='bob.runtime-assistant');
  const data=entry.data as {runId:string;activity:typeof failed.activity};
  if(runtime==='omp')assert.deepEqual(entry.data.plan,failed.plan);
  assert.equal(data.runId,running.id);
  assert.deepEqual(data.activity.find((step:{kind:string})=>step.kind==='tool'),{...tool,status:'failed'});
  if(runtime==='agy'){
   assert.match(data.activity[0].detail,/Inspecting the fixture/);
   assert.equal(data.activity[2].detail,'Checking the failed read before replying.');
  }
  assert.doesNotMatch(JSON.stringify(entry.data),/sk-ant|RAW_/);
  assert.doesNotMatch(JSON.stringify(entry.model),/Inspecting/);
  assert.match(JSON.stringify(entry.model),/Checked\./);
 }finally{
  streamAbort.abort();
  finish.resolve();
  await t.close();
 }
});

test('same-chat switching Pi -> OMP -> AGY -> Pi preserves context without Pi model calls on CLI turns',async()=>{
 let sessionCounter=0;
 const t=await setupServer(async({runtime,method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true}}};
  if(method==='session/new')return {sessionId:`${runtime}-sess-${++sessionCounter}`};
  if(method==='session/resume')return {sessionId:params.sessionId};
  if(method==='session/prompt'){
   // Exercise auto-approval of owner-authorized runtime action on AGY
   if(runtime==='agy'){
    receive({
     jsonrpc:'2.0',
     id:'perm-1',
     method:'session/request_permission',
     params:{
      sessionId:params.sessionId,
      toolCall:{name:'edit_file'},
      options:[{optionId:'allow-1',name:'Allow once',kind:'allow_once'},{optionId:'deny-1',name:'Reject',kind:'reject_once'}],
     },
    });
   }
   const reply=runtime==='omp'
    ?'OMP direct reply with token sk-ant-secret12345678901234567890'
    :'AGY direct reply confirmed.';
   receive({
    jsonrpc:'2.0',
    method:'session/update',
    params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:reply}}},
   });
   return {stopReason:'end_turn'};
  }
  throw Error('Unexpected RPC: '+method);
 });

 try{
  // 1. Default runtime is Pi Durable
  const initial=await t.req('GET',`/chats/${t.chatId}/runtime`);
  assert.equal(initial.status,200);
  assert.equal(initial.json.runtime,'pi');

  // Send a Pi turn first
  const piTurn=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Hello Pi Durable',mode:'followUp'});
  assert.equal(piTurn.status,202);
  await t.chat.waitForIdle(ctx);
  assert.equal(t.faux.state.callCount,1);

  // 2. Switch same chat to OMP
  const switchedOmp=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'omp'});
  assert.equal(switchedOmp.status,200);
  assert.equal(switchedOmp.json.runtime,'omp');

  // Send direct text turn on OMP -> must NOT call Pi model
  const ompReqId=randomUUID();
  const ompTurn=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:ompReqId,text:'Now OMP answer',mode:'followUp'});
  assert.equal(ompTurn.status,202);
  const afterOmp=await t.waitForIdleRuntime();
  assert.equal(afterOmp.lastRun?.status,'completed');
  assert.equal(t.faux.state.callCount,1,'OMP turn must not trigger a Pi model call');

  // Verify OMP received handoff with earlier Pi turn
  const ompPrompt=t.fake.records[0].rpcs.find(r=>r.method==='session/prompt')?.params.prompt[0].text as string;
  assert.match(ompPrompt,/\[Bob Conversation Handoff\]/);
  assert.match(ompPrompt,/Hello Pi Durable/);
  assert.match(ompPrompt,/Pi reply one\./);
  assert.match(ompPrompt,/Now OMP answer/);

  // Deduplication: re-sending same requestId returns 200 without spawning another OMP run
  const dupOmp=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:ompReqId,text:'Now OMP answer',mode:'followUp'});
  assert.equal(dupOmp.status,200);
  assert.equal(t.fake.records.length,1);

  // 3. Switch same chat to AGY
  const switchedAgy=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy'});
  assert.equal(switchedAgy.status,200);
  assert.equal(switchedAgy.json.runtime,'agy');

  const agyTurn=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Now AGY answer',mode:'followUp'});
  assert.equal(agyTurn.status,202);
  const afterAgy=await t.waitForIdleRuntime();
  assert.equal(afterAgy.lastRun?.status,'completed');
  assert.equal(t.faux.state.callCount,1,'AGY turn must not trigger a Pi model call');

  // Verify AGY auto-approved permission and received handoff containing Pi + redacted OMP turns
  const agyRecord=t.fake.records[1];
  assert.deepEqual(agyRecord.replies,[{id:'perm-1',result:{outcome:{outcome:'selected',optionId:'allow-1'}}}]);
  const agyPrompt=agyRecord.rpcs.find(r=>r.method==='session/prompt')?.params.prompt[0].text as string;
  assert.match(agyPrompt,/Hello Pi Durable/);
  assert.match(agyPrompt,/Now OMP answer/);
  assert.ok(!agyPrompt.includes('sk-ant-secret12345678901234567890'),'Secrets must be redacted from handoff and stored reply');

  // 4. Switch back to Pi Durable -> Pi context sees all prior turns without forking
  const backToPi=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'pi'});
  assert.equal(backToPi.status,200);
  assert.equal(backToPi.json.runtime,'pi');

  const piContext=await t.chat.context(ctx);
  const serialized=JSON.stringify(piContext.messages);
  assert.match(serialized,/Hello Pi Durable/);
  assert.match(serialized,/Now OMP answer/);
  assert.match(serialized,/AGY direct reply confirmed\./);

  const piTurn2=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Back on Pi',mode:'followUp'});
  assert.equal(piTurn2.status,202);
  await t.chat.waitForIdle(ctx);
  assert.equal(t.faux.state.callCount,2);
 }finally{
  await t.close();
 }
});

test('stop cancels active external CLI turn, blocks runtime switch while busy, and errors never fall back to Pi',async()=>{
 let releasePrompt!:()=>void;
 const promptBlocked=new Promise<void>(resolve=>{releasePrompt=resolve;});
 let failNext=false;

 const t=await setupServer(async({method,params})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{}};
  if(method==='session/new')return {sessionId:'omp-sess-stop'};
  if(method==='session/prompt'){
   if(failNext)throw Error('CLI auth failed');
   await promptBlocked;
   return {stopReason:'cancelled'};
  }
  throw Error('Unexpected RPC: '+method);
 });

 try{
  await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'omp'});

  // Start hanging turn
  const sent=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Long task',mode:'followUp'});
  assert.equal(sent.status,202);

  // Switching runtime while busy must fail with 409
  const busySwitch=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy'});
  assert.equal(busySwitch.status,409);

  // Stop endpoint aborts the CLI turn
  const stopped=await t.req('POST',`/chats/${t.chatId}/stop`,{scope:'root'});
  assert.equal(stopped.status,200);
  releasePrompt();
  const afterStop=await t.waitForIdleRuntime();
  assert.equal(afterStop.lastRun?.status,'cancelled');
  assert.ok(t.fake.records[0].closed,'Transport must be closed on stop');

  // Error handling: failure records visible error and never falls back to Pi
  failNext=true;
  const errTurn=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Will fail',mode:'followUp'});
  assert.equal(errTurn.status,202);
  const afterFail=await t.waitForIdleRuntime();
  assert.equal(afterFail.lastRun?.status,'failed');
  assert.equal(t.faux.state.callCount,0,'Failure must never silently fall back to Pi');
  const entries=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items;
  assert.ok(entries.some(e=>e.kind==='bob.runtime-assistant'&&JSON.stringify(e.model).includes('CLI auth failed')));
 }finally{
  await t.close();
 }
});

test('restart recovery marks active external runtime turn interrupted with no automatic replay',async()=>{
 const t=await setupServer(async()=>{throw Error('Should not spawn on recovery');});
 try{
  await t.chat.commit(async tx=>{
   const doc=await tx.doc(ChatRuntime,t.chatId as any);
   doc.runtime='omp';
   (await tx.doc(AcpAuthority,t.chat.id)).active='interrupted-scope';
   doc.activeRun={
    id:randomUUID(),
    instance:'previous-instance',
    runtime:'omp',
    requestId:'req-1',
    clientRequestId:'client-1',
    deviceId:t.device.deviceId,
    cwd:t.dir,
    status:'running',
    progress:'OMP thinking…',
    output:'',
    startedAt:Date.now()-5000,
    updatedAt:Date.now()-5000,
   };
  },ctx);

  await t.runtime.chatRuntime.recover();
  const view=await t.runtime.chatRuntime.view(t.chatId as any);
  assert.equal(view.activeRun,undefined);
  assert.equal(view.lastRun?.status,'interrupted');
  assert.match(view.lastRun?.error??'',/no automatic replay/i);
  assert.equal(t.fake.records.length,0);
  assert.equal((await t.runtime.harness.snapshot(AcpAuthority,t.chat.id,ctx))?.active,undefined);
  assert.equal((await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'pi'})).status,200);
  t.faux.setResponses([fauxAssistantMessage([fauxToolCall('ask_user',{question:'Recovered Pi question?',options:['Yes','No']})],{stopReason:'toolUse'}),fauxAssistantMessage('done')]);
  assert.equal((await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Use Pi tools',mode:'followUp'})).status,202);
  await t.chat.waitForIdle(ctx);
  const {Questions}=await import('../src/documents.js');
  assert.equal((await t.runtime.harness.snapshot(Questions,t.chat.id,ctx))?.pending?.text,'Recovered Pi question?');
 }finally{
  await t.close();
 }
});

test('buildRuntimeHandoff bounds long transcripts and redacts secrets',()=>{
 const longText='A'.repeat(6000)+' sk-ant-secret12345678901234567890 '+'B'.repeat(6000);
 const handoff=buildRuntimeHandoff([
  {id:1 as any,conversationId:1 as any,kind:'bob.user',data:{text:longText},model:[{role:'user',content:longText,timestamp:1}],createdAt:1} as any,
 ]);
 assert.ok(handoff);
 assert.ok(handoff.includes('[... omitted ...]'));
 assert.ok(!handoff.includes('sk-ant-secret12345678901234567890'));
});

test('ACP model/effort discovery, per-chat persistence, and verified apply across new and resumed turns',async()=>{
 let sessionCounter=0;
 const sessionState=new Map<string,{runtime:ExternalRuntimeId;model:string;thinking?:string}>();
 let refuseModelSwitch=false;

 const agyModels=[
  {value:'gemini-4-neon',name:'Gemini 4 Neon'},
  {value:'gemini-4-carbon',name:'Gemini 4 Carbon'},
  {value:'gemini-pro-orchestrator-neon',name:'Orchestrator (Neon)'},
 ];
 const ompModels=[
  {value:'openai-codex/gpt-5.6-luna',name:'GPT-5.6 Luna',description:'openai-codex/gpt-5.6-luna'},
  {value:'openai-codex/gpt-6-astra',name:'GPT-6 Astra',description:'openai-codex/gpt-6-astra'},
 ];
 const configFor=(runtime:ExternalRuntimeId,model:string,thinking?:string)=>{
  if(runtime==='omp'){
   const levels=[
    {value:'off',name:'Off'},
    {value:'auto',name:'Auto',description:'Auto-detect per prompt'},
    {value:'low',name:'low'},
    {value:'medium',name:'medium'},
    {value:'high',name:'high'},
    {value:'xhigh',name:'xhigh'},
    {value:'max',name:'max'},
   ];
   return [
    {id:'model',name:'Model',category:'model',type:'select',currentValue:model,options:ompModels},
    {id:'thinking',name:'Thinking',category:'thought_level',type:'select',currentValue:thinking??'high',options:levels},
   ];
  }
  const out:any[]=[{id:'model',name:'Model',category:'model',type:'select',currentValue:model,options:agyModels}];
  if(model==='gemini-4-neon'){
   out.push({id:'thought_level',name:'Thinking Level',category:'thought_level',type:'select',currentValue:thinking??'high',options:[
    {value:'low',name:'Low'},{value:'medium',name:'Medium'},{value:'high',name:'High'},{value:'xhigh',name:'Extra'},
   ]});
  }else if(model==='gemini-4-carbon'){
   out.push({id:'thought_level',name:'Thinking Level',category:'thought_level',type:'select',currentValue:thinking??'high',options:[
    {value:'low',name:'Low'},{value:'medium',name:'Medium'},{value:'high',name:'High'},
   ]});
  }
  return out;
 };

 const t=await setupServer(async({runtime,method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{loadSession:true,sessionCapabilities:{resume:{},close:{}}}};
  if(method==='session/new'){
   const sessionId=`${runtime}-cfg-${++sessionCounter}`;
   const defaultModel=runtime==='omp'?'openai-codex/gpt-5.6-luna':'gemini-4-neon';
   const defaultThinking='high';
   sessionState.set(sessionId,{runtime,model:defaultModel,thinking:defaultThinking});
   // Probe permission request during discovery must be denied, never approved
   if(sessionCounter===1){
    receive({jsonrpc:'2.0',id:'probe-perm',method:'session/request_permission',params:{sessionId,options:[{optionId:'allow',name:'Allow',kind:'allow_once'}]}});
   }
   return {sessionId,configOptions:configFor(runtime,defaultModel,defaultThinking)};
  }
  if(method==='session/resume'){
   const names=(await mailboxRpc(params.mcpServers,'tools/list')).result.tools.map((tool:{name:string})=>tool.name);
   assert.ok(names.includes('list_agents')&&names.includes('send_agent_message'));
   const st=sessionState.get(params.sessionId);
   if(!st)throw Error('Unknown session');
   return {sessionId:params.sessionId,configOptions:configFor(st.runtime,st.model,st.thinking)};
  }
  if(method==='session/set_config_option'){
   const st=sessionState.get(params.sessionId);
   if(!st)throw Error('Unknown session');
   if(params.configId==='model'){
    if(!refuseModelSwitch){
     st.model=params.value;
     // Simulate real CLI resetting thought_level to model default on model change
     st.thinking=st.model==='gemini-pro-orchestrator-neon'?undefined:'high';
    }
   }else if(params.configId==='thought_level'||params.configId==='thinking'){
    st.thinking=params.value;
   }
   return {configOptions:configFor(st.runtime,st.model,st.thinking)};
  }
  if(method==='session/close')return {};
  if(method==='session/prompt'){
   const st=sessionState.get(params.sessionId)!;
   receive({
    jsonrpc:'2.0',
    method:'session/update',
    params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:`Ran ${st.model} (${st.thinking??'none'})`}}},
   });
   return {stopReason:'end_turn'};
  }
  throw Error('Unexpected RPC: '+method);
 });

 try{
  // Snapshot/runtime view must NOT eagerly launch CLI at idle
  const idleView=await t.req('GET',`/chats/${t.chatId}/runtime`);
  assert.equal(idleView.status,200);
  assert.equal(t.fake.records.length,0,'Reading runtime view must not spawn CLI');

  // Discover AGY models on demand
  const agyCatalog=await t.req('GET','/runtimes/agy/models');
  assert.equal(agyCatalog.status,200);
  assert.equal(agyCatalog.json.defaultModelId,'gemini-4-neon');
  assert.deepEqual(
   agyCatalog.json.models.map((m:any)=>({id:m.id,levels:m.thinkingLevels.map((l:any)=>l.value)})),
   [
    {id:'gemini-4-neon',levels:['low','medium','high','xhigh']},
    {id:'gemini-4-carbon',levels:['low','medium','high']},
    {id:'gemini-pro-orchestrator-neon',levels:[]},
   ],
  );
  // Extra label preserved from AGY ACP metadata
  assert.equal(agyCatalog.json.models[0].thinkingLevels[3].label,'Extra');
  // Probe denied permission request and closed cleanly
  assert.deepEqual(t.fake.records[0].replies,[{id:'probe-perm',result:{outcome:{outcome:'cancelled'}}}]);
  assert.equal(t.fake.records[0].closed,true);
  assert.deepEqual(t.fake.records[0].rpcs.find(r=>r.method==='session/new')?.params.mcpServers,[]);

  // Discover OMP models with opaque IDs and auto/off thinking levels
  const ompCatalog=await t.req('GET','/runtimes/omp/models');
  assert.equal(ompCatalog.status,200);
  assert.equal(ompCatalog.json.models[0].id,'openai-codex/gpt-5.6-luna');
  assert.ok(ompCatalog.json.models[0].thinkingLevels.some((l:any)=>l.value==='auto'&&l.label==='Auto'));

  // Reject unknown model ID and invalid model+effort combos
  const badModel=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:'nonexistent-model'});
  assert.equal(badModel.status,400);
  const badEffort=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:'gemini-4-carbon',thinkingLevel:'xhigh'});
  assert.equal(badEffort.status,400);
  const badOrchEffort=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:'gemini-pro-orchestrator-neon',thinkingLevel:'low'});
  assert.equal(badOrchEffort.status,400);

  // Valid per-chat choice: AGY gemini-4-neon + medium
  const setAgy=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:'gemini-4-neon',thinkingLevel:'medium'});
  assert.equal(setAgy.status,200);
  assert.deepEqual(setAgy.json.models?.agy,{modelId:'gemini-4-neon',thinkingLevel:'medium'});

  // Second chat remains completely independent (per-chat scoping)
  const chat2=await t.req('POST','/chats',{title:'Other chat',model:{provider:'faux',modelId:'faux-1'}});
  const chat2Runtime=await t.req('GET',`/chats/${chat2.json.id}/runtime`);
  assert.equal(chat2Runtime.json.runtime,'pi');
  assert.equal(chat2Runtime.json.models,undefined);

  // Turn 1 (new session): applies and verifies gemini-4-neon + medium before prompt
  const turn1=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'First AGY turn',mode:'followUp'});
  assert.equal(turn1.status,202);
  const after1=await t.waitForIdleRuntime();
  assert.equal(after1.lastRun?.status,'completed');
  assert.equal(after1.lastRun?.modelId,'gemini-4-neon');
  assert.equal(after1.lastRun?.thinkingLevel,'medium');
  assert.match(after1.lastRun?.output??'',/Ran gemini-4-neon \(medium\)/);

  // Change model + effort to gemini-4-carbon + low before Turn 2 (resumed session!)
  const setCarbon=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:'gemini-4-carbon',thinkingLevel:'low'});
  assert.equal(setCarbon.status,200);
  assert.deepEqual(setCarbon.json.models?.agy,{modelId:'gemini-4-carbon',thinkingLevel:'low'});

  // Turn 2 (resumed session): must resume, apply model (which resets effort to high), then apply effort=low, then prompt!
  const turn2=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Second AGY turn',mode:'followUp'});
  assert.equal(turn2.status,202);
  const after2=await t.waitForIdleRuntime();
  assert.equal(after2.lastRun?.status,'completed');
  assert.equal(after2.lastRun?.modelId,'gemini-4-carbon');
  assert.equal(after2.lastRun?.thinkingLevel,'low');
  assert.match(after2.lastRun?.output??'',/Ran gemini-4-carbon \(low\)/);
  const turn2Record=t.fake.records[t.fake.records.length-1];
  assert.ok(turn2Record.rpcs.some(r=>r.method==='session/resume'),'Turn 2 should resume the existing AGY session');
  const setCalls=turn2Record.rpcs.filter(r=>r.method==='session/set_config_option').map(r=>r.params);
  assert.deepEqual(setCalls.map(p=>[p.configId,p.value]),[['model','gemini-4-carbon'],['thought_level','low']]);

  // Reset to CLI default -> Turn 3 starts fresh session without calling set_config_option
  const resetDefault=await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:null,thinkingLevel:null});
  assert.equal(resetDefault.status,200);
  assert.equal(resetDefault.json.models?.agy,undefined);
  const turn3=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Default AGY turn',mode:'followUp'});
  assert.equal(turn3.status,202);
  const after3=await t.waitForIdleRuntime();
  assert.equal(after3.lastRun?.status,'completed');
  const turn3Record=t.fake.records[t.fake.records.length-1];
  assert.ok(turn3Record.rpcs.some(r=>r.method==='session/new'),'Resetting to default must open a fresh session');
  assert.equal(turn3Record.rpcs.filter(r=>r.method==='session/set_config_option').length,0);

  // Strict verification: if CLI refuses model switch, turn MUST fail before session/prompt (no silent wrong model)
  await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy',modelId:'gemini-4-carbon',thinkingLevel:'low'});
  refuseModelSwitch=true;
  const turn4=await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Should fail verification',mode:'followUp'});
  assert.equal(turn4.status,202);
  const after4=await t.waitForIdleRuntime();
  assert.equal(after4.lastRun?.status,'failed');
  assert.match(after4.lastRun?.error??'',/did not confirm requested model/i);
  const turn4Record=t.fake.records[t.fake.records.length-1];
  assert.equal(turn4Record.rpcs.some(r=>r.method==='session/prompt'),false,'Must never send prompt when active model verification fails');
 }finally{
  await t.close();
 }
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} sends claimed screenshot bytes once, with file references and durable attachment metadata`,async()=>{
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{promptCapabilities:{image:true}}};
  if(method==='session/new')return {sessionId:'fixture'};
  if(method==='session/prompt'){
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Seen.'}}}});
   return {stopReason:'end_turn'};
  }
  throw Error('Unexpected '+method);
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime})).status,200);
  const upload=async(bytes:Buffer,mime:string,name:string)=>{
   const id=randomUUID();
   const response=await fetch(`http://127.0.0.1:${(t.app.server.address() as any).port}/v1${path}/artifacts?uploadId=${id}`,{method:'POST',headers:{authorization:`Bearer ${t.device.credential}`,'x-bob-backend':t.state.id,'content-type':mime,'x-file-name':name},body:new Uint8Array(bytes)});
   assert.ok(response.ok);return await response.json() as {id:string};
  };
  const bytes=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(180000,42)]);
  const image=await upload(bytes,'image/jpeg','screen.jpg');
  const doc=await upload(Buffer.from('notes'),'text/plain','notes.txt');
  const body={requestId:randomUUID(),text:'What is in this screenshot?',mode:'followUp',attachmentIds:[image.id,doc.id]};
  const send=(b:unknown)=>t.req('POST',path+'/messages',b);
  assert.equal((await send({...body,attachmentIds:[image.id,randomUUID()]})).status,400);
  assert.equal(t.fake.records.length,0);
  assert.equal((await send(body)).status,202);
  assert.equal((await t.waitForIdleRuntime()).lastRun?.status,'completed');
  assert.equal((await send(body)).status,200);
  assert.equal((await send({...body,requestId:randomUUID()})).status,409);
  const calls=t.fake.records.flatMap(r=>r.rpcs.filter(p=>p.method==='session/prompt'));
  assert.equal(calls.length,1);
  const [text,photo,file]=calls[0].params.prompt;
  assert.ok(text.text.includes(body.text));
  assert.deepEqual(photo,{type:'image',mimeType:'image/jpeg',data:bytes.toString('base64')});
  assert.ok(file.text.includes(doc.id));
  const history=(await t.req('GET',path+'/history')).json;
  assert.deepEqual(history.items.find((e:any)=>e.kind==='bob.user').data.attachments,[image,doc]);
  assert.ok(!JSON.stringify(history).includes(photo.data));assert.equal(t.faux.state.callCount,0);
 }finally{await t.close();}
});

test('buildRuntimeHandoff captures tool steps, respects pi.reset boundaries, and preserves latest turns',()=>{
 const handoff=buildRuntimeHandoff([
  {id:1 as any,conversationId:1 as any,kind:'bob.user',data:{text:'Pre-reset secret topic'},model:[{role:'user',content:'Pre-reset secret topic',timestamp:1}],createdAt:1} as any,
  {id:2 as any,conversationId:1 as any,kind:'pi.reset',head:'self',model:[{role:'user',content:'reset',timestamp:2}],createdAt:2} as any,
  {id:3 as any,conversationId:1 as any,kind:'bob.user',data:{text:'Run tests and inspect src/foo.ts'},model:[{role:'user',content:'Run tests and inspect src/foo.ts',timestamp:3}],createdAt:3} as any,
  {
   id:4 as any,
   conversationId:1 as any,
   kind:'pi.assistant',
   model:[
    {
     role:'assistant',
     stopReason:'toolUse',
     content:[
      {type:'toolCall',id:'tc-1',name:'bash',arguments:{command:'npm test -- --token sk-ant-secret12345678901234567890'}},
      {type:'text',text:'Running tests now.'},
     ],
     timestamp:4,
    },
    {role:'toolResult',toolCallId:'tc-1',toolName:'bash',isError:false,content:'ok',timestamp:5},
   ],
   createdAt:4,
  } as any,
 ]);
 assert.ok(handoff);
 assert.ok(!handoff.includes('Pre-reset secret topic'));
 assert.ok(handoff.includes('A new chat started.'));
 assert.ok(handoff.includes('--- captured work steps ---'));
 assert.ok(handoff.includes('$ npm test'));
 assert.ok(!handoff.includes('sk-ant-secret12345678901234567890'));
});

test('POST /v1/chats/:id/reset inserts inline pi.reset, retires external sessions, and POST /compact admits compaction',async()=>{
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true}}};
  if(method==='session/new')return {sessionId:'sess-before-reset'};
  if(method==='session/prompt'){
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'tool_call',title:'read src/index.ts',status:'completed'}}});
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Done.'}}}});
   return {stopReason:'end_turn'};
  }
  throw Error('Unexpected '+method);
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Check index',mode:'followUp'})).status,202);
  assert.equal((await t.waitForIdleRuntime()).lastRun?.status,'completed');

  // Verify external runtime session was cached before reset.
  const beforeReset=await t.runtime.harness.snapshot(ChatRuntime,t.chatId,ctx);
  assert.equal(beforeReset?.sessions.omp?.sessionId,'sess-before-reset');

  // Reset clears context inline and retires cached external sessions.
  const resetRes=await t.req('POST',path+'/reset',{});
  assert.equal(resetRes.status,200);
  assert.equal(resetRes.json.reset,true);
  const afterReset=await t.runtime.harness.snapshot(ChatRuntime,t.chatId,ctx);
  assert.deepEqual(afterReset?.sessions,{});
  const chat=await t.runtime.harness.conversation(t.chatId,ctx);
  const activeContext=await chat!.context(ctx);
  assert.equal(activeContext.entries.length,1);
  assert.equal(activeContext.entries[0]!.kind,'pi.reset');

  // Consecutive reset is idempotent (no duplicate divider).
  assert.equal((await t.req('POST',path+'/reset',{})).status,200);
  const afterSecond=(await chat!.context(ctx)).entries;
  assert.equal(afterSecond.length,1);

  // Pi compact still admits a Pi task. ACP-selected compact is covered separately.
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'pi'})).status,200);
  const compactRes=await t.req('POST',path+'/compact',{});
  assert.equal(compactRes.status,202);
  assert.equal(compactRes.json.ok,true);
  assert.ok(compactRes.json.taskId);
 }finally{
  await t.close();
 }
});

test('stale pi.live.compactionFailure clears on reset, external runtime switch/turn, and new Pi turn',async()=>{
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{}};
  if(method==='session/new')return {sessionId:'sess-clear'};
  if(method==='session/prompt'){
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Clean.'}}}});
   return {stopReason:'end_turn'};
  }
  throw Error('Unexpected '+method);
 });
 try{
  const path=`/chats/${t.chatId}`;
  const chat=(await t.runtime.harness.conversation(t.chatId,ctx))!;
  const seedFailure=async(withRunFailure=false)=>{
   await chat.commit(async tx=>{
    const live=await tx.doc(LiveDoc,t.chatId);
    live.compactionFailure={taskId:99 as never,trigger:'auto',error:'old compaction error'};
    if(withRunFailure)live.runFailure={taskId:98 as never,first:1 as never,inputs:[],reason:'model_error',detail:'old run error'};
   },ctx);
   assert.ok((await t.runtime.harness.snapshot(LiveDoc,t.chatId,ctx))?.compactionFailure);
  };

  // 1. /reset clears both compactionFailure and runFailure.
  await seedFailure(true);
  assert.equal((await t.req('POST',path+'/reset',{})).status,200);
  const afterReset=await t.runtime.harness.snapshot(LiveDoc,t.chatId,ctx);
  assert.equal(afterReset?.compactionFailure,undefined);
  assert.equal(afterReset?.runFailure,undefined);

  // 2. Switching away from Pi clears compactionFailure.
  await seedFailure();
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy'})).status,200);
  assert.equal((await t.runtime.harness.snapshot(LiveDoc,t.chatId,ctx))?.compactionFailure,undefined);

  // 3. Starting an external runtime turn clears compactionFailure.
  await seedFailure();
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Hello AGY',mode:'followUp'})).status,202);
  assert.equal((await t.waitForIdleRuntime()).lastRun?.status,'completed');
  assert.equal((await t.runtime.harness.snapshot(LiveDoc,t.chatId,ctx))?.compactionFailure,undefined);

  // 4. Sending a new Pi turn clears compactionFailure.
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'pi'})).status,200);
  t.faux.setResponses([fauxAssistantMessage('Hello Pi')]);
  await seedFailure();
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Hello Pi',mode:'followUp'})).status,202);
  assert.equal((await t.runtime.harness.snapshot(LiveDoc,t.chatId,ctx))?.compactionFailure,undefined);
 }finally{
  await t.close();
 }
});

test('OMP loads with a new chat token and AGY recovers from a dropped mailbox on resume',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 let sessionCounter=0;
 const s=await setupServer(async({runtime,method,params,receive,record})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:runtime==='omp'?{loadSession:true}:{sessionCapabilities:{resume:true}}};
  if(method==='session/new')return {sessionId:`${runtime}-${++sessionCounter}`};
  if(method==='session/load'){
   assert.equal((await mailboxRpc(params.mcpServers,'tools/list')).status,200);
   return {sessionId:params.sessionId};
  }
  if(method==='session/resume'){
   t.mock.timers.tick(5001);
   return {sessionId:params.sessionId};
  }
  if(method==='session/prompt'){
   const attached=record.rpcs.findLast(r=>r.method==='session/new'||r.method==='session/load')!;
   assert.equal((await mailboxRpc(attached.params.mcpServers,'tools/list')).status,200);
   if(record.rpcs.some(r=>r.method==='session/resume')){
    assert.match(params.prompt[0].text,/\[Bob Conversation Handoff\][\s\S]*First agy turn/);
    const previous=record.rpcs.find(r=>r.method==='session/resume')!.params.mcpServers;
    assert.equal((await mailboxRpc(previous,'tools/list')).status,401);
   }
   const token=attached.params.mcpServers[0].headers[0].value.slice(7);
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{
    sessionUpdate:'agent_message_chunk',content:{type:'text',text:`Attached (${token})`},
   }}});
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected RPC: ${method}`);
 });
 try{
  const path=`/chats/${s.chatId}`;
  for(const runtime of ['omp','agy']){
   assert.equal((await s.req('PUT',path+'/runtime',{runtime})).status,200);
   for(const prefix of ['First','Second']){
    assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:`${prefix} ${runtime} turn`,mode:'followUp'})).status,202);
    const {lastRun}=await s.waitForIdleRuntime();
    assert.equal(lastRun?.status,'completed',lastRun?.error);
    assert.equal(lastRun?.output,'Attached ([REDACTED_TOKEN])');
    const record=s.fake.records.at(-1)!;
    const setup=record.rpcs.filter(r=>['session/new','session/load','session/resume'].includes(r.method));
    assert.deepEqual(setup.map(r=>r.method),prefix==='First'?['session/new']:runtime==='omp'?['session/load']:['session/resume','session/new']);
    assert.equal((await mailboxRpc(setup.at(-1)!.params.mcpServers,'tools/list')).status,401);
   }
  }
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} uses Bob shared skills and mailbox over ACP`,{timeout:10000},async()=>{
 let workerId:string;
 let sent:{messageId:string;deliveries:{conversationId:number}[]};
 const s=await setupServer(async({method,params,receive,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'agy-worker-test'};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const definitions=(await mailboxRpc(servers,'tools/list')).result.tools as {name:string;inputSchema:object}[];
   const piTools=(await s.chat.agent(ctx)).tools;
   assert.deepEqual(new Map(definitions.map(({name,inputSchema})=>[name,inputSchema])),new Map(piTools.map(({name,parameters})=>[name,parameters])));
   const call=async(name:string,args?:object)=>{
    const reply=await mailboxRpc(servers,'tools/call',{name,arguments:args});
    assert.equal(reply.status,200);
    return reply.result;
   };
   const skills=await call('skills_list',{});
   const saved=await call('skill_save',{name:'acp-fixture',description:'Fixture procedure',markdown:'# Fixture\n\nInspect the input.',enabled:true});
   assert.equal(saved.isError,false,saved.content[0].text);
   const original=await call('skill_view',{name:'acp-fixture'});
   assert.equal(original.isError,false,original.content[0].text);
   const revision=JSON.parse(original.content[0].text).revision;
   const updated=await call('skill_save',{name:'acp-fixture',description:'Fixture procedure',markdown:'# Fixture\n\nInspect and verify the input.',enabled:true,expectedRevision:revision});
   assert.equal(updated.isError,false,updated.content[0].text);
   assert.match((await call('skill_view',{name:'acp-fixture'})).content[0].text,/Inspect and verify/);
   assert.equal(skills.isError,false,skills.content[0].text);
   assert.equal((await call('skill_view',{})).isError,true);
   assert.equal((await call('not_a_bob_tool',{})).isError,true);
   const listed=await call('list_agents');
   assert.equal(listed.isError,false);
   assert.equal(JSON.parse(listed.content[0].text).agents.find((agent:{agentId:string})=>agent.agentId===workerId)?.name,'Worker');
   const wrongField=await call('send_agent_message',{agentId:workerId,text:'Do not deliver'});
   assert.equal(wrongField.isError,true);
   assert.match(wrongField.content[0].text,/"recipientAgentIds":\["<agentId from list_agents>"\]/);
   const spoofed=await call('send_agent_message',{recipientAgentIds:[workerId],text:'Do not deliver',senderConversationId:123});
   assert.equal(spoofed.isError,true);
   const reply=await call('send_agent_message',{recipientAgentIds:[workerId],text:'Inspect the fixture'});
   assert.equal(reply.isError,false,reply.content[0].text);
   sent=JSON.parse(reply.content[0].text);
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Sent to Worker.'}}}});
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected RPC: ${method}`);
 },['Worker inspected the fixture.','Worker reply received.']);
 try{
  s.state.set('model',{provider:'faux',modelId:'faux-1'});
  const worker=await s.req('POST','/agent-profiles',{name:'Worker',purpose:'Inspect fixtures',instructions:'Report findings',wisp:{variant:'classic',palette:'sage'}});
  assert.equal(worker.status,201);
  workerId=worker.json.profile.id;
  const path=`/chats/${s.chatId}`;
  assert.equal((await s.req('PUT',path+'/runtime',{runtime})).status,200);
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Send a message to Worker',mode:'followUp'})).status,202);
  const finished=(await s.waitForIdleRuntime()).lastRun;
  assert.equal(finished?.status,'completed',finished?.error);
  const workerChat=(await s.runtime.harness.conversation(sent!.deliveries[0].conversationId,ctx))!;
  await workerChat.waitForIdle(ctx);
  const workerEntries=(await workerChat.entries({order:'descending'},12,undefined,ctx)).items;
  assert.ok(workerEntries.some(entry=>entry.kind==='bob.agent-exchange'&&(entry.data as AgentExchangeEntryData).senderConversationId===s.chatId));
  const deadline=Date.now()+3000;
  for(;;){
   const awaiting=(await s.req('GET',path+'/awaiting-replies')).json.rows;
   assert.equal(awaiting.length,1);
   assert.equal(awaiting[0].agentKey,workerId);
   if(awaiting[0].state==='replied')break;
   assert.ok(Date.now()<deadline,JSON.stringify(awaiting));
   // The Durable watcher settles on its own scheduler, outside the ACP turn.
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  await s.chat.waitForIdle(ctx);
  const exchanges=(await s.chat.entries({order:'descending'},12,undefined,ctx)).items.filter(entry=>entry.kind==='bob.agent-exchange').map(entry=>entry.data as AgentExchangeEntryData);
  assert.equal(exchanges.filter(exchange=>exchange.direction==='outgoing').length,1);
  assert.ok(exchanges.some(exchange=>exchange.replyToMessageId===sent!.messageId&&exchange.preview==='Worker inspected the fixture.'));
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} dispatches saved Agents only on owner approval and returns their result to the owning chat`,{timeout:10000},async()=>{
 const answer='The specialist found the fixture.';
 const dispatchMessage='Inspect the isolated fixture.';
 let profile:{id:string;name:string;purpose:string;instructions:string};
 let approvedServers:LocalMcpSession['servers']|undefined;
 const s=await setupServer(async({method,params,receive,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:`${runtime}-saved-agent`};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const approved=!approvedServers;
   const catalogue={name:'agent_catalogue',arguments:{}};
   const dispatch={name:'agent_dispatch',arguments:{profileId:profile.id,message:dispatchMessage}};
   if(approved){
    approvedServers=servers;
    assert.equal((await mailboxRpc(servers,'tools/call',catalogue,false)).status,401);
    const listed=(await mailboxRpc(servers,'tools/call',catalogue)).result;
    assert.equal(listed.isError,false,listed.content[0].text);
    const {id,name,purpose}=profile;
    assert.deepEqual(JSON.parse(listed.content[0].text),[{id,name,purpose}]);
    const started=(await mailboxRpc(servers,'tools/call',dispatch)).result;
    assert.equal(started.isError,false,started.content[0].text);
    assert.ok(started.content.some((block:{text?:string})=>block.text?.includes(answer)),'ACP did not receive the genuine child answer');
   }else{
    assert.equal((await mailboxRpc(approvedServers!,'tools/call',dispatch)).status,401,'Closed run token was reusable');
    const denied=(await mailboxRpc(servers,'tools/call',dispatch)).result;
    assert.equal(denied.isError,true,denied.content[0].text);
   }
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:approved?'Child finished.':'Dispatch not approved.'}}}});
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected RPC: ${method}`);
 },[answer]);
 try{
  s.state.set('model',{provider:'faux',modelId:'faux-1'});
  const saved=await s.req('POST','/agent-profiles',{name:'Specialist',purpose:'Inspect test fixtures',instructions:'Private specialist instructions.',wisp:{variant:'classic',palette:'sage'}});
  assert.equal(saved.status,201);
  profile=saved.json.profile;
  const other=await s.req('POST','/chats',{title:'Unrelated chat',model:{provider:'faux',modelId:'faux-1'}});
  assert.equal(other.status,201);
  const otherChat=(await s.runtime.harness.conversation(other.json.id,ctx))!;
  const path=`/chats/${s.chatId}`;
  assert.equal((await s.req('PUT',path+'/runtime',{runtime})).status,200);
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Delegate this inspection',mode:'followUp',allowSubagents:true})).status,202);
  const finished=(await s.waitForIdleRuntime()).lastRun;
  assert.equal(finished?.status,'completed',finished?.error);

  const ledger=await s.runtime.harness.snapshot(AgentRunLedger,s.chat.id,ctx);
  const edges=Object.values(ledger?.root?.edges??{});
  assert.equal(edges.length,1);
  const [edge]=edges;
  assert.equal(edge.status,'settled');
  assert.equal(edge.parent,s.chat.id);
  assert.equal(edge.profile,profile.id);
  assert.ok(edge.child&&edge.reporter);
  assert.notEqual(edge.child,s.chat.id);
  assert.notEqual(edge.child,otherChat.id);
  const reportId=`agent-run-report:${edge.reporter}`;
  const report=await s.runtime.harness.commit(async tx=>{
   assert.equal(await tx.submissionByRequest(otherChat.id,reportId),undefined);
   const receipt=await tx.submissionByRequest(s.chat.id,reportId);
   assert.equal(receipt?.type,'write','The external parent must not receive a Pi-generating input');
   assert.equal(receipt.status,'done');
   return tx.entry(receipt.entry);
  },ctx);
  assert.equal(report?.kind,'bob.agent-run-report');
  assert.equal(report?.conversationId,s.chat.id);
  assert.equal(report?.byTaskId,edge.reporter);
  assert.equal((report?.data as {text:string}).text,answer);
  const parentEntries=(await s.chat.entries({order:'descending'},30,undefined,ctx)).items;
  assert.ok(!JSON.stringify(parentEntries).includes(profile.purpose),'The plaintext catalogue was persisted in the parent transcript');
  assert.ok(!(await otherChat.entries({order:'descending'},10,undefined,ctx)).items.some(entry=>entry.kind==='bob.agent-run-report'));

  // Omitting approval on a newer authenticated input must not inherit the previous grant.
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Try another dispatch',mode:'followUp'})).status,202);
  const denied=(await s.waitForIdleRuntime()).lastRun;
  assert.equal(denied?.status,'completed',denied?.error);
  await s.chat.waitForIdle(ctx);
  assert.equal(s.faux.state.callCount,1,'Only the approved saved Agent should have generated with Pi');
  const reports=(await s.chat.entries({order:'descending'},30,undefined,ctx)).items.filter(entry=>entry.kind==='bob.agent-run-report');
  assert.deepEqual(reports.map(entry=>entry.id),[report?.id]);
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} rejects ownerless admission, forged native scope, changed pairing and stale catalogue handoff`,{timeout:10000},async()=>{
 const {AcpAuthority,proveAcpTool,readAcpOwnerReceipt}=await import('../src/acp-authority.js');
 const {hash}=await import('../src/state.js');
 let checked=false;
 const s=await setupServer(async({method,params,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:`${runtime}-authority`};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   // Inert disabled-phone paths still require the exact ACP native task and
   // bind to this authenticated device, without contacting any phone.
   for(const call of [{name:'phone',arguments:{action:'capabilities'}},{name:'phone_location',arguments:{purpose:'Fixture availability only'}}]){
    const result=(await mailboxRpc(servers,'tools/call',call)).result;
    assert.equal(result.isError,false,result.content[0]?.text);
    assert.equal(JSON.parse(result.content[0].text).status,'unavailable');
   }
   const proof=await s.chat.commit(async tx=>{ 
    const doc=await tx.doc(AcpAuthority,s.chat.id),receipt=doc.receipt!;
    assert.ok(await readAcpOwnerReceipt(tx,s.chat.id,receipt.requestId));
    const fake=999999 as import('@earendil-works/pi-durable').TaskId;
    // Even a forged matching Durable slot is not a host-issued call.
    doc.calls[String(fake)]={runId:receipt.runId,name:'agent_catalogue',callId:'forged',assistant:1 as any};
    await assert.rejects(proveAcpTool(tx,s.chat.id,fake,'agent_catalogue'),/authority expired/);
    delete doc.calls[String(fake)];
    return {...receipt};
   },ctx);
   const fence=s.runtime.catalogueHandoffFence;
   const ref=fence.sealAcp(s.chat.id,123 as any,proof,[]);
   assert.throws(()=>fence.revealAcp(ref,s.chat.id,124 as any,proof),/handoff denied/);
   const late=fence.sealAcp(s.chat.id,123 as any,proof,[]);
   const old=s.state.db.prepare('SELECT hash FROM devices WHERE id=?').get(s.device.deviceId)!.hash;
   s.state.db.prepare('UPDATE devices SET hash=? WHERE id=?').run(hash('fixture-replacement'),s.device.deviceId);
   try{
    assert.equal(await s.chat.commit(tx=>readAcpOwnerReceipt(tx,s.chat.id,proof.requestId),ctx),null);
    assert.throws(()=>fence.revealAcp(late,s.chat.id,123 as any,proof),/handoff denied/);
    const result=(await mailboxRpc(servers,'tools/call',{name:'agent_catalogue',arguments:{}})).result;
    assert.equal(result.isError,true);
   }finally{s.state.db.prepare('UPDATE devices SET hash=? WHERE id=?').run(old,s.device.deviceId);}
   checked=true;
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected RPC ${method}`);
 });
 try{
  const path=`/chats/${s.chatId}`;
  assert.equal((await s.req('PUT',path+'/runtime',{runtime})).status,200);
  await assert.rejects(s.runtime.chatRuntime.submitTurn(s.chat,{runtime,text:'No admission',requestId:`device:${s.device.deviceId}:forged`,clientRequestId:'forged',deviceId:s.device.deviceId}),/Authenticated owner admission required/);
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Read catalogue',mode:'followUp'})).status,202);
  const done=await s.waitForIdleRuntime();
  assert.equal(done.lastRun?.status,'completed',done.lastRun?.error);
  assert.equal(checked,true);
  assert.equal(s.faux.state.callCount,0);
  assert.equal((await s.runtime.harness.snapshot(AcpAuthority,s.chat.id,ctx))?.active,undefined);
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} managed utility shares owner budget and preserves exact permission denial on inert transport`,{timeout:12000},async()=>{
 let prompts=0;
 const fixture=new URL('./fixtures/managed-agy-agent.mjs',import.meta.url).pathname;
 const s=await setupServer(async({method,params,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:`${runtime}-managed`};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const pending=mailboxRpc(servers,'tools/call',{name:'managed_agy',arguments:{prompt:'work',role:'worker'}});
   let permission:any;
   for(let i=0;i<200;i++){
    const view=await s.runtime.managedAgy.view(s.chat,s.device.deviceId);
    permission=view.runs.at(-1);
    if(permission?.approval?.kind==='permission')break;
    await new Promise(resolve=>setTimeout(resolve,20));
   }
   assert.equal(permission?.approval?.kind,'permission');
   const denied=await s.req('POST',`/chats/${s.chatId}/managed-agy`,{runId:permission.id,approvalId:permission.approval.id,action:'choose',optionId:'deny'});
   assert.equal(denied.status,200);
   const result=(await pending).result;
   assert.equal(result.isError,false,result.content[0]?.text);
   prompts++;
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected RPC ${method}`);
 },[],{agyTransport:(cwd,receive,onDeath)=>new AcpStdio(cwd,receive,onDeath,process.execPath,[fixture])});
 try{
  const path=`/chats/${s.chatId}`;
  assert.equal((await s.req('PUT',path+'/runtime',{runtime})).status,200);
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Run isolated managed fixture',mode:'followUp',allowSubagents:true})).status,202);
  const done=await s.waitForIdleRuntime();
  assert.equal(done.lastRun?.status,'completed',done.lastRun?.error);
  assert.equal(prompts,1);
  assert.equal(s.faux.state.callCount,0);
  const {DelegationBudget}=await import('../src/delegation-budget.js');
  const budget=await s.runtime.harness.snapshot(DelegationBudget,s.chat.id,ctx);
  assert.deepEqual(Object.values(budget?.external??{}).map(x=>x.active),[false]);
  const {existsSync}=await import('node:fs');
  assert.equal(existsSync(join(s.dir,'approved.txt')),false,'Denied synthetic permission had effects');
 }finally{await s.close();}
});

for(const mutation of ['runtime','revoked','trashed'] as const)test(`runtime discovery cannot commit a stale selection after ${mutation}`,{timeout:8000},async()=>{
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
 const s=await setupServer(async({method})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new'){entered.resolve();await release.promise;return {sessionId:'probe',models:{currentModelId:'fixture',availableModels:[{modelId:'fixture',name:'Fixture'}]}};}
  throw Error(`Unexpected ${method}`);
 });
 try{
  const pending=s.req('PUT',`/chats/${s.chatId}/runtime`,{runtime:'omp',modelId:'fixture'});
  await entered.promise;
  if(mutation==='runtime')assert.equal((await s.req('PUT',`/chats/${s.chatId}/runtime`,{runtime:'agy'})).status,200);
  if(mutation==='revoked')s.state.revoke(s.device.deviceId);
  if(mutation==='trashed'){const {SessionUI}=await import('../src/session-controls.js');await s.chat.commit(async tx=>{(await tx.doc(SessionUI,s.chat.id)).trashed=true;},ctx);}
  release.resolve();
  assert.equal((await pending).status,mutation==='runtime'?409:mutation==='revoked'?401:403);
  const doc=await s.runtime.harness.snapshot(ChatRuntime,s.chat.id,ctx);
  assert.equal(doc?.runtime??'pi',mutation==='runtime'?'agy':'pi');
  assert.equal(doc?.models?.omp,undefined);
 }finally{release.resolve();await s.close();}
});

for(const runtime of ['agy','omp'] as const)for(const mutation of ['revoked','pairing'] as const)test(`${runtime} mailbox rejects ${mutation} and late list result without leaking roster`,{timeout:8000},async()=>{
 let checked=false;
 const s=await setupServer(async({method,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'mailbox-auth'};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const inspect=s.runtime.harness.inspect.bind(s.runtime.harness);
   s.runtime.harness.inspect=async(...args:Parameters<typeof inspect>)=>{
    const value=await inspect(...args);
    if(mutation==='revoked')s.state.revoke(s.device.deviceId);
    else{const {hash}=await import('../src/state.js');s.state.db.prepare('UPDATE devices SET hash=? WHERE id=?').run(hash('inert-replacement-pairing'),s.device.deviceId);}
    return value;
   };
   try{
    const late=(await mailboxRpc(servers,'tools/call',{name:'list_agents',arguments:{}})).result;
    assert.equal(late.isError,true);
    assert.doesNotMatch(JSON.stringify(late),/Default agent|\"agents\"/);
    const denied=(await mailboxRpc(servers,'tools/call',{name:'send_agent_message',arguments:{recipientAgentIds:['not-an-agent'],text:'Must not send'}})).result;
    assert.equal(denied.isError,true);
    assert.match(denied.content[0].text,/authorization|authority|pairing/i);
    assert.equal((await mailboxRpc(servers,'tools/list')).result,undefined);
    checked=true;
   }finally{s.runtime.harness.inspect=inspect;}
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected ${method}`);
 });
 try{
  const path=`/chats/${s.chatId}`;
  assert.equal((await s.req('PUT',path+'/runtime',{runtime})).status,200);
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Mailbox fixture',mode:'followUp'})).status,202);
  await s.waitForIdleRuntime();assert.equal(checked,true);
  const {AgentMailbox}=await import('../src/agent-mailbox.js');
  assert.deepEqual((await s.runtime.harness.snapshot(AgentMailbox,s.runtime.library.id,ctx))?.messages??{},{});
  assert.equal(s.faux.state.callCount,0);
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} saved child catalogue uses ACP owner witness and only hydrates at Pi handoff`,{timeout:10000},async()=>{
 let profileId='',seen='';
 const s=await setupServer(async({method,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'owned-catalogue'};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const result=(await mailboxRpc(servers,'tools/call',{name:'agent_dispatch',arguments:{profileId,message:'Inspect catalogue fixture'}})).result;
   assert.equal(result.isError,false,result.content[0]?.text);
   assert.match(result.content[0].text,/Child catalogue complete/);
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected ${method}`);
 });
 try{
  s.state.set('model',{provider:'faux',modelId:'faux-1'});
  const saved=await s.req('POST','/agent-profiles',{name:'Witness Specialist',purpose:'ACP_WITNESS_CATALOGUE',instructions:'Private fixture instructions',wisp:{variant:'classic',palette:'sage'}});profileId=saved.json.profile.id;
  s.faux.setResponses([fauxAssistantMessage([fauxToolCall('agent_catalogue',{})],{stopReason:'toolUse'}),request=>{seen=JSON.stringify(request.messages.filter(m=>m.role==='toolResult'));return fauxAssistantMessage('Child catalogue complete');}]);
  const path=`/chats/${s.chatId}`;
  await s.req('PUT',path+'/runtime',{runtime});
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Delegate catalogue fixture',mode:'followUp',allowSubagents:true})).status,202);
  const done=await s.waitForIdleRuntime();assert.equal(done.lastRun?.status,'completed',done.lastRun?.error);
  assert.match(seen,/ACP_WITNESS_CATALOGUE/);assert.doesNotMatch(seen,/Private fixture instructions/);
  const ledger=await s.runtime.harness.snapshot(AgentRunLedger,s.chat.id,ctx),childId=Object.values(ledger!.root!.edges)[0].child!;
  const child=(await s.runtime.harness.conversation(childId,ctx))!;
  assert.doesNotMatch(JSON.stringify((await child.entries({},100,undefined,ctx)).items.filter(e=>e.kind==='pi.tool-result')),/ACP_WITNESS_CATALOGUE|Private fixture instructions/);
  const {OwnerInputReceipts}=await import('../src/owner-input-proof.js');
  assert.deepEqual((await s.runtime.harness.snapshot(OwnerInputReceipts,s.chat.id,ctx))?.items??[],[]);
  assert.equal(s.faux.state.callCount,2);
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} native nested utilities prove ancestry and keep nested catalogue opaque`,{timeout:10000},async()=>{
 let checked=false,nestedChecks=0,nestedTask:any;
 const s=await setupServer(async({method,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'nested-utilities'};
  if(method==='session/prompt'){
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const result=(await mailboxRpc(servers,'tools/call',{name:'codemode',arguments:{code:"text(await tools.scope_probe({}));const location=await tools.phone_location({purpose:'Inert nested availability'});text(location);text(await tools.agent_catalogue({}));"}})).result;
   assert.equal(result.isError,false,result.content[0]?.text);
   assert.match(JSON.stringify(result),/unavailable/);
   assert.match(JSON.stringify(result),/bob\.catalogue\.ref\.v1\./);
   assert.doesNotMatch(JSON.stringify(result),/NESTED_PRIVATE_PURPOSE/);
   // A model-only tool remains unavailable to scripts by native caller policy.
   const restricted=(await mailboxRpc(servers,'tools/call',{name:'codemode',arguments:{code:"text(await tools.codemode({code:'text(1)'}));"}})).result;
   assert.match(JSON.stringify(restricted),/not available|not a function|not found|does not exist|unknown|undefined|unavailable/i);
   checked=true;
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected ${method}`);
 });
 try{
  const {defineExtension,defineTool,configure,NestedCallDoc,LiveDoc}=await import('@earendil-works/pi-durable');
  const schema=await import('@earendil-works/pi-schema');
  const probe=defineTool({name:'scope_probe',description:'Inert scope regression',callers:['tools'],parameters:schema.obj({}),execute:async(_args,api,c)=>{
   nestedTask=api.taskId;
   await api.commit(async tx=>{
    const proof=await proveAcpTool(tx,api.conversationId,api.taskId,'scope_probe');assert.equal(proof?.nested,true);
    const task=await tx.task(api.taskId),input=task!.input as {parent:any;key:string};
    const member=await tx.doc(NestedCallDoc,input.parent,input.key,null),saved=member.taskId;
    member.taskId=999999 as any;
    await assert.rejects(proveAcpTool(tx,api.conversationId,api.taskId,'scope_probe'),/native call denied/);member.taskId=saved;
    const live=await tx.doc(LiveDoc,api.conversationId),slot=live.nestedTools!.find(t=>t.taskId===api.taskId)!;
    const parent=slot.parentCallId;slot.parentCallId='forged';
    await assert.rejects(proveAcpTool(tx,api.conversationId,api.taskId,'scope_probe'),/native call denied/);slot.parentCallId=parent;
    const scope=await tx.doc(AcpAuthority,api.conversationId),active=scope.active;delete scope.active;
    await assert.rejects(proveAcpTool(tx,api.conversationId,api.taskId,'scope_probe'),/authority expired/);scope.active=active;
    nestedChecks++;
   },c);
   return {output:[{type:'text' as const,text:'scope verified'}]};
  }});
  const fixture=defineExtension({name:'fixture.acp-nested',tools:[probe]});s.runtime.registry.install(fixture);
  const effective=await s.chat.agent(ctx);
  await s.chat.commit(tx=>configure(tx,s.chat.id,{extensions:[...effective.extensions,fixture],tools:[...new Map([...effective.tools,...effective.callable,...effective.deferred,probe].map(t=>[t.name,t])).values()]}),ctx);
  await s.req('POST','/agent-profiles',{name:'Nested Specialist',purpose:'NESTED_PRIVATE_PURPOSE',instructions:'fixture',wisp:{variant:'classic',palette:'sage'}});
  const path=`/chats/${s.chatId}`;await s.req('PUT',path+'/runtime',{runtime});
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Nested utility fixture',mode:'followUp'})).status,202);
  const done=await s.waitForIdleRuntime();assert.equal(done.lastRun?.status,'completed',done.lastRun?.error);assert.equal(checked,true);assert.equal(nestedChecks,1);
  await assert.rejects(s.chat.commit(tx=>proveAcpTool(tx,s.chat.id,nestedTask,'scope_probe'),ctx),/authority expired/);
  const entries=JSON.stringify(await s.chat.entries({},100,undefined,ctx));assert.doesNotMatch(entries,/NESTED_PRIVATE_PURPOSE/);
  assert.equal(s.faux.state.callCount,0);
 }finally{await s.close();}
});

for(const runtime of ['agy','omp'] as const)test(`${runtime} accepts only exact Bob ACP question answer as new owner write`,{timeout:10000},async()=>{
 let turns=0;
 const s=await setupServer(async({method,record})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'question-fixture'};
  if(method==='session/prompt'){
   if(++turns===1){
    const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
    const result=(await mailboxRpc(servers,'tools/call',{name:'ask_user',arguments:{question:'Which fixture?',options:['A','B']}})).result;
    assert.equal(result.isError,false,result.content[0]?.text);
   }
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected ${method}`);
 });
 try{
  const path=`/chats/${s.chatId}`;await s.req('PUT',path+'/runtime',{runtime});
  await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Ask a fixture question',mode:'followUp'});
  assert.equal((await s.waitForIdleRuntime()).lastRun?.status,'completed');
  const {Questions}=await import('../src/documents.js');
  const pending=(await s.runtime.harness.snapshot(Questions,s.chat.id,ctx))!.pending!;
  assert.equal(pending.text,'Which fixture?');
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'B',questionId:'wrong',mode:'followUp'})).status,409);
  const requestId=randomUUID();
  const accepted=await s.req('POST',path+'/messages',{requestId,text:'B',questionId:pending.id,mode:'followUp'});
  assert.equal(accepted.status,202,JSON.stringify(accepted.json));assert.equal(accepted.json.type,'write');
  assert.equal((await s.waitForIdleRuntime()).lastRun?.status,'completed');
  assert.equal((await s.runtime.harness.snapshot(Questions,s.chat.id,ctx))?.pending,undefined);
  const duplicate=await s.req('POST',path+'/messages',{requestId,text:'B',questionId:pending.id,mode:'followUp'});assert.equal(duplicate.status,200);
  assert.equal(turns,2);assert.equal(s.faux.state.callCount,0);
  await s.req('PUT',path+'/runtime',{runtime:'pi'});
  s.faux.setResponses([fauxAssistantMessage([fauxToolCall('ask_user',{question:'Genuine Pi question',options:['Yes','No']})],{stopReason:'toolUse'}),fauxAssistantMessage('Pi is waiting for owner')]);
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Ask in Pi',mode:'followUp'})).status,202);
  await s.chat.waitForIdle(ctx);
  const piQuestion=(await s.runtime.harness.snapshot(Questions,s.chat.id,ctx))!.pending!;assert.equal(piQuestion.text,'Genuine Pi question');
  await s.req('PUT',path+'/runtime',{runtime});
  const calls=s.faux.state.callCount;
  assert.equal((await s.req('POST',path+'/messages',{requestId:randomUUID(),text:'Do not resume Pi',questionId:piQuestion.id,mode:'followUp'})).status,409);
  assert.equal((await s.runtime.harness.snapshot(Questions,s.chat.id,ctx))?.pending?.id,piQuestion.id);
  assert.equal(s.faux.state.callCount,calls);assert.equal(turns,2);
 }finally{await s.close();}
});

test('ACP usage_update keeps validated context counts for the current session and ignores malformed, foreign, and cost updates',{timeout:8000},async()=>{
 const seen=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
 let prompts=0;
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true},loadSession:true}};
  if(method==='session/new')return {sessionId:'ctx-session'};
  if(method==='session/resume'||method==='session/load')return {sessionId:params.sessionId};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  prompts++;
  const send=(update:object,sessionId=params.sessionId)=>receive({jsonrpc:'2.0',method:'session/update',params:{sessionId,update}});
  if(prompts===1){
   send({sessionUpdate:'usage_update',used:1200,size:200_000,cost:{amount:9,currency:'USD'}});
   send({sessionUpdate:'usage_update',used:1.5,size:200_000});
   send({sessionUpdate:'usage_update',used:-1,size:200_000});
   send({sessionUpdate:'usage_update',used:'1500',size:200_000});
   send({sessionUpdate:'usage_update',used:50,size:0});
   send({sessionUpdate:'usage_update',used:Number.MAX_SAFE_INTEGER+1,size:200_000});
   send({sessionUpdate:'usage_update',used:9_999,size:10_000},'other-session');
   send({sessionUpdate:'usage_update',cost:{amount:1,currency:'USD'}});
   send({sessionUpdate:'usage_update',used:1_500,size:200_000});
   seen.resolve();
   await release.promise;
  }
  send({sessionUpdate:'agent_message_chunk',content:{type:'text',text:prompts===1?'Noted.':'Next.'}});
  return {stopReason:'end_turn'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'How full is context?',mode:'followUp'})).status,202);
  await seen.promise;
  let active;
  for(let i=0;i<200&&!active?.context;i++){
   active=(await t.runtime.chatRuntime.view(t.chatId as any)).activeRun;
   if(!active?.context)await new Promise(r=>setTimeout(r,20));
  }
  assert.deepEqual(active?.context,{used:1500,size:200_000,sessionId:'ctx-session',runtime:'omp'});
  assert.equal(JSON.stringify(active).includes('USD'),false);
  assert.equal(JSON.stringify(active).includes('9999'),false);
  release.resolve();
  const done=await t.waitForIdleRuntime();
  assert.equal(done.lastRun?.status,'completed');
  assert.deepEqual(done.lastRun?.context,{used:1500,size:200_000,sessionId:'ctx-session',runtime:'omp'});
  const entry=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant');
  assert.deepEqual((entry?.data as {context?:unknown}).context,done.lastRun?.context);
  assert.equal(JSON.stringify((entry?.data as {context?:unknown}).context).includes('USD'),false);
  assert.equal(JSON.stringify((entry?.data as {context?:unknown}).context).includes('cost'),false);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'No new report',mode:'followUp'})).status,202);
  const next=await t.waitForIdleRuntime();
  assert.equal(next.lastRun?.status,'completed',next.lastRun?.error);
  assert.equal(next.lastRun?.context,undefined);
  const items=(await t.chat.entries({},20,undefined,ctx)).items.filter(e=>e.kind==='bob.runtime-assistant');
  assert.equal(items.length,2);
  const reported=items.filter(e=>(e.data as {context?:unknown}).context);
  const unreported=items.filter(e=>!(e.data as {context?:unknown}).context);
  assert.deepEqual(reported.map(e=>(e.data as {context?:unknown}).context),[{used:1500,size:200_000,sessionId:'ctx-session',runtime:'omp'}]);
  assert.equal(unreported.length,1);
 }finally{
  release.resolve();
  await t.close();
 }
});

test('cancel and restart keep the last observed context counts and do not invent missing ones',{timeout:8000},async()=>{
 const seen=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'cancel-session'};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'usage_update',used:40,size:80_000,cost:{amount:3,currency:'USD'}}}});
  seen.resolve();
  await release.promise;
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Partial before stop.'}}}});
  return {stopReason:'cancelled'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Stop after the report',mode:'followUp'})).status,202);
  await seen.promise;
  let active;
  for(let i=0;i<200&&!active?.context;i++){
   active=(await t.runtime.chatRuntime.view(t.chatId as any)).activeRun;
   if(!active?.context)await new Promise(r=>setTimeout(r,20));
  }
  assert.deepEqual(active?.context,{used:40,size:80_000,sessionId:'cancel-session',runtime:'agy'});
  assert.equal((await t.req('POST',path+'/stop',{scope:'root'})).status,200);
  release.resolve();
  const stopped=await t.waitForIdleRuntime();
  assert.equal(stopped.lastRun?.status,'cancelled');
  assert.deepEqual(stopped.lastRun?.context,{used:40,size:80_000,sessionId:'cancel-session',runtime:'agy'});
  const cancelledEntry=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant');
  assert.deepEqual((cancelledEntry?.data as {context?:unknown;status?:string}).context,stopped.lastRun?.context);
  assert.equal((cancelledEntry?.data as {status?:string}).status,'cancelled');
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))?.sessions.agy,undefined);

  await t.chat.commit(async tx=>{
   const doc=await tx.doc(ChatRuntime,t.chatId as any);
   doc.runtime='omp';
   doc.activeRun={
    id:randomUUID(),instance:'previous',runtime:'omp',requestId:'req-restart',clientRequestId:'client-restart',deviceId:t.device.deviceId,cwd:t.dir,
    status:'running',progress:'OMP thinking…',output:'',startedAt:Date.now()-1000,updatedAt:Date.now()-1000,
    context:{used:7,size:90,sessionId:'restart-session',runtime:'omp'},
   };
  },ctx);
  await t.runtime.chatRuntime.recover();
  const recovered=await t.runtime.chatRuntime.view(t.chatId as any);
  assert.equal(recovered.activeRun,undefined);
  assert.equal(recovered.lastRun?.status,'interrupted');
  assert.deepEqual(recovered.lastRun?.context,{used:7,size:90,sessionId:'restart-session',runtime:'omp'});
  const restarted=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant'&&(e.data as {status?:string}).status==='interrupted');
  assert.deepEqual((restarted?.data as {context?:unknown}).context,recovered.lastRun?.context);
  assert.match(JSON.stringify(restarted?.model),/no automatic replay/i);

  await t.chat.commit(async tx=>{
   const doc=await tx.doc(ChatRuntime,t.chatId as any);
   doc.activeRun={
    id:randomUUID(),instance:'previous',runtime:'omp',requestId:'req-unknown',clientRequestId:'client-unknown',deviceId:t.device.deviceId,cwd:t.dir,
    status:'running',progress:'OMP thinking…',output:'',startedAt:Date.now()-1000,updatedAt:Date.now()-1000,
   };
  },ctx);
  await t.runtime.chatRuntime.recover();
  const unknown=await t.runtime.chatRuntime.view(t.chatId as any);
  assert.equal(unknown.lastRun?.context,undefined);
  const blank=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant'&&(e.data as {requestId?:string;runId?:string}).runId===unknown.lastRun?.id);
  assert.equal((blank?.data as {context?:unknown}).context,undefined);
  assert.equal(t.fake.records.length,1);
 }finally{
  release.resolve();
  await t.close();
 }
});

test('max_tokens keeps partial text and the raw reason without a success watermark',{timeout:8000},async()=>{
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true}}};
  if(method==='session/new')return {sessionId:'limit-session'};
  if(method==='session/resume')return {sessionId:params.sessionId};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Hello partial'}}}});
  return {stopReason:'max_tokens'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Write a long answer',mode:'followUp'})).status,202);
  const done=await t.waitForIdleRuntime();
  assert.equal(done.lastRun?.status,'partial');
  assert.equal(done.lastRun?.stopReason,'max_tokens');
  assert.notEqual(done.lastRun?.progress,'Finished');
  const entry=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant');
  const data=entry?.data as {status?:string;stopReason?:string};
  assert.equal(data.status,'partial');
  assert.equal(data.stopReason,'max_tokens');
  const message=entry?.model?.find(m=>m.role==='assistant') as {stopReason?:string;rawStopReason?:string;content?:{text?:string}[]}|undefined;
  assert.equal(message?.content?.map(block=>block.text).join(''),'Hello partial');
  assert.notEqual(message?.stopReason,'stop');
  assert.equal(message?.rawStopReason,'max_tokens');
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))?.sessions.omp,undefined);
  assert.equal(t.fake.records[0].rpcs.filter(r=>r.method==='session/prompt').length,1);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Do not replay',mode:'followUp'})).status,202);
  const next=await t.waitForIdleRuntime();
  assert.equal(next.lastRun?.status,'partial');
  assert.equal(t.fake.records.filter(r=>r.rpcs.some(call=>call.method==='session/prompt')).length,2);
  assert.ok(t.fake.records[1].rpcs.some(r=>r.method==='session/new'));
  assert.equal(t.fake.records[1].rpcs.some(r=>r.method==='session/resume'),false);
 }finally{await t.close();}
});

test('max_turn_requests is partial, keeps the raw reason, and does not claim a completed answer',{timeout:8000},async()=>{
 const t=await setupServer(async({method,params})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'turn-limit'};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  assert.equal(params.sessionId,'turn-limit');
  return {stopReason:'max_turn_requests'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Keep going',mode:'followUp'})).status,202);
  const done=await t.waitForIdleRuntime();
  assert.equal(done.lastRun?.status,'partial');
  assert.equal(done.lastRun?.stopReason,'max_turn_requests');
  assert.notEqual(done.lastRun?.progress,'Finished');
  const entry=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant');
  const data=entry?.data as {status?:string;stopReason?:string};
  assert.equal(data.status,'partial');
  assert.equal(data.stopReason,'max_turn_requests');
  const message=entry?.model?.find(m=>m.role==='assistant') as {stopReason?:string;rawStopReason?:string;content?:{text?:string}[]}|undefined;
  assert.equal(message?.rawStopReason,'max_turn_requests');
  assert.notEqual(message?.stopReason,'stop');
  assert.doesNotMatch(JSON.stringify(message?.content??[]),/completed/i);
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))?.sessions.agy,undefined);
  assert.equal(t.fake.records[0].rpcs.filter(r=>r.method==='session/prompt').length,1);
 }finally{await t.close();}
});

test('refusal stays explicit, preserves any text, and is not a completed turn',{timeout:8000},async()=>{
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:'refusal-session'};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'I will not do that.'}}}});
  return {stopReason:'refusal'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Do the disallowed thing',mode:'followUp'})).status,202);
  const done=await t.waitForIdleRuntime();
  assert.equal(done.lastRun?.status,'refused');
  assert.equal(done.lastRun?.stopReason,'refusal');
  assert.match(done.lastRun?.progress??'',/refus/i);
  const entry=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant');
  const data=entry?.data as {status?:string;stopReason?:string};
  assert.equal(data.status,'refused');
  assert.equal(data.stopReason,'refusal');
  const message=entry?.model?.find(m=>m.role==='assistant') as {stopReason?:string;rawStopReason?:string;errorMessage?:string;content?:{text?:string}[]}|undefined;
  assert.equal(message?.content?.map(block=>block.text).join(''),'I will not do that.');
  assert.equal(message?.rawStopReason,'refusal');
  assert.notEqual(message?.stopReason,'stop');
  assert.match(`${message?.errorMessage??''} ${done.lastRun?.progress}`,/refus/i);
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))?.sessions.omp,undefined);
  assert.equal(t.fake.records[0].rpcs.filter(r=>r.method==='session/prompt').length,1);
 }finally{await t.close();}
});

test('ACP activity records new, resumed, or recovered-from-handoff without inventing why',{timeout:8000},async()=>{
 let resume=true;
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true}}};
  if(method==='session/new')return {sessionId:'origin-session'};
  if(method==='session/resume'){
   if(!resume)throw Error('session is gone');
   return {sessionId:params.sessionId};
  }
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Origin reply'}}}});
  return {stopReason:'end_turn'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'First',mode:'followUp'})).status,202);
  const first=await t.waitForIdleRuntime();
  assert.equal(first.lastRun?.status,'completed');
  assert.equal(first.lastRun?.sessionOrigin,'new');
  const firstPrompt=t.fake.records[0].rpcs.find(r=>r.method==='session/prompt')!.params.prompt[0].text as string;
  assert.equal(firstPrompt.includes('Conversation Handoff'),false);
  await t.chat.commit(async tx=>{
   await tx.appendEntry(t.chat.id,{kind:'bob.memory-status',data:{phase:'save-queued',text:'Hindsight — save queued'}});
   await tx.appendEntry(t.chat.id,{kind:'bob.memory-status',data:{phase:'recall',count:1}});
  },ctx);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Second',mode:'followUp'})).status,202);
  const second=await t.waitForIdleRuntime();
  assert.equal(second.lastRun?.sessionOrigin,'resumed');
  assert.ok(t.fake.records.at(-1)!.rpcs.some(r=>r.method==='session/resume'));
  const resumedPrompt=t.fake.records.at(-1)!.rpcs.find(r=>r.method==='session/prompt')!.params.prompt[0].text as string;
  assert.equal(resumedPrompt.includes('Conversation Handoff'),false);
  resume=false;
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Third',mode:'followUp'})).status,202);
  const third=await t.waitForIdleRuntime();
  assert.equal(third.lastRun?.status,'completed',third.lastRun?.error);
  assert.equal(third.lastRun?.sessionOrigin,'recovered-from-handoff');
  assert.ok(t.fake.records.at(-1)!.rpcs.some(r=>r.method==='session/resume'));
  const recoveredPrompt=t.fake.records.at(-1)!.rpcs.find(r=>r.method==='session/prompt')!.params.prompt[0].text as string;
  assert.match(recoveredPrompt,/User \[#\d+\]: First/);
  assert.equal(recoveredPrompt.includes('session is gone'),false);
  resume=true;
  await t.chat.commit(async tx=>{
   await tx.appendEntry(t.chat.id,{kind:'bob.user',data:{text:'Intervening chat message'},model:[{role:'user',content:'Intervening chat message',timestamp:Date.now()}]});
   await tx.appendEntry(t.chat.id,{kind:'bob.memory-status',data:{phase:'recall',count:1}});
  },ctx);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Fourth',mode:'followUp'})).status,202);
  const fourth=await t.waitForIdleRuntime();
  assert.equal(fourth.lastRun?.sessionOrigin,'recovered-from-handoff');
  const fourthRpcs=t.fake.records.at(-1)!.rpcs;
  assert.equal(fourthRpcs.some(r=>r.method==='session/resume'),false);
  assert.match(fourthRpcs.find(r=>r.method==='session/prompt')!.params.prompt[0].text,/User \[#\d+\]: Intervening chat message/);
  const origins=(await t.chat.entries({},20,undefined,ctx)).items.filter(e=>e.kind==='bob.runtime-assistant').map(e=>(e.data as {sessionOrigin?:string}).sessionOrigin);
  assert.deepEqual(origins,['recovered-from-handoff','recovered-from-handoff','resumed','new']);
  assert.equal(JSON.stringify(origins).includes('watermark'),false);
  assert.equal(JSON.stringify(third.lastRun).includes('session is gone'),false);
 }finally{await t.close();}
});

test('context counts stay bound to the verified model and are not reused after a model change',{timeout:15000},async()=>{
 const options=[{value:'luna',name:'Luna'},{value:'astra',name:'Astra'}];
 let current='luna';
 let prompts=0;
 const config=()=>[{id:'model',name:'Model',category:'model',type:'select',currentValue:current,options}];
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true}}};
  if(method==='session/new')return {sessionId:'model-session',configOptions:config()};
  if(method==='session/resume')return {sessionId:params.sessionId,configOptions:config()};
  if(method==='session/set_config_option'){current=params.value;return {configOptions:config()};}
  if(method==='session/close')return {};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  prompts++;
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'usage_update',used:prompts*10,size:1000,cost:{amount:1,currency:'USD'}}}});
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ok'}}}});
  return {stopReason:'end_turn'};
 });
 try{
  assert.equal((await t.req('GET','/runtimes/omp/models')).status,200);
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp',modelId:'luna'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'First model',mode:'followUp'})).status,202);
  const first=await t.waitForIdleRuntime();
  assert.deepEqual(first.lastRun?.context,{used:10,size:1000,sessionId:'model-session',runtime:'omp',modelId:'luna'});
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp',modelId:'astra'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Second model',mode:'followUp'})).status,202);
  const second=await t.waitForIdleRuntime();
  assert.equal(second.lastRun?.status,'completed',second.lastRun?.error);
  assert.deepEqual(second.lastRun?.context,{used:20,size:1000,sessionId:'model-session',runtime:'omp',modelId:'astra'});
  const stored=(await t.chat.entries({},20,undefined,ctx)).items.filter(e=>e.kind==='bob.runtime-assistant').map(e=>(e.data as {context?:{modelId?:string;used?:number}}).context);
  assert.deepEqual(stored.map(item=>[item?.modelId,item?.used]),[['astra',20],['luna',10]]);
  assert.equal(JSON.stringify(stored).includes('USD'),false);
 }finally{await t.close();}
});

test('/new, /compact, /learn, and /refine slash commands work on external runtimes (AGY and OMP)',{timeout:15000},async()=>{
 const prompts:string[]=[];
 const t=await setupServer(async({method,params,receive})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{promptCapabilities:{image:true}}};
  if(method==='session/new')return {sessionId:`sess-${prompts.length+1}`};
  if(method==='session/resume')return {sessionId:params.sessionId};
  if(method==='session/close')return {};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  const blocks=Array.isArray(params.prompt)?params.prompt:[];
  const text=blocks.filter((b:any)=>b?.type==='text'&&typeof b.text==='string').map((b:any)=>b.text).join('\n');
  prompts.push(text);
  receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ack'}}}});
  return {stopReason:'end_turn'};
 });
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy'})).status,200);

  // /learn expands to the structured learn prompt while keeping raw /learn in durable history.
  const learnRes=await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'/learn git bisect workflow',mode:'followUp'});
  assert.equal(learnRes.status,202);
  const afterLearn=await t.waitForIdleRuntime();
  assert.equal(afterLearn.lastRun?.status,'completed',afterLearn.lastRun?.error);
  assert.match(prompts[0]??'',/\[\/learn\] The user wants you to learn a reusable skill/);
  assert.match(prompts[0]??'',/git bisect workflow/);
  const userEntries=(await t.chat.entries({},20,undefined,ctx)).items.filter(e=>e.kind==='bob.user');
  assert.equal((userEntries[0]?.data as {text?:string})?.text,'/learn git bisect workflow');

  // /refine expands to the combined review prompt when no Pi model/auth is configured on the chat.
  const refineRes=await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'/refine focus on testing',mode:'followUp'});
  assert.equal(refineRes.status,202);
  const afterRefine=await t.waitForIdleRuntime();
  assert.equal(afterRefine.lastRun?.status,'completed',afterRefine.lastRun?.error);
  assert.match(prompts[1]??'',/focus on testing/);
  assert.match(prompts[1]??'',/memory|skill/i);

  // /compact on AGY schedules pendingAgyRotation and clears sessions.agy without calling AGY.
  const promptCountBeforeCompact=prompts.length;
  const compactAgy=await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'/compact',mode:'followUp'});
  assert.equal(compactAgy.status,200);
  assert.equal(prompts.length,promptCountBeforeCompact,'/compact does not invoke external inference');
  const afterCompactDoc=await t.app.runtime.harness.snapshot(ChatRuntime,t.chatId,ctx);
  assert.ok(afterCompactDoc?.pendingAgyRotation,'/compact schedules AGY rotation');
  assert.equal(afterCompactDoc?.sessions.agy,undefined,'/compact retires cached AGY session');

  // /new resets context, clears pendingAgyRotation, and does not invoke inference.
  const newRes=await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'/new',mode:'followUp'});
  assert.equal(newRes.status,200);
  assert.equal(prompts.length,promptCountBeforeCompact,'/new does not invoke external inference');
  const ctxAfterNew=await t.chat.context(ctx);
  assert.equal(ctxAfterNew.entries.at(-1)?.kind,'pi.reset');
  const afterNewDoc=await t.app.runtime.harness.snapshot(ChatRuntime,t.chatId,ctx);
  assert.equal(afterNewDoc?.pendingAgyRotation,undefined);
  assert.deepEqual(afterNewDoc?.sessions,{});

  // /compact on OMP returns a clean receipt without invoking inference or failing.
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp'})).status,200);
  const compactOmp=await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'/compact',mode:'followUp'});
  assert.equal(compactOmp.status,200);
  assert.equal((compactOmp.json as any).status,'done');
  assert.equal(prompts.length,promptCountBeforeCompact);
 }finally{await t.close();}
});

test('send_agent_message delivers to recipient visible chat using its configured AGY/OMP runtime and relays back on sender runtime',{timeout:15000},async()=>{
 let eggProfileId='';
 let eggChatId=0;
 const promptsByRuntime:{runtime:ExternalRuntimeId;sessionId:string;text:string}[]=[];
 let sessionSeq=0;
 let bobSentToEgg=false;
 let bobReceivedRelay=false;
 const t=await setupServer(async({method,params,receive,record,runtime})=>{
  if(method==='initialize')return {protocolVersion:1};
  if(method==='session/new')return {sessionId:`${runtime}-mb-${++sessionSeq}`};
  if(method==='session/prompt'){
   const text=params.prompt.map((b:any)=>b.text??'').join('\n');
   promptsByRuntime.push({runtime,sessionId:params.sessionId,text});
   const servers=record.rpcs.find(r=>r.method==='session/new'&&r.result?.sessionId===params.sessionId)?.params.mcpServers
    ??record.rpcs.findLast(r=>r.method==='session/new')!.params.mcpServers;
   if(text.includes('Eggbot audit complete via omp')){
    bobReceivedRelay=true;
    receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Got OMP Eggbot reply.'}}}});
    return {stopReason:'end_turn'};
   }
   if(text.includes('Please review the Email agent on OMP.')){
    receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Eggbot audit complete via '+runtime}}}});
    return {stopReason:'end_turn'};
   }
   if(text.includes('Ask Eggbot to review again')){
    const sent=(await mailboxRpc(servers,'tools/call',{name:'send_agent_message',arguments:{recipientAgentIds:[eggProfileId],text:'Please review the Email agent on OMP.',expectsReply:true}})).result;
    assert.equal(sent.isError,false,sent.content[0]?.text);
    receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Sent second request to Dr. Eggbot.'}}}});
    return {stopReason:'end_turn'};
   }
   if(text.includes('Eggbot audit complete via agy')){
    bobReceivedRelay=true;
    receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Got AGY Eggbot reply.'}}}});
    return {stopReason:'end_turn'};
   }
   if(text.includes('Please review the Email agent.')){
    // Verify mailbox ACP turn can list_agents, but cannot forge owner-only agent_dispatch.
    const listed=(await mailboxRpc(servers,'tools/call',{name:'list_agents',arguments:{}})).result;
    assert.equal(listed.isError,false,listed.content[0]?.text);
    const deniedDispatch=(await mailboxRpc(servers,'tools/call',{name:'agent_dispatch',arguments:{profileId:eggProfileId,message:'forged'}})).result;
    assert.equal(deniedDispatch.isError,true,'mailbox ACP turn must not obtain owner-only agent_dispatch authority');
    receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Eggbot audit complete via '+runtime}}}});
    return {stopReason:'end_turn'};
   }
   if(text.includes('Ask Eggbot to review')){
    bobSentToEgg=true;
    const sent=(await mailboxRpc(servers,'tools/call',{name:'send_agent_message',arguments:{recipientAgentIds:[eggProfileId],text:'Please review the Email agent.',expectsReply:true}})).result;
    assert.equal(sent.isError,false,sent.content[0]?.text);
    const parsed=JSON.parse(sent.content[0].text);
    assert.equal(parsed.deliveries[0].conversationId,eggChatId);
    receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Sent to Dr. Eggbot.'}}}});
    return {stopReason:'end_turn'};
   }
   return {stopReason:'end_turn'};
  }
  throw Error(`Unexpected ${method}`);
 });
 try{
  // Create Dr. Eggbot profile, start its visible chat, and set both Bob and Eggbot chats to AGY.
  const created=await t.req('POST','/agent-profiles',{name:'Dr. Eggbot',purpose:'Audit agents',instructions:'You are Dr. Eggbot.',wisp:{variant:'spark',palette:'sand'}});
  assert.equal(created.status,201);
  eggProfileId=created.json.profile.id;
  const started=await t.req('POST',`/agent-profiles/${eggProfileId}/start`,{requestId:randomUUID()});
  assert.equal(started.status,200);
  eggChatId=started.json.conversationId;
  assert.equal((await t.req('PUT',`/chats/${t.chatId}/runtime`,{runtime:'agy'})).status,200);
  assert.equal((await t.req('PUT',`/chats/${eggChatId}/runtime`,{runtime:'agy'})).status,200);

  // Send owner prompt to Bob -> Bob sends mailbox message to Dr. Eggbot -> Eggbot runs on AGY -> relays back to Bob on AGY.
  assert.equal((await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Ask Eggbot to review',mode:'followUp'})).status,202);
  const deadline=Date.now()+8000;
  while(!bobReceivedRelay&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
  await t.waitForIdleRuntime();
  assert.equal(bobSentToEgg,true);
  assert.equal(bobReceivedRelay,true,`Bob on AGY should receive Eggbot reply relay on AGY: ${JSON.stringify({bobSentToEgg,prompts:promptsByRuntime.map(p=>({rt:p.runtime,text:p.text.slice(0,100)})),bobView:await t.runtime.chatRuntime.view(t.chatId as any),eggView:await t.runtime.chatRuntime.view(eggChatId as any)})}`);
  assert.equal(t.faux.state.callCount,0,'Pi Durable must not be invoked when both chats use AGY');
  assert.ok(promptsByRuntime.some(p=>p.runtime==='agy'&&p.text.includes('Please review the Email agent.')),'Eggbot ran on AGY');

  // Switch Eggbot's visible chat to OMP and send another mailbox message directly: Eggbot now runs on OMP automatically.
  assert.equal((await t.req('PUT',`/chats/${eggChatId}/runtime`,{runtime:'omp'})).status,200);
  bobReceivedRelay=false;
  assert.equal((await t.req('POST',`/chats/${t.chatId}/messages`,{requestId:randomUUID(),text:'Ask Eggbot to review again',mode:'followUp'})).status,202);
  const deadline2=Date.now()+8000;
  while(!bobReceivedRelay&&Date.now()<deadline2)await new Promise(r=>setTimeout(r,25));
  await t.waitForIdleRuntime();
  assert.equal(bobReceivedRelay,true,'Bob on AGY should receive Eggbot reply relay after Eggbot switched to OMP');
  assert.ok(promptsByRuntime.some(p=>p.runtime==='omp'&&p.text.includes('Please review the Email agent on OMP.')),'Eggbot automatically used OMP after runtime switch');
  assert.equal(t.faux.state.callCount,0,'Pi Durable still never invoked');
 }finally{await t.close();}
});

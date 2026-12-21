import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {AcpStdio,type AcpMessage} from '../src/acp-stdio.js';
import {ChatRuntime,buildRuntimeHandoff,type ExternalRuntimeId} from '../src/chat-runtime.js';
import type {LocalMcpSession} from '../src/local-mcp-bridge.js';

async function mailboxRpc(servers:LocalMcpSession['servers'],method:string,params?:object){
 assert.equal(servers.length,1);
 const [{url,headers:[auth]}]=servers;
 const response=await fetch(url,{
  method:'POST',
  headers:{[auth.name]:auth.value,accept:'application/json, text/event-stream','content-type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
 });
 const body=await response.text();
 if(response.status!==200)return {status:response.status,body};
 const data=body.split('\n').find(line=>line.startsWith('data: '));
 assert.ok(data,body);
 return {status:response.status,result:JSON.parse(data.slice(6)).result as {isError?:boolean;content?:{text?:string}[]}};
}

type Rec={runtime:ExternalRuntimeId;cwd:string;rpcs:{method:string;params:any}[]};
type Behavior=(args:{runtime:ExternalRuntimeId;method:string;params:any;receive:(m:AcpMessage)=>void;record:Rec})=>Promise<any>;

async function setup(behavior:Behavior){
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-acp-phase2-'));
 const state=new State(join(dir,'state'));
 state.set('cwd',dir);
 const models=createModels();
 const faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(faux.provider);
 faux.setResponses([fauxAssistantMessage('Pi compact reply.')]);
 const records:Rec[]=[];
 const runtime=await openRuntime(state,models,undefined,{runtimeTransport:(id,cwd,receive)=>{
  const record:Rec={runtime:id,cwd,rpcs:[]};
  records.push(record);
  return {async rpc(method:string,params:unknown,_t?:number,settled?:(r?:any)=>void){record.rpcs.push({method,params});const result=await behavior({runtime:id,method,params,receive,record});settled?.(result);return result;},notify(){},reply(){},unsupported(){},async close(){}} as unknown as AcpStdio;
 }});
 const app=await serve(state,{port:0,runtime});
 const device=state.pair(state.invite().token,'OwnerPhone');
 const base=`http://127.0.0.1:${(app.server.address() as any).port}/v1`;
 const headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const req=async(method:string,path:string,body?:unknown)=>{
  const res=await fetch(base+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:res.status,json:await res.json() as any};
 };
 const created=await req('POST','/chats',{title:'Phase 2',model:{provider:'faux',modelId:'faux-1'}});
 const chatId=created.json.id as number;
 const chat=(await runtime.harness.conversation(chatId as any,ctx))!;
 async function idle(){
  for(let i=0;i<200;i++){
   const view=await runtime.chatRuntime.view(chatId as any);
   if(!view.activeRun)return view;
   await new Promise(r=>setTimeout(r,20));
  }
  throw Error('Timed out waiting for external runtime');
 }
 return {dir,state,faux,records,runtime,chatId,chat,req,idle,async close(){await app.close();state.close();}};
}

const MODELS=[{value:'gemini-4-neon',name:'Gemini 4 Neon'},{value:'gemini-4-carbon',name:'Gemini 4 Carbon'}];
const config=(current='gemini-4-neon')=>[{id:'model',name:'Model',category:'model',type:'select',currentValue:current,options:MODELS}];
const usage=(sessionId:string,used:number,size:number)=>({jsonrpc:'2.0',method:'session/update',params:{sessionId,update:{sessionUpdate:'usage_update',used,size,cost:{amount:4,currency:'USD'}}}});
const textUpdate=(sessionId:string,text:string)=>({jsonrpc:'2.0',method:'session/update',params:{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});

function acp(onPrompt:(args:{params:any;receive:(m:AcpMessage)=>void;record:Rec;text:string})=>Promise<void>):Behavior{
 let chatSessions=0;
 return async({method,params,receive,record})=>{
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true}}};
  if(method==='session/new'){
   const sessionId=record.cwd.includes('bob-acp-probe')?`probe-${++chatSessions}`:`chat-${++chatSessions}`;
   return {sessionId,configOptions:config()};
  }
  if(method==='session/resume'||method==='session/load'){
   if(params.mcpServers)await mailboxRpc(params.mcpServers,'tools/list');
   return {sessionId:params.sessionId,configOptions:config()};
  }
  if(method==='session/set_config_option')return {configOptions:config(params.value)};
  if(method==='session/close')return {};
  if(method!=='session/prompt')throw Error('Unexpected '+method);
  const text=params.prompt[0].text as string;
  await onPrompt({params,receive,record,text});
  return {stopReason:'end_turn'};
 };
}

test('handoff excerpts carry stable entry ids for the decision and unfinished step',()=>{
 const handoff=buildRuntimeHandoff([
  {id:1 as any,conversationId:1 as any,kind:'bob.user',data:{text:'PRE_RESET_SECRET_PLAN'},model:[{role:'user',content:'PRE_RESET_SECRET_PLAN',timestamp:1}],createdAt:1} as any,
  {id:2 as any,conversationId:1 as any,kind:'pi.reset',head:'self',model:[{role:'user',content:'reset',timestamp:2}],createdAt:2} as any,
  {id:11 as any,conversationId:1 as any,kind:'bob.user',data:{text:'Decision: cedar plan stays authoritative'},model:[{role:'user',content:'Decision: cedar plan stays authoritative',timestamp:3}],createdAt:3} as any,
  {id:12 as any,conversationId:1 as any,kind:'pi.assistant',model:[{role:'assistant',stopReason:'toolUse',content:[{type:'toolCall',id:'tc',name:'todos',arguments:{query:'UNFINISHED_CEDAR_STEP'}}],timestamp:4}],createdAt:4} as any,
 ]);
 assert.ok(handoff);
 assert.match(handoff!,/User \[#11\]: Decision: cedar plan stays authoritative/);
 assert.match(handoff!,/\[#12\] todos "UNFINISHED_CEDAR_STEP"/);
 assert.doesNotMatch(handoff!,/PRE_RESET_SECRET_PLAN/);
 assert.match(handoff!,/entryId/);
});

test('AGY rolls only a matching measured 80 percent session before the next explicit turn',{timeout:20000},async()=>{
 let secretId=0;
 const toolCalls:{text:string;name:string}[]=[];
 const t=await setup(acp(async({params,receive,record,text})=>{
  const user=text.split('\n\n').at(-1)!;
  if(user==='PRE_RESET_SECRET_PLAN')receive(usage(params.sessionId,100,2000));
  if(user==='Decision: cedar plan stays authoritative')receive(usage(params.sessionId,400,2000));
  if(user==='UNFINISHED_CEDAR_STEP remains open'){
   receive(usage(params.sessionId,1600,2000));
   receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'tool_call',toolCallId:'cedar',title:'read cedar notes',status:'in_progress'}}});
   const servers=record.rpcs.findLast(r=>r.method==='session/new'||r.method==='session/resume')!.params.mcpServers;
   const saved=await mailboxRpc(servers,'tools/call',{name:'todos',arguments:{items:[{text:'UNFINISHED_CEDAR_STEP',done:false}]}});
   assert.equal(saved.result?.isError,false,saved.result?.content?.[0]?.text??'');
   toolCalls.push({text:user,name:'todos'});
  }
  if(user==='One fresh prompt'){
   assert.equal(record.rpcs.filter(r=>r.method==='session/resume').length,0);
   assert.equal(record.rpcs.filter(r=>r.method==='session/new').length,1);
   assert.equal(record.rpcs.filter(r=>r.method==='session/prompt').length,1);
   assert.equal(text.match(/UNFINISHED_CEDAR_STEP remains open/g)?.length,1);
   assert.equal(text.match(/One fresh prompt/g)?.length,1);
   assert.equal(text.match(/PRE_RESET_SECRET_PLAN/g)??null,null);
   const decision=Number(/User \[#(\d+)\]: Decision: cedar plan stays authoritative/.exec(text)?.[1]);
   const step=Number(/\[#(\d+)\] read cedar notes \(unknown\)/.exec(text)?.[1]);
   assert.ok(decision>0&&step>0);
   assert.match(text,/Measured AGY context is 1600\/2000 of the reported window for session .+ and model gemini-4-neon, at or above the 80% rollover line\./);
   const servers=record.rpcs.find(r=>r.method==='session/new')!.params.mcpServers;
   const read=async(entryId:number,conversationId=t.chatId)=>mailboxRpc(servers,'tools/call',{name:'conversation_history',arguments:{mode:'page',conversationId,entryId}});
   const got=await read(decision);
   toolCalls.push({text:user,name:'conversation_history'});
   assert.equal(got.result?.isError,false,got.result?.content?.[0]?.text??'');
   const body=JSON.parse(got.result!.content![0]!.text!);
   assert.equal(body.available,true);
   assert.equal(body.entryId,decision);
   assert.equal(body.conversationId,t.chatId);
   assert.match(JSON.stringify(body.item),/Decision: cedar plan stays authoritative/);
   const hidden=await read(secretId);
   const hiddenBody=JSON.parse(hidden.result!.content![0]!.text!);
   assert.equal(hiddenBody.available,false);
   assert.equal(hiddenBody.reason,'outside-current-context');
   assert.doesNotMatch(JSON.stringify(hiddenBody),/PRE_RESET_SECRET_PLAN/);
   const other=await read(decision,999999);
   assert.equal(other.result?.isError,true);
   assert.doesNotMatch(JSON.stringify(other.result),/PRE_RESET_SECRET_PLAN|cedar plan/);
   for(const invalid of [0,-1,Number.MAX_SAFE_INTEGER+1]){
    const result=await read(invalid);
    assert.ok(result.status>=400||result.result?.isError,`invalid entryId ${invalid} must fail: ${JSON.stringify(result)}`);
   }
   const stepRead=await read(step);
   assert.match(JSON.stringify(stepRead.result),/read cedar notes/);
  }
  if(user==='After rollover')receive(usage(params.sessionId,100,2000));
  receive(textUpdate(params.sessionId,'Noted.'));
 }));
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy',modelId:'gemini-4-neon'})).status,200);
  const send=async(text:string)=>{
   assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text,mode:'followUp'})).status,202);
   const view=await t.idle();
   assert.equal(view.lastRun?.status,'completed',JSON.stringify(view.lastRun));
   return view;
  };
  await send('PRE_RESET_SECRET_PLAN');
  secretId=Number((await t.chat.entries({},20,undefined,ctx)).items.find(e=>(e.data as {text?:string})?.text==='PRE_RESET_SECRET_PLAN')!.id);
  assert.equal((await t.req('POST',path+'/reset',{})).status,200);
  const decision=await send('Decision: cedar plan stays authoritative');
  assert.equal(decision.lastRun?.rolloverReason,undefined);
  assert.ok(t.records.at(-1)!.rpcs.some(r=>r.method==='session/resume'||r.method==='session/new'));
  const unfinished=await send('UNFINISHED_CEDAR_STEP remains open');
  assert.equal(unfinished.lastRun?.rolloverReason,undefined);
  assert.ok(t.records.at(-1)!.rpcs.some(r=>r.method==='session/resume'));
  const fullSession=t.records.at(-1)!.rpcs.find(r=>r.method==='session/resume')!.params.sessionId as string;
  const rolled=await send('One fresh prompt');
  assert.equal(rolled.runtime,'agy');
  assert.match(rolled.lastRun?.rolloverReason??'',new RegExp(`Measured AGY context is 1600/2000 of the reported window for session ${fullSession} and model gemini-4-neon, at or above the 80% rollover line\\.`));
  assert.doesNotMatch(JSON.stringify(rolled.lastRun),/USD|amount/);
  const fresh=t.records.at(-1)!;
  assert.equal(fresh.rpcs.filter(r=>r.method==='session/prompt').length,1);
  assert.equal(fresh.rpcs.some(r=>r.method==='session/resume'),false);
  assert.notEqual(fresh.rpcs.find(r=>r.method==='session/prompt')!.params.sessionId,fullSession);
  const kept=(await t.chat.entries({},40,undefined,ctx)).items;
  assert.ok(kept.some(e=>(e.data as {text?:string})?.text==='Decision: cedar plan stays authoritative'));
  assert.equal(kept.some(e=>e.kind==='pi.compaction'),false);
  const saved=(await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))!.sessions.agy!;
  assert.equal(saved.context,undefined);
  assert.notEqual(saved.sessionId,fullSession);
  const again=await send('After rollover');
  assert.equal(again.lastRun?.rolloverReason,undefined);
  assert.equal(t.records.at(-1)!.rpcs.find(r=>r.method==='session/resume')!.params.sessionId,saved.sessionId);
  assert.equal(t.records.at(-1)!.rpcs.some(r=>r.method==='session/new'),false);
  assert.deepEqual(toolCalls.filter(call=>call.name==='todos').map(call=>call.text),['UNFINISHED_CEDAR_STEP remains open']);
  assert.equal(t.faux.state.callCount,0);
 }finally{await t.close();}
});

test('AGY does not infer rollover below 80 percent, without a measurement, or for a different model, session, or cwd',{timeout:20000},async()=>{
 const cases:{name:string;used?:number;then:'resume'|'model'|'cwd'|'session'}[]=[
  {name:'below',used:1599,then:'resume'},
  {name:'unknown',then:'resume'},
  {name:'model',used:2000,then:'model'},
  {name:'cwd',used:2000,then:'cwd'},
  {name:'session',used:2000,then:'session'},
 ];
 for(const item of cases){
  const t=await setup(acp(async({params,receive,text})=>{
   const user=text.split('\n\n').at(-1)!;
   if(user==='Measure'&&item.used!==undefined)receive(usage(params.sessionId,item.used,2000));
   receive(textUpdate(params.sessionId,'Noted.'));
  }));
  try{
   const path=`/chats/${t.chatId}`;
   assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy',modelId:'gemini-4-neon'})).status,200);
   assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Measure',mode:'followUp'})).status,202);
   assert.equal((await t.idle()).lastRun?.status,'completed');
   if(item.then==='model')assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy',modelId:'gemini-4-carbon'})).status,200);
   if(item.then==='cwd'||item.then==='session'){
    await t.chat.commit(async tx=>{
     const doc=await tx.doc(ChatRuntime,t.chat.id);
     if(item.then==='cwd')doc.sessions.agy!.cwd='/tmp/not-this-chat';
     else doc.sessions.agy!.context={used:2000,size:2000,sessionId:'some-other-session',runtime:'agy',modelId:'gemini-4-neon'};
    },ctx);
   }
   assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Next explicit',mode:'followUp'})).status,202);
   const next=await t.idle();
   assert.equal(next.lastRun?.status,'completed',next.lastRun?.error);
   assert.equal(next.lastRun?.rolloverReason,undefined);
   const record=t.records.at(-1)!;
   const prompt=record.rpcs.find(r=>r.method==='session/prompt')!.params.prompt[0].text as string;
   assert.equal(prompt.endsWith('Next explicit'),true);
   assert.doesNotMatch(prompt,/80% rollover line/);
   if(item.then==='resume'||item.then==='model'||item.then==='session')assert.equal(record.rpcs.some(r=>r.method==='session/resume'),true);
   if(item.then==='cwd'){
    assert.equal(record.rpcs.some(r=>r.method==='session/resume'),false);
    assert.equal(record.rpcs.filter(r=>r.method==='session/new').length,1);
   }
  }finally{await t.close();}
 }
});

test('OMP stays on its saved session at a full reported window and manual compact does not compact Pi',{timeout:15000},async()=>{
 const t=await setup(acp(async({params,receive,text})=>{
  if(text.endsWith('Measure omp'))receive(usage(params.sessionId,2000,2000));
  if(text.includes('compaction')){
   receive({jsonrpc:'2.0',method:'_omp/compaction/start',params:{sessionId:params.sessionId,reason:'threshold'}});
   receive({jsonrpc:'2.0',method:'_omp/compaction/end',params:{sessionId:params.sessionId,aborted:false}});
   receive({jsonrpc:'2.0',method:'_omp/compaction/end',params:{sessionId:'other-session',aborted:true}});
  }
  receive(textUpdate(params.sessionId,'Noted.'));
 }));
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'omp',modelId:'gemini-4-neon'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Measure omp',mode:'followUp'})).status,202);
  assert.equal((await t.idle()).lastRun?.status,'completed');
  const before=(await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))!.sessions.omp!.sessionId;
  const refused=await t.req('POST',path+'/compact',{});
  assert.equal(refused.status,400);
  assert.match(refused.json.error,/OMP compacts its own session/);
  assert.doesNotMatch(refused.json.error,/unsupported endpoint/i);
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))!.sessions.omp!.sessionId,before);
  assert.equal((await t.chat.entries({},20,undefined,ctx)).items.some(e=>e.kind==='pi.compaction'||e.kind==='pi.reset'),false);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Show compaction',mode:'followUp'})).status,202);
  const next=await t.idle();
  assert.equal(next.lastRun?.rolloverReason,undefined);
  assert.equal(next.lastRun?.nativeCompaction,'finished');
  assert.equal(t.records.at(-1)!.rpcs.some(r=>r.method==='session/resume'),true);
  assert.equal(t.records.at(-1)!.rpcs.some(r=>String(r.method).toLowerCase().includes('compact')),false);
  const entry=(await t.chat.entries({order:'descending'},5,undefined,ctx)).items.find(e=>e.kind==='bob.runtime-assistant');
  assert.equal((entry?.data as {nativeCompaction?:string}).nativeCompaction,'finished');
  assert.equal(t.faux.state.callCount,0);
 }finally{await t.close();}
});

test('AGY manual compact atomically marks the next explicit turn and rejects a busy chat',{timeout:15000},async()=>{
 const release=Promise.withResolvers<void>();
 const started=Promise.withResolvers<void>();
 let hold=false;
 const t=await setup(acp(async({params,receive,text})=>{
  receive(usage(params.sessionId,100,2000));
  if(hold){
   started.resolve();
   await release.promise;
  }
  receive(textUpdate(params.sessionId,text.endsWith('Fresh after compact')?'Fresh.':'Noted.'));
 }));
 try{
  const path=`/chats/${t.chatId}`;
  assert.equal((await t.req('PUT',path+'/runtime',{runtime:'agy',modelId:'gemini-4-neon'})).status,200);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Saved session',mode:'followUp'})).status,202);
  assert.equal((await t.idle()).lastRun?.status,'completed');
  const saved=(await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))!.sessions.agy!.sessionId;
  hold=true;
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Busy turn',mode:'followUp'})).status,202);
  await started.promise;
  const busy=await t.req('POST',path+'/compact',{});
  assert.equal(busy.status,409);
  assert.match(busy.json.error,/Wait for the active turn/);
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))!.sessions.agy!.sessionId,saved);
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))!.pendingAgyRotation,undefined);
  release.resolve();
  assert.equal((await t.idle()).lastRun?.status,'completed');
  const kindsBefore=(await t.chat.entries({},30,undefined,ctx)).items.map(e=>e.kind);
  const marked=await t.req('POST',path+'/compact',{});
  assert.equal(marked.status,200);
  assert.equal(marked.json.pendingRotation,true);
  assert.equal(marked.json.runtime,'agy');
  assert.equal(marked.json.taskId,undefined);
  const doc=await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx);
  assert.equal(doc?.sessions.agy,undefined);
  assert.ok(doc?.pendingAgyRotation?.requestedAt);
  assert.deepEqual((await t.chat.entries({},30,undefined,ctx)).items.map(e=>e.kind),kindsBefore);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Fresh after compact',mode:'followUp'})).status,202);
  const fresh=await t.idle();
  assert.equal(fresh.lastRun?.rolloverReason,'Owner asked to start a new AGY session before this turn. No context measurement was inferred.');
  assert.doesNotMatch(fresh.lastRun?.rolloverReason??'',/80%|100\/2000|inferred measurement/);
  const record=t.records.at(-1)!;
  assert.equal(record.rpcs.filter(r=>r.method==='session/new').length,1);
  assert.equal(record.rpcs.some(r=>r.method==='session/resume'),false);
  assert.equal(record.rpcs.filter(r=>r.method==='session/prompt').length,1);
  assert.equal((await t.runtime.harness.snapshot(ChatRuntime,t.chat.id,ctx))?.pendingAgyRotation,undefined);
  assert.equal((await t.req('POST',path+'/messages',{requestId:randomUUID(),text:'Resume after rotation',mode:'followUp'})).status,202);
  assert.equal((await t.idle()).lastRun?.rolloverReason,undefined);
  assert.equal(t.records.at(-1)!.rpcs.some(r=>r.method==='session/resume'),true);
  assert.equal(t.faux.state.callCount,0);
 }finally{await t.close();}
});

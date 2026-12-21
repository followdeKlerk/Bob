import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {serve} from '../src/server.js';
import type {AcpMessage,AcpStdio} from '../src/acp-stdio.js';
import type {ExternalRuntimeId} from '../src/chat-runtime-contracts.js';

type RecordClient={
 runtime:ExternalRuntimeId;
 cwd:string;
 rpcs:{method:string;params:any}[];
 closed:boolean;
 receive:(message:AcpMessage)=>void;
 onDeath:(error:Error)=>void;
};

async function callMcp(server:{url:string;headers:[{name:'Authorization';value:string}]},body:Record<string,unknown>){
 const response=await fetch(server.url,{
  method:'POST',
  headers:{'content-type':'application/json',accept:'application/json, text/event-stream',authorization:server.headers[0].value},
  body:JSON.stringify({jsonrpc:'2.0',id:1,...body}),
 });
 const text=await response.text();
 return {status:response.status,text};
}

test('warm ACP pool reuses subprocess across turns, fails closed while idle, rebinds MCP tools, and evicts on TTL/close',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bob-acp-warm-'));
 const state=new State(join(dir,'state'));
 state.set('cwd',dir);
 const owner=state.pair(state.invite().token,'owner-phone');
 const records:RecordClient[]=[];
 let nextSid=1;
 let failPrompt=false;
 let mcpServer:{url:string;headers:[{name:'Authorization';value:string}]}|undefined;

 const runtime=await openRuntime(state,createModels(),undefined,{
  runtimeWarmPool:{enabled:true,idleMs:600,maxSessions:2},
  runtimeTransport:(id,cwd,receive,onDeath)=>{
   const record:RecordClient={runtime:id,cwd,rpcs:[],closed:false,receive,onDeath};
   records.push(record);
   return {
    async rpc(method:string,params:any,_t?:number,settled?:(r?:any)=>void){
     record.rpcs.push({method,params});
     if(method==='initialize'){
      const res={protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true},promptCapabilities:{image:true}}};
      settled?.(res);
      return res;
     }
     if(method==='session/new'){
      if(params.mcpServers?.[0])mcpServer=params.mcpServers[0];
      const sid=`warm-sid-${nextSid++}`;
      const res={sessionId:sid,configOptions:[{id:'model',category:'model',type:'select',currentValue:'m1',options:[{value:'m1',name:'Model 1'},{value:'m2',name:'Model 2'}]}]};
      settled?.(res);
      return res;
     }
     if(method==='session/set_config_option'){
      const res={configOptions:[{id:'model',category:'model',type:'select',currentValue:params.value,options:[{value:'m1',name:'Model 1'},{value:'m2',name:'Model 2'}]}]};
      settled?.(res);
      return res;
     }
     if(method==='session/prompt'){
      if(failPrompt)throw Error('Simulated ACP prompt failure');
      // Verify live MCP mailbox works on both cold turn 1 and warm turn 2!
      if(mcpServer){
       const listed=await callMcp(mcpServer,{method:'tools/list',params:{}});
       assert.equal(listed.status,200);
       assert.match(listed.text,/tools/);
      }
      receive({jsonrpc:'2.0',method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:`Reply #${record.rpcs.filter(r=>r.method==='session/prompt').length}`}}}});
      const res={stopReason:'end_turn'};
      settled?.(res);
      return res;
     }
     throw Error(`Unexpected RPC ${method}`);
    },
    notify(){},
    reply(){},
    unsupported(){},
    touch(){},
    async close(){record.closed=true;},
   } as unknown as AcpStdio;
  },
 });

 const app=await serve(state,{port:0,runtime});
 const base=`http://127.0.0.1:${(app.server.address() as any).port}/v1`;
 const headers={authorization:`Bearer ${owner.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};

 try{
  const createdRes=await fetch(`${base}/chats`,{method:'POST',headers,body:JSON.stringify({title:'Warm test'})});
  assert.equal(createdRes.status,201);
  const created=await createdRes.json() as {id:number};
  const chat=await runtime.harness.conversation(created.id as any,ctx);
  assert.ok(chat);
  await runtime.chatRuntime.selectRuntime(chat,{runtime:'agy'});

  async function sendAndWait(text:string){
   const res=await fetch(`${base}/chats/${created.id}/messages`,{method:'POST',headers,body:JSON.stringify({text,requestId:randomUUID(),mode:'followUp'})});
   assert.equal(res.status,202,await res.text());
   for(let i=0;i<100;i++){
    const v=await runtime.chatRuntime.view(chat!.id);
    if(!v.activeRun)return v;
    await delay(15);
   }
   throw Error('Timed out waiting for turn');
  }

  const chatRecords=()=>records.filter(r=>r.cwd===dir);

  // Turn 1: cold start
  const v1=await sendAndWait('hello');
  assert.equal(v1.lastRun?.status,'completed');
  assert.equal(chatRecords().length,1);
  assert.equal(chatRecords()[0].closed,false);
  assert.deepEqual(chatRecords()[0].rpcs.map(r=>r.method),['initialize','session/new','session/prompt']);
  assert.ok(mcpServer,'Expected MCP server on cold start');

  // Between turns: parked warm mailbox MUST fail closed
  const idleCall=await callMcp(mcpServer!,{method:'tools/list',params:{}});
  assert.match(idleCall.text,/No active ACP prompt/i);

  // Turn 2: warm reuse — NO new process, NO initialize, NO session/resume
  const v2=await sendAndWait('follow up');
  assert.equal(v2.lastRun?.status,'completed');
  assert.equal(chatRecords().length,1);
  assert.equal(chatRecords()[0].closed,false);
  assert.deepEqual(chatRecords()[0].rpcs.map(r=>r.method),['initialize','session/new','session/prompt','session/prompt']);

  // Turn 3: model change applies session/set_config_option on the SAME warm process
  await runtime.chatRuntime.selectRuntime(chat,{runtime:'agy',modelId:'m2'});
  const v3=await sendAndWait('with model 2');
  assert.equal(v3.lastRun?.status,'completed');
  assert.equal(chatRecords().length,1);
  assert.deepEqual(chatRecords()[0].rpcs.map(r=>r.method),['initialize','session/new','session/prompt','session/prompt','session/set_config_option','session/prompt']);

  // Turn 3b: switching BACK to m1 MUST also call session/set_config_option (not skip due to stale configOptions!)
  await runtime.chatRuntime.selectRuntime(chat,{runtime:'agy',modelId:'m1'});
  const v3b=await sendAndWait('back to model 1');
  assert.equal(v3b.lastRun?.status,'completed');
  assert.equal(chatRecords().length,1);
  assert.deepEqual(chatRecords()[0].rpcs.map(r=>r.method),['initialize','session/new','session/prompt','session/prompt','session/set_config_option','session/prompt','session/set_config_option','session/prompt']);

  // Idle TTL expiration evicts & closes the warm process and revokes the MCP token
  await delay(750);
  assert.equal(chatRecords()[0].closed,true);
  const revokedCall=await callMcp(mcpServer!,{method:'tools/list',params:{}});
  assert.equal(revokedCall.status,401);

  // Turn 4: after eviction, fails on prompt -> does NOT park dead/failed session
  failPrompt=true;
  const v4=await sendAndWait('will fail');
  assert.equal(v4.lastRun?.status,'failed');
  assert.equal(chatRecords().length,2);
  await delay(150);
  assert.equal(chatRecords()[1].closed,true);
 }finally{
  await app.close();
  state.close();
  await rm(dir,{recursive:true,force:true});
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client';
import {createLocalMcpBridge,type LocalMcpSession} from '../src/local-mcp-bridge.js';

const tools=['list_agents','send_agent_message'].map(name=>({name,inputSchema:{type:'object' as const}}));
type ServerConfig=LocalMcpSession['servers'][number];
const post=(server:ServerConfig,message:object,authorization=server.headers[0].value)=>fetch(server.url,{
 method:'POST',
 headers:{accept:'application/json, text/event-stream','content-type':'application/json',...(authorization?{authorization}:{})},
 body:JSON.stringify({jsonrpc:'2.0',...message}),
});
const cancel=(server:ServerConfig,id:number)=>post(server,{method:'notifications/cancelled',params:{requestId:id}});

test('loopback MCP is authenticated per chat, exposes both tools, and revokes tokens',{timeout:5000},async()=>{
 const bridge=createLocalMcpBridge({tools,callTool:async(chatId,name,args)=>JSON.stringify({chatId,name,args})});
 const first=await bridge.registerChat(7);
 const second=await bridge.registerChat(8);
 const [server]=first.servers;
 const [other]=second.servers;
 const client=new Client({name:'bridge-test',version:'1'});
 const otherClient=new Client({name:'bridge-test',version:'1'});
 const connect=(client:Client,{url,headers:[auth]}:ServerConfig)=>client.connect(new StreamableHTTPClientTransport(new URL(url),{
  requestInit:{headers:{[auth.name]:auth.value}},
 }));
 try{
  assert.match(server.url,/^http:\/\/127\.0\.0\.1:[1-9]\d*\/mcp$/);
  assert.equal(server.url,other.url);
  const list={id:1,method:'tools/list'};
  assert.equal((await post(server,list,'')).status,401);
  assert.equal((await post(server,list,`Bearer ${'a'.repeat(43)}`)).status,401);
  const discovery=await post(server,{id:5,method:'server/discover'});
  assert.deepEqual(await discovery.json(),{jsonrpc:'2.0',id:5,error:{code:-32601,message:'Method not found'}});
  const before=Date.now();
  await connect(client,server);
  await connect(otherClient,other);
  const {tools:listed}=await client.listTools();
  assert.deepEqual(listed,tools);
  assert.equal(first.listedWithin(before,4000),true);
  assert.equal(second.listedWithin(before,4000),false);
  for(const [caller,chatId,name,args] of [
   [client,7,'list_agents',{}],
   [otherClient,8,'send_agent_message',{recipientAgentIds:['worker'],text:'status?'}],
  ] as const){
   const result=await caller.callTool({name,arguments:args});
   assert.deepEqual(result.content,[{type:'text',text:JSON.stringify({chatId,name,args})}]);
   assert.notEqual(result.isError,true);
  }
  const [renewed]=first.renew();
  assert.equal((await post(server,list)).status,401);
  assert.equal((await post(renewed,list)).status,200);
  first.close();
  assert.equal((await post(renewed,list)).status,401);
  assert.equal((await post(other,list)).status,200);
  await bridge.close();
  await assert.rejects(bridge.registerChat(8),/closed/);
  await assert.rejects(post(other,list));
 }finally{
  await Promise.all([client.close(),otherClient.close()]);
  await bridge.close();
 }
});

test('MCP streams progress and cancels in-flight calls only on their own route',{timeout:5000},async t=>{
 t.mock.timers.enable({apis:['setInterval']});
 const started=Promise.withResolvers<AbortSignal>();
 const stopped=Promise.withResolvers<void>();
 const bridge=createLocalMcpBridge({tools,callTool:async(_chatId,_name,_args,signal)=>{
  started.resolve(signal);
  await new Promise<void>(resolve=>signal.addEventListener('abort',()=>{stopped.resolve();resolve();},{once:true}));
  signal.throwIfAborted();
  return '';
 }});
 try{
  const session=await bridge.registerChat(1);
  const [server]=session.servers;
  const [other]=(await bridge.registerChat(2)).servers;
  const pending=post(server,{id:14,method:'tools/call',params:{name:'send_agent_message',_meta:{progressToken:'progress-14'}}});
  const signal=await started.promise;
  const stream=(await pending).body!.pipeThrough(new TextDecoderStream()).getReader();
  t.mock.timers.tick(20_000);
  let received='';
  while(!received.includes('progress-14')){
   const chunk=await stream.read();
   assert.equal(chunk.done,false);
   received+=chunk.value;
  }
  assert.match(received,/"method":"notifications\/progress","params":\{"progressToken":"progress-14","progress":1\}/);
  assert.equal((await cancel(other,14)).status,202);
  assert.equal(signal.aborted,false);
  assert.equal((await cancel(server,14)).status,202);
  await stopped.promise;
  let final='';
  for(;;){
   const chunk=await stream.read();
   if(chunk.done)break;
   final+=chunk.value;
  }
  assert.match(final,/Bob tool call cancelled/);
 }finally{await bridge.close();}
});

test('session teardown aborts work without shutting down the shared listener',{timeout:5000},async()=>{
 const started=Promise.withResolvers<void>();
 const stopped=Promise.withResolvers<void>();
 const bridge=createLocalMcpBridge({tools,callTool:async(_chatId,_name,_args,signal)=>{
  started.resolve();
  await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
  stopped.resolve();
  return '';
 }});
 try{
  const session=await bridge.registerChat(1);
  const [server]=session.servers;
  const response=post(server,{id:1,method:'tools/call',params:{name:'list_agents'}});
  const stream=response.then(r=>r.text()).catch(()=>undefined);
  await started.promise;
  session.close();
  await stopped.promise;
  await stream;
  assert.equal((await post(server,{id:2,method:'tools/list'})).status,401);
  const [replacement]=(await bridge.registerChat(1)).servers;
  assert.equal((await post(replacement,{id:2,method:'tools/list'})).status,200);
 }finally{await bridge.close();}
});

test('slow resume that still lists tools after limit is treated as attached, not dropped',{timeout:5000},async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const bridge=createLocalMcpBridge({tools,callTool:async()=>'ok'});
 try{
  const session=await bridge.registerChat(1);
  const [server]=session.servers;
  const startedAt=Date.now();
  t.mock.timers.tick(6000);
  assert.equal((await post(server,{id:1,method:'tools/list'})).status,200);
  assert.equal(session.listedWithin(startedAt,5000),true);
  assert.equal(session.dropped(startedAt,5000),false);
 }finally{await bridge.close();}
});

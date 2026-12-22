import {randomBytes,timingSafeEqual} from 'node:crypto';
import {once} from 'node:events';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {pipeline} from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {Server,WebStandardStreamableHTTPServerTransport,type CallToolResult,type RequestId,type Tool} from '@modelcontextprotocol/server';
import {JSONRPCRequestSchema} from '@modelcontextprotocol/core';
import type {ConversationId,Tx} from '@earendil-works/pi-durable';

const HOST='127.0.0.1';
const PATH='/mcp';
const NAME='bob';
const MAX_BODY_BYTES=1024*1024;

type BridgeOptions={
 tools:Tool[];
 callTool:(chatId:ConversationId,name:string,args:unknown,signal:AbortSignal,authorize?:(tx:Tx)=>Promise<void>)=>Promise<string>;
};

export type LocalMcpTools={
 authorize?:(phase:'list'|'call'|'handoff',tx?:Tx)=>Promise<void>;
 tools:Tool[];
 callTool:(name:string,args:unknown,signal:AbortSignal)=>Promise<CallToolResult>;
};

export type LocalMcpSession={
 readonly servers:{type:'http';name:string;url:string;headers:[{name:'Authorization';value:string}]}[];
 listedWithin(since:number,limit:number):boolean;
 dropped(sentAt:number,limit:number):boolean;
 waitForList(sentAt:number,limit:number,signal:AbortSignal):Promise<void>;
 renew():LocalMcpSession['servers'];
 hasActiveCalls():boolean;
 suspend():void;
 rebind(extra:LocalMcpTools):void;
 close():void;
};

const IDLE_LOCKED_TOOLS:LocalMcpTools={
 authorize:async()=>{throw Error('No active ACP prompt');},
 tools:[],
 callTool:async()=>{throw Error('No active ACP prompt');},
};

export type LocalMcpBridge={
 registerChat(chatId:ConversationId,extra?:LocalMcpTools):Promise<LocalMcpSession>;
 close():Promise<void>;
};

type Route={
 chatId:ConversationId;
 extra?:LocalMcpTools;
 listedAt?:number;
 listed?:()=>void;
 lifetime:AbortController;
 running:Map<RequestId,AbortController>;
};

function rpcError(response:ServerResponse,status:number,code:number,message:string,id:RequestId|null=null){
 response.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,error:{code,message}}));
}

export function createLocalMcpBridge(options:BridgeOptions):LocalMcpBridge{
 const routes=new Map<Buffer,Route>();
 const calls=new Set<Promise<string|CallToolResult>>();
 let closing:Promise<void>|undefined;
 let listening:Promise<number>|undefined;

 function revoke(token:Buffer,route:Route){
  routes.delete(token);
  route.lifetime.abort();
 }

 async function handle(request:IncomingMessage,response:ServerResponse){
  if(request.url!==PATH){response.writeHead(404).end();return;}
  const header=request.headers.authorization;
  let route:Route|undefined;
  if(header?.startsWith('Bearer ')&&header.length===50){
   const candidate=Buffer.from(header.slice(7));
   if(candidate.length===43){
    for(const [token,registered] of routes){
     if(timingSafeEqual(token,candidate))route=registered;
    }
   }
  }
  if(!route){response.writeHead(401,{'www-authenticate':'Bearer'}).end();return;}
  if(request.method!=='POST'){response.writeHead(405,{allow:'POST'}).end();return;}

  const disconnected=new AbortController();
  response.once('close',()=>disconnected.abort());
  const signal=AbortSignal.any([route.lifetime.signal,disconnected.signal]);
  const chunks:Buffer[]=[];
  let size=0;
  for await(const chunk of request.iterator({destroyOnReturn:false}) as AsyncIterable<Buffer>){
   size+=chunk.length;
   if(size>MAX_BODY_BYTES){
    response.setHeader('connection','close');
    rpcError(response,413,-32600,'MCP request body too large');
    return;
   }
   chunks.push(chunk);
  }
  if(signal.aborted){response.writeHead(401).end();return;}
  let body:unknown;
  try{body=JSON.parse(Buffer.concat(chunks,size).toString('utf8'));}
  catch{rpcError(response,400,-32700,'Invalid JSON');return;}
 if(body&&typeof body==='object'&&'method' in body&&body.method==='server/discover'){
  const parsed=JSONRPCRequestSchema.safeParse(body);
  if(parsed.success){
   rpcError(response,200,-32601,'Method not found',parsed.data.id);
   return;
  }
  }

  const transport=new WebStandardStreamableHTTPServerTransport();
  const mcp=new Server({name:NAME,version:'1'},{capabilities:{tools:{}}});
  mcp.setRequestHandler('tools/list',async()=>{
   await route.extra?.authorize?.('list');
   route.listedAt??=Date.now();
   route.listed?.();
   return {tools:route.extra?[...options.tools,...route.extra.tools]:options.tools};
  });
  // Stateless HTTP uses a new transport for this POST; cancellation may target another POST.
  mcp.setNotificationHandler('notifications/cancelled',({params})=>{
   if(params.requestId!==undefined)route.running.get(params.requestId)?.abort();
  });
  mcp.setRequestHandler('tools/call',async({params},{mcpReq})=>{
   const id=mcpReq.id;
   const controller=new AbortController();
   const callSignal=AbortSignal.any([signal,controller.signal]);
   const result=(text:string,isError:boolean)=>({content:[{type:'text' as const,text}],isError});
   if(route.running.has(id))return result('Duplicate in-flight MCP request ID',true);
   route.running.set(id,controller);
   const progressToken=mcpReq._meta?.progressToken;
   let progress=0;
   const timer=progressToken===undefined?undefined:setInterval(()=>{
    if(!callSignal.aborted){
     void mcpReq.notify({method:'notifications/progress',params:{progressToken,progress:++progress}}).catch(()=>{});
    }
   },20_000);
   try{
    callSignal.throwIfAborted();
    await route.extra?.authorize?.('call');
    const call=route.extra?.tools.some(tool=>tool.name===params.name)
     ?route.extra.callTool(params.name,params.arguments??{},callSignal)
     :options.callTool(route.chatId,params.name,params.arguments??{},callSignal,route.extra?.authorize?tx=>route.extra!.authorize!('call',tx):undefined);
    calls.add(call);
    try{const output=await call;callSignal.throwIfAborted();await route.extra?.authorize?.('handoff');return typeof output==='string'?result(output,false):output;}
    finally{calls.delete(call);}
   }catch(error){
    return result(callSignal.aborted?'Bob tool call cancelled':error instanceof Error?error.message:'Bob tool call failed',true);
   }finally{
    clearInterval(timer);
    route.running.delete(id);
   }
  });
  try{
   await mcp.connect(transport);
   const headers=new Headers();
   for(const [name,value] of Object.entries(request.headers)){
    if(typeof value==='string')headers.set(name,value);
   }
   const result=await transport.handleRequest(new Request(`http://${HOST}${PATH}`,{method:'POST',headers}),{parsedBody:body});
   response.writeHead(result.status,Object.fromEntries(result.headers));
   if(result.body){
    response.flushHeaders();
    await pipeline(result.body,response,{signal:route.lifetime.signal});
   }else response.end();
  }finally{
   await mcp.close();
  }
 }

 const server=createServer((request,response)=>{
  void handle(request,response).catch(()=>{
   if(response.destroyed)return;
   if(response.headersSent)response.destroy();
   else rpcError(response,500,-32603,'Internal MCP bridge error');
  });
 });
 server.keepAliveTimeout=95_000;
 // Long-running Bob MCP tools (e.g. agent_dispatch, builds) are bounded by
 // route.lifetime and turn timeouts, not Node's 5-minute default requestTimeout.
 server.requestTimeout=0;

 function listen(){
  if(listening)return listening;
  listening=once(server,'listening').then(()=>{
   const address=server.address();
   if(!address||typeof address==='string')throw Error('Local MCP bridge has no TCP address');
   return address.port;
  });
  server.listen(0,HOST);
  return listening;
 }

 async function registerChat(chatId:ConversationId,extra?:LocalMcpTools):Promise<LocalMcpSession>{
  if(closing)throw Error('Local MCP bridge closed');
  const port=await listen();
  if(closing)throw Error('Local MCP bridge closed');
  let closed=false;
  function register(){
   const token=Buffer.from(randomBytes(32).toString('base64url'));
   const route:Route={chatId,extra,lifetime:new AbortController(),running:new Map()};
   routes.set(token,route);
   const servers:LocalMcpSession['servers']=[{type:'http',name:NAME,url:`http://${HOST}:${port}${PATH}`,headers:[{name:'Authorization',value:`Bearer ${token}`}]}];
   return {token,route,servers};
  }
  let current=register();
  return {
   get servers(){return current.servers;},
   listedWithin(since:number,_limit:number){
    const at=current.route.listedAt;
    return at!==undefined&&at>=since;
   },
   dropped(sentAt:number,limit:number){
    const at=current.route.listedAt;
    return at===undefined&&Date.now()>=sentAt+limit;
   },
   async waitForList(sentAt:number,limit:number,signal:AbortSignal){
    const {route}=current;
    if(route.listedAt!==undefined||Date.now()>=sentAt+limit)return;
    const timer=new AbortController();
    const listed=new Promise<void>(resolve=>{route.listed=resolve;});
    const deadline=delay(sentAt+limit-Date.now(),undefined,{signal:AbortSignal.any([signal,timer.signal,route.lifetime.signal])});
    try{await Promise.race([listed,deadline]);}
    finally{route.listed=undefined;timer.abort();}
   },
   renew(){
    if(closed||closing)throw Error('Local MCP session closed');
    revoke(current.token,current.route);
    current=register();
    return current.servers;
   },
   hasActiveCalls(){
    return !closed&&!closing&&current.route.running.size>0;
   },
   suspend(){
    if(closed||closing)return;
    for(const running of current.route.running.values())running.abort();
    current.route.running.clear();
    current.route.extra=IDLE_LOCKED_TOOLS;
   },
   rebind(nextExtra:LocalMcpTools){
    if(closed||closing)throw Error('Local MCP session closed');
    current.route.extra=nextExtra;
   },
   close(){closed=true;revoke(current.token,current.route);},
  };
 }

 return {registerChat,close:()=>closing??=(async()=>{
  for(const [token,route] of routes)revoke(token,route);
  if(listening&&await listening.catch(()=>undefined)){
   const stopped=server[Symbol.asyncDispose]();
   server.closeAllConnections();
   await stopped;
  }
  await Promise.allSettled(calls);
 })()};
}

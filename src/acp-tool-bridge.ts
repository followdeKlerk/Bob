import type {Conversation,Harness,JsonObject,Tx} from '@earendil-works/pi-durable';
import {AssistantEntry,LiveDoc,ToolTask} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx,withAbortSignal} from '@earendil-works/chord/context';
import type {CallToolResult} from '@modelcontextprotocol/server';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {AgentRunLedger} from './agent-run-ledger.js';
import {AcpAuthority,bindAcpTools,isHostAcpCall,readAcpMailboxReceipt,readAcpOwnerReceipt,registerAcpCall} from './acp-authority.js';
import type {AcpMailbox} from './acp-session-driver.js';
import type {CatalogueHandoffFence} from './agent-catalogue-fence.js';
import type {LocalMcpBridge,LocalMcpSession,LocalMcpTools} from './local-mcp-bridge.js';
import type {AssistantMessage} from '@earendil-works/pi-ai';

type Agent=Awaited<ReturnType<Conversation['agent']>>;
type Touchable={touch?:()=>void};

/** Per-turn Bob tools for an ACP CLI. The phone cannot call this, and the bearer never leaves the mailbox. */
export function createAcpToolBridge(input:{
 chat:Conversation;
 getHarness:()=>Harness;
 run:{id:string;requestId:string};
 signal:AbortSignal;
 check:()=>void;
 prompting:()=>boolean;
 promptDone:()=>boolean;
 bridge?:LocalMcpBridge;
 catalogueFence?:CatalogueHandoffFence;
 noteBearer:(token:string)=>void;
 toolMessage:(name:string,callId:string,args:JsonObject)=>AssistantMessage;
 onAgent:(agent:Agent)=>void;
 sameTurn:(tx:Tx)=>Promise<boolean>;
}){
 let session:LocalMcpSession|undefined;
 const calls=new Set<Promise<unknown>>();
 let usedMemory=false;

 async function proveResult(tx:Tx,task:Awaited<ReturnType<Tx['createTask']>>){
  const native=await tx.task(task);
  if(!native||native.state.status!=='terminal'||native.state.outcome.status!=='completed')throw Error('ACP tool not completed');
  const doc=await tx.doc(AcpAuthority,native.conversationId);
  const slot=doc.calls[String(task)];
  const receipt=doc.receipt;
  if(receipt){
   if(doc.active!==receipt.runId||slot?.runId!==receipt.runId||!isHostAcpCall(receipt.runId,task,slot)||!await readAcpOwnerReceipt(tx,native.conversationId,receipt.requestId))throw Error('ACP handoff authority expired');
   return {...receipt};
  }
  const mailbox=doc.mailbox;
  if(!mailbox||doc.active!==mailbox.runId||slot?.runId!==mailbox.runId||!isHostAcpCall(mailbox.runId,task,slot)||!await readAcpMailboxReceipt(tx,native.conversationId,mailbox.requestId))throw Error('ACP handoff authority expired');
  return undefined;
 }

 async function runUtility(client:Touchable,name:string,args:unknown,signal:AbortSignal):Promise<CallToolResult>{
  input.check();
  signal.throwIfAborted();
  if(!input.prompting()||input.promptDone())throw Error('No active ACP prompt');
  if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Expected tool arguments object');
  if(name.startsWith('hindsight_'))usedMemory=true;
  signal=AbortSignal.any([signal,input.signal]);
  const toolContext=withAbortSignal(signal,ctx);
  const callId=randomUUID();
  const taskId=await input.chat.commit(async tx=>{
   const authority=await tx.doc(AcpAuthority,input.chat.id);
   input.check();
   signal.throwIfAborted();
   if(input.promptDone())throw Error('ACP prompt ended');
   if(!await input.sameTurn(tx)||authority.active!==input.run.id||(!await readAcpOwnerReceipt(tx,input.chat.id,input.run.requestId)&&!await readAcpMailboxReceipt(tx,input.chat.id,input.run.requestId)))throw Error('ACP tool authority expired');
   const entry=await tx.appendEntry(AssistantEntry,input.chat.id,{model:[input.toolMessage(name,callId,args as JsonObject)]});
   const task=await tx.createTask(ToolTask,{kind:'model',assistant:entry.id,callId},{ownership:{kind:'conversation'},abandonOnRestart:true});
   registerAcpCall(input.run.id,task,{name,callId,assistant:entry.id});
   authority.calls[String(task)]={runId:input.run.id,name,callId,assistant:entry.id};
   return task;
  },toolContext);
  const touchTimer=setInterval(()=>{client.touch?.();},30_000);
  touchTimer.unref();
  try{
   const task=await input.getHarness().waitForTask(taskId,toolContext);
   if(task.state.outcome.status!=='completed'){
    const outcomeError=(task.state.outcome as {error?:{message?:unknown}}).error?.message;
    const detail=typeof outcomeError==='string'&&outcomeError.trim()?`: ${outcomeError.trim().slice(0,240)}`:'';
    throw Error(`Bob tool ${name} ${task.state.outcome.status}${detail}`);
   }
   const result=task.state.outcome.result;
   if(result?.kind!=='model')throw Error('Bob tool did not return a result');
   const entry=await input.chat.commit(tx=>tx.entry(result.entryId),toolContext);
   const output=entry?.model?.find(message=>message.role==='toolResult');
   if(!output||output.role!=='toolResult'||output.toolCallId!==callId||output.toolName!==name)throw Error('Bob tool result is unavailable');
   await input.chat.commit(tx=>proveResult(tx,taskId),toolContext);
   if(name==='agent_dispatch'&&!output.isError){
    while(true){
     input.check();signal.throwIfAborted();
     const report=await input.chat.commit(async tx=>{
      const scope=await tx.doc(AcpAuthority,input.chat.id);
      if(scope.active!==input.run.id||!await readAcpOwnerReceipt(tx,input.chat.id,input.run.requestId))throw Error('ACP dispatch handoff expired');
      const edge=(await tx.doc(AgentRunLedger,input.chat.id)).root?.edges[String(taskId)];
      if(!edge||edge.parentTask!==taskId||edge.parent!==input.chat.id||!edge.reporter)throw Error('ACP dispatch receipt missing');
      const receipt=await tx.submissionByRequest(input.chat.id,`agent-run-report:${edge.reporter}`);
      if(receipt?.type==='write'&&receipt.status==='done'&&edge.status==='settled'){
       const reported=await tx.entry(receipt.entry);
       if(reported?.kind!=='bob.agent-run-report'||reported.byTaskId!==edge.reporter)throw Error('ACP reporter proof denied');
       return (reported.data as {text:string}).text;
      }
      const reporter=await tx.task(edge.reporter);
      if(reporter?.state.status==='terminal'){
       const outcomeError=(reporter.state.outcome as {error?:{message?:unknown}}).error?.message;
       const failure=edge.child?(await tx.doc(LiveDoc,edge.child)).runFailure:undefined;
       const childDetail=[failure?.reason,failure?.detail?.trim()].filter(Boolean).join(': ');
       const detail=typeof outcomeError==='string'&&outcomeError.trim()?outcomeError.trim():childDetail;
       throw Error(detail?`Agent did not return a result: ${detail.slice(0,240)}`:'Agent did not return a result');
      }
      return undefined;
     },toolContext);
     if(report!==undefined)return {content:[{type:'text',text:report}],isError:false};
     await delay(25,undefined,{signal});
    }
   }
   if(name==='agent_catalogue'&&!output.isError){
    const proof=await input.chat.commit(tx=>proveResult(tx,taskId),toolContext);
    if(!proof)throw Error('ACP handoff authority expired');
    return {content:[{type:'text',text:input.catalogueFence!.revealAcp(output.content[0]?.type==='text'?output.content[0].text:'',input.chat.id,taskId,proof)}],isError:false};
   }
   return {content:output.content.map(block=>block.type==='image'
    ?{type:'image',data:block.data,mimeType:block.mimeType}
    :{type:'text',text:block.text}),isError:output.isError};
  }finally{
   clearInterval(touchTimer);
   if(signal.aborted)await input.getHarness().abortTask(taskId,ctx);
  }
 }

 async function buildUtilityTools(client:Touchable):Promise<LocalMcpTools>{
  const agent=await input.chat.agent(ctx);
  input.onAgent(agent);
  bindAcpTools(input.run.id,agent.callable);
  const available=agent.tools.filter(tool=>tool.name!=='list_agents'&&tool.name!=='send_agent_message');
  const authorize:NonNullable<LocalMcpTools['authorize']>=async(phase,transaction)=>{
   const prove=async(tx:Tx)=>{
    input.check();
    const scope=await tx.doc(AcpAuthority,input.chat.id);
    if(scope.active!==input.run.id||!await input.sameTurn(tx)||(!await readAcpOwnerReceipt(tx,input.chat.id,input.run.requestId)&&!await readAcpMailboxReceipt(tx,input.chat.id,input.run.requestId)))throw Error('ACP mailbox owner authority expired');
    if(phase!=='list'&&(!input.prompting()||input.promptDone()))throw Error('No active ACP prompt');
    input.check();
   };
   if(transaction)await prove(transaction);else await input.chat.commit(prove,ctx);
   input.check();
  };
  return {
   authorize,
   tools:available.map(({name,description,parameters})=>({name,description,inputSchema:{...parameters,type:'object'}})),
   callTool:(name,args,signal)=>{
    const call=runUtility(client,name,args,signal);
    calls.add(call);
    return call.finally(()=>calls.delete(call));
   },
  };
 }

 return {
  get usedMemory(){return usedMemory;},
  close(){session?.close();},
  detachForWarm(){session=undefined;},
  drain:async()=>{await Promise.allSettled(calls);},
  async rebind(client:Touchable,mailbox:AcpMailbox):Promise<AcpMailbox>{
   const utilityTools=await buildUtilityTools(client);
   input.check();
   for(const server of mailbox.servers())input.noteBearer(server.headers[0].value.slice(7));
   mailbox.rebind?.(utilityTools);
   return {
    servers:()=>mailbox.servers(),
    listedWithin:(since,limit)=>mailbox.listedWithin(since,limit),
    waitForList:(since,limit,signal)=>mailbox.waitForList(since,limit,signal),
    dropped:(since,limit)=>mailbox.dropped(since,limit),
    renew:()=>mailbox.renew(),
    suspend:()=>mailbox.suspend?.(),
    rebind:nextExtra=>mailbox.rebind?.(nextExtra),
    close:()=>mailbox.close(),
    drain:async()=>{await Promise.allSettled(calls);},
   };
  },
  async attach(client:Touchable):Promise<AcpMailbox|undefined>{
   const utilityTools=await buildUtilityTools(client);
   session=await input.bridge?.registerChat(input.chat.id,utilityTools);
   input.check();
   if(!session)return undefined;
   const current=session;
   return {
    servers(){
     const servers=current.servers;
     for(const server of servers)input.noteBearer(server.headers[0].value.slice(7));
     return servers;
    },
    listedWithin:(since,limit)=>current.listedWithin(since,limit),
    waitForList:(since,limit,signal)=>current.waitForList(since,limit,signal),
    dropped:(since,limit)=>current.dropped(since,limit),
    renew(){current.renew();},
    suspend(){current.suspend();},
    rebind(nextExtra){current.rebind(nextExtra);},
    close(){current.close();},
    drain:async()=>{await Promise.allSettled(calls);},
   };
  },
 };
}

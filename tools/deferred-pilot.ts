#!/usr/bin/env -S node --import tsx
/** Offline experiment only. No runtime integration, private APIs, provider calls or existing state. */
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels,createProvider} from '@earendil-works/pi-ai/models';
import {openAICompletionsApi} from '@earendil-works/pi-ai/api/openai-completions.lazy';
import {AgentDoc,Harness,createRegistry,defineExtension,defineTool,type AgentState,type AgentChange,type Conversation,type ConversationId} from '@earendil-works/pi-durable';
import {createToolSearchExtension} from '@earendil-works/pi-durable/tool-search';
import {createCodemodeExtension} from '@earendil-works/pi-durable/codemode';
import {openNodeSqliteStorage} from '@earendil-works/pi-durable/storage/sqlite/node';
import {CodemodeSandbox} from '@earendil-works/pi-codemode';
import * as schema from '@earendil-works/pi-schema';
import {createSkillTools} from '@bob-local/resources';
import {Library} from '@bob-local/core/documents';

/** Deliberately conservative admission: never reinterpret an existing direct-model selection. */
export function admitDeferredPilot(agent:Pick<AgentState,'modelTools'>){
 if(agent.modelTools!==undefined)throw Error('Deferred pilot refused: explicit modelTools may be widened by native search');
 return {productionActivation:false as const};
}
export const bytes=(value:unknown)=>Buffer.byteLength(typeof value==='string'?value:JSON.stringify(value),'utf8');
const names=(request:any)=>(request.tools??[]).map((tool:any)=>tool.function.name);
const system=(request:any)=>request.messages.filter((m:any)=>m.role==='system'||m.role==='developer').map((m:any)=>m.content).join('');
export function payload(body:string){
 const request=JSON.parse(body),text=system(request);
 const codemode=text.match(/<codemode>[\s\S]*?<\/codemode>/)?.[0]??'';
 return {requestBytes:bytes(body),toolsArrayJsonBytes:bytes(request.tools??[]),systemTextBytes:bytes(text),codemodeSectionBytes:bytes(codemode),toolNames:names(request)};
}
type Reply={name:string;args:Record<string,unknown>}|string;

/** Mock fetch is the entire provider transport: serialize with real Pi AI adapter; never open a socket. */
async function fixture(deferred:boolean,includeSearch=true){
 const dir=mkdtempSync(join(tmpdir(),'bob-deferred-pilot-')),sandbox=new CodemodeSandbox();
 const originalFetch=globalThis.fetch,requests:string[]=[],responses:Reply[]=[];
 let libraryId:ConversationId,executions=0;
 globalThis.fetch=(async(input:any,init:any)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  assert.equal(url,'https://deferred-pilot.invalid/v1/chat/completions','Offline transport refuses every other endpoint');
  assert.equal(init?.method,'POST');
  requests.push(String(init.body));
  const reply=responses.shift();assert.notEqual(reply,undefined,'Unexpected provider continuation');
  const delta=typeof reply==='string'?{role:'assistant',content:reply}:{role:'assistant',tool_calls:[{index:0,id:'pilot-call-'+requests.length,type:'function',function:{name:reply!.name,arguments:JSON.stringify(reply!.args)}}]};
  const frame=(delta:unknown,finish_reason:unknown)=>'data: '+JSON.stringify({id:'pilot',object:'chat.completion.chunk',created:1,model:'pilot',choices:[{index:0,delta,finish_reason}]})+'\n\n';
  return new Response(frame(delta,null)+frame({},typeof reply==='string'?'stop':'tool_calls')+'data: [DONE]\n\n',{status:200,headers:{'content-type':'text/event-stream'}});
 }) as typeof fetch;
 const models=createModels(),baseUrl='https://deferred-pilot.invalid/v1';
 models.setProvider(createProvider({id:'pilot',name:'Offline pilot mock',baseUrl,models:[{id:'pilot',name:'Pilot',provider:'pilot',api:'openai-completions',baseUrl,reasoning:false,input:['text'],contextWindow:200000,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false}}],auth:{apiKey:{name:'Mock',async check(){return {type:'api_key'};},async resolve(){return {auth:{apiKey:'synthetic'}};}}},api:openAICompletionsApi()}));
 const real=createSkillTools(()=>libraryId).find(tool=>tool.name==='skills_list')!;
 const skills={...real,...(deferred?{deferred:true as const}:{})};
 const other=defineTool({name:'pilot_other',description:'Other deferred synthetic pilot sentinel metadata.',parameters:schema.obj({},{open:true}),deferred:true,replay:'safe',execute:async()=>{executions++;return {output:[{type:'text',text:'sentinel'}]};}});
 const nested=defineTool({...other,name:'pilot_nested_only',callers:['tools'],description:'Nested-only synthetic pilot sentinel.'});
 const tools=defineExtension({name:'pilot-tools',tools:[skills,other,nested]});
 const code=createCodemodeExtension({sandbox}),search=createToolSearchExtension(),registry=createRegistry();
 for(const extension of [tools,code,search])registry.install(extension);
 const path=join(dir,'pilot.sqlite');
 async function open(){return Harness.open(await openNodeSqliteStorage(path),{models,registry,settings:{extensions:[tools,code,...(includeSearch?[search]:[])]}},ctx);}
 let harness:Harness;
 try{harness=await open();libraryId=(await harness.root(ctx)).id;await(await harness.root(ctx)).commit(async tx=>{await tx.doc(Library,libraryId);},ctx);}
 catch(error){globalThis.fetch=originalFetch;await sandbox.close();rmSync(dir,{recursive:true,force:true});throw error;}
 return {requests,tools,skills,other,nested,code,search,get harness(){return harness;},get executions(){return executions;},
  async chat(agent:AgentChange={}){return harness.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'pilot',modelId:'pilot'},...agent}},ctx);},
  async run(chat:Conversation,replies:Reply[]){responses.push(...replies);const start=requests.length;await(await chat.submit({type:'input',content:'Offline synthetic pilot'},ctx)).wait(ctx);await chat.waitForIdle(ctx);assert.equal(responses.length,0);return requests.slice(start);},
  async reopen(id:ConversationId){await harness.close(ctx);harness=await open();return (await harness.conversation(id,ctx))!;},
  async close(){try{await harness.close(ctx);}finally{try{await sandbox.close();}finally{globalThis.fetch=originalFetch;rmSync(dir,{recursive:true,force:true});}}},
 };
}
const offered=async(c:Conversation)=>(await c.agent(ctx)).tools.map(t=>t.name);
const callable=async(c:Conversation)=>(await c.agent(ctx)).callable.map(t=>t.name);
const results=async(c:Conversation)=>(await c.entries({order:'ascending'},200,undefined,ctx)).items.flatMap(e=>e.model??[]).filter(m=>m.role==='toolResult');

export async function runDeferredPilot(){
 // Keep eager/deferred registration order and search overhead identical to isolate deferred flag.
 let eager:any,deferred:any,continuation:any,reopened:any,beforeSearch:any;
 const baseline=await fixture(false,false);
 try{beforeSearch=payload((await baseline.run(await baseline.chat(),['FIRST_OK']))[0]);}finally{await baseline.close();}
 for(const flag of [false,true]){
  const f=await fixture(flag);
  try{
   const c=await f.chat();admitDeferredPilot({});
   const initial=(await f.run(c,['FIRST_OK']))[0];
   assert.equal(names(JSON.parse(initial)).includes('skills_list'),!flag);
   if(flag)assert.equal(system(JSON.parse(initial)).includes('skills_list'),false,'Native codemode omits deferred declarations');
   if(!flag){eager=payload(initial);continue;}
   deferred=payload(initial);
   const requests=await f.run(c,[{name:'tool_search',args:{query:'skills_list',limit:1}},{name:'skills_list',args:{}},'DONE']);
   assert.equal(requests.length,3);
   assert.equal(names(JSON.parse(requests[0])).includes('skills_list'),false);
   assert.equal(names(JSON.parse(requests[1])).includes('skills_list'),true);
   const output=(await results(c)).find(m=>m.toolName==='skills_list');assert.ok(output&&!output.isError);
   assert.match(JSON.stringify(output.content),/total/);
   const searchResult=(await results(c)).find(m=>m.toolName==='tool_search');
   assert.deepEqual((searchResult?.details as any)?.loaded,['skills_list']);
   continuation=requests.map(payload);
   const snapshot=await f.harness.snapshot(AgentDoc,c.id,ctx),restored=await f.reopen(c.id);
   assert.deepEqual(await f.harness.snapshot(AgentDoc,c.id,ctx),snapshot);
   assert.ok((await offered(restored)).includes('skills_list'));
   reopened=payload((await f.run(restored,['REOPEN_OK']))[0]);
  }finally{await f.close();}
 }
 const boundaries:any[]=[];
 const f=await fixture(true);
 try{
  // Diagnostic only: deliberately bypass admission to observe upstream semantics; never call leaked tool.
  const c=await f.chat({modelTools:[f.code.tools!.find(t=>t.name==='codemode')!,f.search.tools![0]]});
  assert.throws(()=>admitDeferredPilot({modelTools:['codemode','tool_search']}),/refused/);
  assert.ok((await callable(c)).includes('skills_list'));
  assert.deepEqual(await offered(c),['codemode','tool_search']);
  const nestedRequests=await f.run(c,[{name:'codemode',args:{code:'text(await tools.skills_list({}));'}},'NESTED_OK']);
  assert.equal((await results(c)).find(m=>m.toolName==='codemode')?.isError,false);
  assert.deepEqual(await offered(c),['codemode','tool_search'],'Nested call does not load direct schema');
  assert.doesNotMatch(system(JSON.parse(nestedRequests[0])),/skills_list/);
  await f.run(c,[{name:'tool_search',args:{query:'skills_list',limit:1}},'STOP_AFTER_PROBE']);
  assert.ok((await offered(c)).includes('skills_list'),'Native search widens explicit modelTools array');
  const restored=await f.reopen(c.id);assert.ok((await offered(restored)).includes('skills_list'));
  boundaries.push({case:'explicit modelTools array omits skills_list; still callable through codemode',native:'WIDENED direct model surface and persisted on reopen',pilot:'REFUSED before activation'});
  // Object removal also fails as a discovery boundary: native addTools lifts removal.
  const removed=await f.chat({modelTools:{remove:[f.skills,f.other]}});
  await f.run(removed,[{name:'tool_search',args:{query:'pilot_other',limit:1}},'STOP_AFTER_PROBE']);
  assert.equal((await offered(removed)).includes('pilot_other'),true);
  assert.deepEqual(((await results(removed)).find(m=>m.toolName==='tool_search')?.details as any).loaded,['pilot_other']);
  assert.throws(()=>admitDeferredPilot({modelTools:{remove:['skills_list','pilot_other']}}),/refused/);
  boundaries.push({case:'modelTools.remove',native:'WIDENED: search lifts explicit remove and exposes direct schema',pilot:'REFUSED'});
  const scoped=await f.chat({tools:[f.code.tools!.find(t=>t.name==='codemode')!,f.search.tools![0],f.skills]});
  assert.equal((await callable(scoped)).includes('pilot_other'),false);
  await f.run(scoped,[{name:'tool_search',args:{query:'pilot_other',limit:1}},'SCOPE_OK']);
  assert.deepEqual(((await results(scoped)).find(m=>m.toolName==='tool_search')?.details as any).loaded,[]);
  assert.equal((await offered(scoped)).includes('pilot_other'),false);
  boundaries.push({case:'exact tools scope',native:'Out-of-scope deferred tool absent from search, callable and offered surfaces',pilot:'PASS'});
  const ext=await f.chat({extensions:[f.code,f.search]});
  await f.run(ext,[{name:'tool_search',args:{query:'skills_list',limit:1}},'EXTENSION_OK']);
  assert.deepEqual(((await results(ext)).find(m=>m.toolName==='tool_search')?.details as any).loaded,[]);
  boundaries.push({case:'exact extensions scope',native:'Excluded resource extension is not searched',pilot:'PASS'});
  const callers=await f.chat();
  await f.run(callers,[{name:'tool_search',args:{query:'pilot_nested_only',limit:1}},'CALLERS_OK']);
  assert.equal(((await results(callers)).find(m=>m.toolName==='tool_search')?.details as any).loaded.includes('pilot_nested_only'),false);
  assert.equal((await offered(callers)).includes('pilot_nested_only'),false);
  assert.ok((await callable(callers)).includes('pilot_nested_only'));
  boundaries.push({case:'callers tools only',native:'Nested-only tool callable but never searched/offered directly',pilot:'PASS'});
  // Discovery is broader than one selected pilot tool unless enabled tools are strictly scoped.
  const broad=await f.chat();
  await f.run(broad,[{name:'tool_search',args:{query:'pilot_other',limit:1}},'STOP_AFTER_PROBE']);
  assert.ok((await offered(broad)).includes('pilot_other'));
  assert.equal(f.executions,0,'No diagnostic sentinel executes');
  boundaries.push({case:'other enabled deferred tool',native:'Search loads pilot_other, not just skills_list',pilot:'Not a single-tool allowlist; global activation blocked'});
 }finally{await f.close();}
 return {formatVersion:1,productionActivation:false,safeGlobally:false,verdict:'DO NOT activate globally: native search widens explicit modelTools arrays/removals and discovers all enabled deferred tools. Admission rejects every explicit modelTools filter.',measurement:{kind:'Actual UTF-8 JSON request body produced by public Pi AI OpenAI-completions adapter and intercepted by in-memory fetch mock',tokenizer:'None; bytes are exact, not tokens, billing, latency or quality',comparison:'Same native harness, search installed in both arms, only skills_list deferred flag differs; no prior history in either first request',eagerWithoutSearchFirst:beforeSearch,eagerFirst:eager,deferredFirst:deferred,searchInstallationRequestBytes:eager.requestBytes-beforeSearch.requestBytes,netFirstRequestBytesSavedIncludingSearch:beforeSearch.requestBytes-deferred.requestBytes,savedRequestBytes:eager.requestBytes-deferred.requestBytes,savedToolsArrayJsonBytes:eager.toolsArrayJsonBytes-deferred.toolsArrayJsonBytes,savedSystemTextBytes:eager.systemTextBytes-deferred.systemTextBytes,loadAndContinuation:continuation,reopened},boundaries,limitations:['Offline synthetic ownerless native harness, not full Bob production composition or mobile owner/delegation hooks.','Real Bob skills_list implementation reads empty disposable Library; no user state or mutation.','Native codemode excludes deferred tools from inline declarations even after direct loading; deferred tools remain callable via tools/searchTools. Tool JSON and system text are measured separately; total request delta also includes escaped JSON overhead.','The reported 36,455 tool / 29,365 system bytes are full Bob baseline, NOT this small fixture. No full-runtime reduction percentage claimed.','Isolated deferred-flag comparison has search in both arms; a third eager arm without search measures net first-request savings including search installation. This is not the full Bob runtime.','Continuation includes accumulated tool history and its own requests; savings are first-payload only, not whole-task totals.','Completed branch reopened from disposable SQLite. No crash-in-flight, compaction, fork, multiple provider adapters or concurrent catalog mutation tested.','Mock fetch temporarily overrides global fetch; run this offline pilot serially in its own process.']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const report=await runDeferredPilot();
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));
}

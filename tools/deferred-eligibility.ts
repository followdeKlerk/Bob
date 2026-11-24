#!/usr/bin/env -S node --import tsx
/** Synthetic, offline investigation. Deliberately NOT imported by Bob production. */
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels,createProvider} from '@earendil-works/pi-ai/models';
import {openAICompletionsApi} from '@earendil-works/pi-ai/api/openai-completions.lazy';
import {AgentDoc,Harness,GenerationTask,ToolTask,hook,createRegistry,defineDoc,defineExtension,defineTool,type AgentChange,type AgentState,type Conversation,type ConversationId,type ToolExecutionApi} from '@earendil-works/pi-durable';
import {createToolSearchTool} from '@earendil-works/pi-durable/tool-search';
import {createCodemodeExtension} from '@earendil-works/pi-durable/codemode';
import {openNodeSqliteStorage} from '@earendil-works/pi-durable/storage/sqlite/node';
import {CodemodeSandbox} from '@earendil-works/pi-codemode';
import * as schema from '@earendil-works/pi-schema';

const target='eligible_read',other='unselected_read',nested='nested_read';
/** Discovery is metadata policy, NOT execution permission. No inherited default authority. */
const Eligibility=defineDoc<{eligible:string[];grants:string[];original:Exclude<AgentState['modelTools'],undefined>|null}>({kind:'experiment.deferred-eligibility',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({eligible:[],grants:[],original:null})});
export function directEligible(name:string,selection:AgentState['modelTools']|null){
 if(Array.isArray(selection))return selection.includes(name);
 return !selection?.remove?.includes(name);
}
const bytes=(s:unknown)=>Buffer.byteLength(typeof s==='string'?s:JSON.stringify(s),'utf8');
const offered=(s:string)=>((JSON.parse(s).tools??[]) as any[]).map(t=>t.function.name);
const measure=(body:string)=>({requestBytes:bytes(body),toolsArrayJsonBytes:bytes(JSON.parse(body).tools??[]),toolNames:offered(body)});
type Reply=string|{name:string;args:Record<string,unknown>};
const call=(name:string,args:Record<string,unknown>={})=>({name,args});
const discover=(name:string)=>call('tool_search',{query:name,limit:1});
function latch(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};}

async function fixture(deferred=true){
 const dir=mkdtempSync(join(tmpdir(),'bob-deferred-eligibility-')),sandbox=new CodemodeSandbox(),requests:string[]=[],replies:Reply[]=[],events:string[]=[],executions:string[]=[];
 const originalFetch=globalThis.fetch;
 const endpoint='https://deferred-eligibility.invalid/v1/chat/completions';
 globalThis.fetch=(async(input:any,init:any)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  assert.equal(url,endpoint,'No network allowed');assert.equal(init?.method,'POST');
  requests.push(String(init.body));events.push('transport');const reply=replies.shift();assert.notEqual(reply,undefined);
  const delta=typeof reply==='string'?{role:'assistant',content:reply}:{role:'assistant',tool_calls:[{index:0,id:'call-'+requests.length,type:'function',function:{name:reply!.name,arguments:JSON.stringify(reply!.args)}}]};
  const frame=(delta:unknown,finish_reason:unknown)=>'data: '+JSON.stringify({id:'mock',object:'chat.completion.chunk',created:1,model:'mock',choices:[{index:0,delta,finish_reason}]})+'\n\n';
  return new Response(frame(delta,null)+frame({},typeof reply==='string'?'stop':'tool_calls')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
 }) as typeof fetch;
 const models=createModels(),baseUrl='https://deferred-eligibility.invalid/v1';
 models.setProvider(createProvider({id:'mock',name:'Inert serializer fixture',baseUrl,models:[{id:'mock',name:'mock',provider:'mock',api:'openai-completions',baseUrl,reasoning:false,input:['text'],contextWindow:200000,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false}}],auth:{apiKey:{name:'Synthetic constant (no credential lookup)',async check(){return {type:'api_key'};},async resolve(){return {auth:{apiKey:'synthetic-not-a-credential'}};}}},api:openAICompletionsApi()}));
 const read=(name:string,onlyNested=false)=>defineTool({name,description:`Synthetic ${name} reads the fixed public fixture value, with exact execution permission.`,parameters:schema.obj({},{open:false}),...(deferred?{deferred:true as const}:{}),...(onlyNested?{callers:['tools'] as const}:{}),replay:'safe',async execute(_args,api,context){
  // A last-moment tool check is separate from discovery; no live resource or effect exists here.
  const policy=await api.snapshot(Eligibility,api.conversationId,context);
  if(!policy?.grants.includes(name))throw Error('Permission denied: no exact synthetic grant');
  executions.push(name);events.push('execute:'+name);return {output:[{type:'text' as const,text:'PUBLIC_SYNTHETIC_VALUE'}]};
 }});
 const a=read(target),b=read(other),n=read(nested,true),tools=defineExtension({name:'synthetic-tools',tools:[a,b,n]});
 const code=createCodemodeExtension({sandbox}),native=createToolSearchTool();
 let pause:ReturnType<typeof latch>|undefined,release:ReturnType<typeof latch>|undefined;
 const search=defineExtension({name:'filtered-native-search',tools:[defineTool({...native,async execute(args,api,context){
  const policy=await api.snapshot(Eligibility,api.conversationId,context),agent=await api.agent(context);
  const deferred=agent.deferred.filter(t=>policy?.eligible.includes(t.name)&&directEligible(t.name,policy.original));
  events.push('search:candidates:'+deferred.map(t=>t.name).join(','));
  // Public tool API is a spreadable object. Preserve native ranking/result/control behavior.
  return native.execute(args,{...api,agent:async()=>({...agent,deferred})} as ToolExecutionApi,context);
 }})],hooks:[hook(ToolTask,{
  async beforeTool(call,api,context){
   events.push('beforeTool:'+call.name);
   if(call.name==='codemode'||call.name==='tool_search')return;
   const policy=await api.snapshot(Eligibility,api.conversationId,context);
   if(!policy?.grants.includes(call.name))return {block:'No exact synthetic execution grant'};
  },
  async afterTool(call,result){
   events.push('afterTool:'+call.name);
   if(call.name==='tool_search'&&pause&&release){const gate=release;pause.resolve();await gate.promise;}
   return result;
  },
 }),hook(GenerationTask,{beforeProviderRequest(request){events.push('beforeProviderRequest');assert.equal(request.model.api,'openai-completions');return undefined;}})]});
 const registry=createRegistry();for(const e of [tools,code,search])registry.install(e);
 async function open(){return Harness.open(await openNodeSqliteStorage(join(dir,'isolated.sqlite')),{models,registry,settings:{extensions:[tools,code,search]}},ctx);}
 let harness:Harness;
 try{harness=await open();}catch(error){globalThis.fetch=originalFetch;await sandbox.close();rmSync(dir,{recursive:true,force:true});throw error;}
 const f={requests,events,executions,a,b,n,code,search,tools,get harness(){return harness;},
  async chat(agent:AgentChange={},eligible=[target],grants=[target,nested]){
   const c=await harness.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'mock',modelId:'mock'},...agent}},ctx);
   const original=(await harness.snapshot(AgentDoc,c.id,ctx))?.modelTools??null;
   await c.commit(async tx=>{const p=await tx.doc(Eligibility,c.id);p.eligible=[...eligible];p.grants=[...grants];p.original=original;},ctx);return c;
  },
  async run(c:Conversation,script:Reply[]){replies.push(...script);const start=requests.length;await(await c.submit({type:'input',content:'Synthetic public fixture only'},ctx)).wait(ctx);await c.waitForIdle(ctx);assert.equal(replies.length,0);return requests.slice(start);},
  async reopen(id:ConversationId){await harness.close(ctx);harness=await open();return (await harness.conversation(id,ctx))!;},
  async results(c:Conversation){return (await c.entries({order:'ascending'},200,undefined,ctx)).items.flatMap(e=>e.model??[]).filter(m=>m.role==='toolResult');},
  gate(){pause=latch();release=latch();return {entered:pause.promise,release:()=>{release!.resolve();pause=undefined;}};},
  async close(){try{await harness.close(ctx);}finally{try{await sandbox.close();}finally{globalThis.fetch=originalFetch;rmSync(dir,{recursive:true,force:true});}}},
 };
 return f;
}

export async function runDeferredEligibility(){
 const evidence:any[]=[];let eager:any,initial:any,continuation:any,reopened:any;
 const baseline=await fixture(false);
 try{eager=measure((await baseline.run(await baseline.chat(),['END']))[0]);}finally{await baseline.close();}
 const f=await fixture();
 try{
  const c=await f.chat(),initialBody=(await f.run(c,['END']))[0];initial=measure(initialBody);
  assert.equal(initial.toolNames.includes(target),false);
  let resolved=await c.agent(ctx);assert.ok(resolved.callable.some(t=>t.name===target));
  // Hidden tool is still callable through code mode, but only with an independent exact grant.
  await f.run(c,[call('codemode',{code:'text(await tools.eligible_read({}));'}),'END']);
  assert.equal(f.executions.filter(n=>n===target).length,1);
  assert.equal((await c.agent(ctx)).tools.some(t=>t.name===target),false);
  const wire=await f.run(c,[discover(target),call(target),'END']);continuation=wire.map(measure);
  assert.equal(offered(wire[0]).includes(target),false);assert.equal(offered(wire[1]).includes(target),true);
  assert.ok((await f.results(c)).some(r=>r.toolName===target&&!r.isError));
  assert.equal(f.executions.filter(n=>n===target).length,2);
  evidence.push({case:'discovery and exact execution',outcome:'PASS: hidden but nested-callable with separate grant; native discovery loads only eligible_read; actual direct execution succeeds'});
  await f.run(c,[discover(other),call('codemode',{code:'text(await tools.unselected_read({}));'}),'END']);
  assert.ok((await c.agent(ctx)).callable.some(t=>t.name===other));
  assert.equal((await c.agent(ctx)).tools.some(t=>t.name===other),false);assert.equal(f.executions.includes(other),false);
  evidence.push({case:'other enabled deferred tool',outcome:'PASS: still callable in native scope, excluded from filtered discovery and execution denied without exact grant'});
  const restored=await f.reopen(c.id);reopened=measure((await f.run(restored,['END']))[0]);
  assert.ok(reopened.toolNames.includes(target));
  const p=await f.harness.snapshot(Eligibility,c.id,ctx);assert.deepEqual(p?.eligible,[target]);
  evidence.push({case:'restart',outcome:'PASS: completed SQLite reopen preserves original eligibility and direct load'});
  const array=await f.chat({modelTools:[f.code.tools![0],f.search.tools![0]]});
  const beforeArray=await f.harness.snapshot(AgentDoc,array.id,ctx);
  const arrayWire=await f.run(array,[discover(target),'END']);
  assert.equal(offered(arrayWire[1]).includes(target),false);assert.deepEqual(await f.harness.snapshot(AgentDoc,array.id,ctx),beforeArray);
  evidence.push({case:'explicit modelTools array',outcome:'PASS: omitted target never discovered; stored selection unchanged'});
  const removed=await f.chat({modelTools:{remove:[f.a]}}),beforeRemove=await f.harness.snapshot(AgentDoc,removed.id,ctx);
  await f.run(removed,[discover(target),'END']);assert.deepEqual(await f.harness.snapshot(AgentDoc,removed.id,ctx),beforeRemove);
  evidence.push({case:'explicit modelTools.remove',outcome:'PASS: removed target never discovered; stored selection unchanged'});
  const selected=await f.chat({modelTools:[f.code.tools![0],f.search.tools![0],f.a]});
  assert.ok(offered((await f.run(selected,[call(target),'END']))[0]).includes(target));
  const scoped=await f.chat({tools:[f.code.tools![0],f.search.tools![0]]});
  await f.run(scoped,[discover(target),'END']);assert.equal((await scoped.agent(ctx)).callable.some(t=>t.name===target),false);
  const ext=await f.chat({extensions:[f.code,f.search]});await f.run(ext,[discover(target),'END']);
  assert.equal((await ext.agent(ctx)).tools.some(t=>t.name===target),false);
  const nestedOnly=await f.chat({},[nested]);await f.run(nestedOnly,[discover(nested),'END']);
  assert.equal((await nestedOnly.agent(ctx)).tools.some(t=>t.name===nested),false);
  evidence.push({case:'tools/extensions/callers scope',outcome:'PASS: native enabled scope intersected with eligibility; nested-only never offered'});
  // Permission is deliberately absent although discovery is allowed. No authorization from loading.
  const denied=await f.chat({},[target],[]),count=f.executions.length;
  await f.run(denied,[discover(target),call(target),'END']);assert.equal(f.executions.length,count);
  assert.ok((await f.results(denied)).some(r=>r.toolName===target&&r.isError));
  await denied.commit(async tx=>{(await tx.doc(Eligibility,denied.id)).grants=[target];},ctx);
  await f.run(denied,[call(target),'END']);assert.equal(f.executions.length,count+1);
  await denied.commit(async tx=>{(await tx.doc(Eligibility,denied.id)).grants=[];},ctx);
  await f.run(denied,[call(target),'END']);assert.equal(f.executions.length,count+1);
  evidence.push({case:'permission absent/granted/revoked',outcome:'PASS: loading is not permission; exact grant enables one execution, revocation denies subsequent call'});
  // Remove a loaded tool at an idle boundary: no pending load to reintroduce it.
  await restored.configure({tools:{remove:[f.a]}},ctx);
  const changed=await f.run(restored,[discover(target),call(target),'END']);
  assert.ok(changed.every(body=>!offered(body).includes(target)));
  evidence.push({case:'idle scope change',outcome:'PASS: completed removal excludes loaded target and later discovery'});
  // A captured baseline also cannot stand in for later modelTools policy changes.
  const edited=await f.chat();await edited.configure({modelTools:{remove:[f.a]}},ctx);
  const editedWire=await f.run(edited,[discover(target),'END']);
  assert.ok(offered(editedWire[1]).includes(target));
  evidence.push({case:'idle modelTools policy change',outcome:'REJECT: capturing original eligibility preserves initial filters but does not enforce subsequent modelTools.remove; native load lifts the new removal'});
  // Fork inherits native model selection, but application policy defaults deny (fork: initial).
  const entries=(await selected.entries({order:'ascending'},200,undefined,ctx)).items;
  const child=await selected.fork(entries.at(-1)!.id,{ownership:{kind:'ownerless'}},ctx),prior=f.executions.length;
  await f.run(child,[call(target),'END']);assert.equal(f.executions.length,prior);
  assert.ok((await f.results(child)).some(r=>r.toolName===target&&r.isError));
  evidence.push({case:'fork child',outcome:'PASS: inherited direct schema does not inherit policy grants; execution fails closed'});
  // Deterministic TOCTOU: native search result is approved, then owner scope revokes before addTools commit.
  const racing=await f.chat(),gate=f.gate(),raceExecutions=f.executions.length,running=f.run(racing,[discover(target),call(target),'END']);
  try{
   await gate.entered;
   await racing.configure({tools:{remove:[f.a]},modelTools:{remove:[f.a]}},ctx);
   await racing.commit(async tx=>{(await tx.doc(Eligibility,racing.id)).grants=[];},ctx);
   const revoked=await f.harness.snapshot(AgentDoc,racing.id,ctx);
   assert.deepEqual(revoked?.tools,{remove:[target]});assert.deepEqual(revoked?.modelTools,{remove:[target]});
  }finally{gate.release();}
  const raced=await running,after=await f.harness.snapshot(AgentDoc,racing.id,ctx);
  assert.ok(offered(raced[1]).includes(target),'Diagnostic: pending native addTools undoes scope revocation');
  assert.deepEqual(after?.tools,{remove:[]});assert.deepEqual(after?.modelTools,{add:[target]});
  assert.equal(f.executions.length,raceExecutions,'Separate execution permission still fails closed despite scope widening');
  assert.ok((await f.results(racing)).some(r=>r.toolName===target&&r.isError));
  evidence.push({case:'in-flight scope revocation race',outcome:'REJECT: pending control.addTools removes BOTH tools.remove and modelTools.remove after revocation; next serialized request offers revoked target. Separate revoked execution grant still blocks its attempted execution',before:{tools:{remove:[target]},modelTools:{remove:[target]}},after:{tools:after?.tools,modelTools:after?.modelTools},wire:raced.map(measure)});
  assert.ok(f.events.indexOf('beforeProviderRequest')<f.events.indexOf('transport'));
  return {formatVersion:1,productionActivation:false,verdict:'REJECT global integration: public native control.addTools is not conditional on current scope; filtering candidates and tool-result hooks cannot atomically preserve concurrent revocation.',evidence,serializedRequests:{initial:initialBody,discoveryAndExecution:wire,revocationRace:raced},measurement:{kind:'Exact UTF-8 OpenAI-completions serialized request bodies via inert fetch',eagerFirst:eager,deferredFirst:initial,savedFirstRequestBytes:eager.requestBytes-initial.requestBytes,continuation,reopened,continuationTotalRequestBytes:continuation.reduce((s:number,r:any)=>s+r.requestBytes,0),networkCalls:0,paidCalls:0,actualProviderCost:0,tokens:'Not measured; no tokenizer or model inference'},sequencing:{firstEvents:f.events.slice(0,35),native:'prepare request -> beforeProviderRequest -> inert transport -> beforeTool -> native filtered search -> afterTool -> settle result -> generation addTools commit -> next provider request'},limitations:['Synthetic ownerless public Durable harness; no Bob runtime/owner/delegation authorization tested.','Only OpenAI-completions serializer; code mode uses native sandbox. No live data, dependencies, credentials or production changes.','Normal SQLite close/reopen and conversation fork tested; no process-kill recovery, task-owned child creation, compaction, provider retry, catalog replacement or multi-process race proof.','Before-tool hook and tool-local checks fail closed on absent grants, but are not an atomic permission/effect boundary for real external side effects.','Hook removal via extension changes and stale tool metadata require separate integration protection; prototype is not a reusable security boundary.','Race is deliberately reproduced, not patched: no public hook runs inside the native addTools transaction. A provider filter alone would hide a schema, not undo persisted scope widening or nested-call authority.']};
 }finally{await f.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const report=await runDeferredEligibility();if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}

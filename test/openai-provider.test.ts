import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {createModels,getSupportedThinkingLevels,calculateCost} from '@earendil-works/pi-ai/models';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {bobOpenAIProvider,terraModel,astra63Model} from '../src/openai-provider.js';
import {parseCatalog} from '../src/remote-model-catalog.js';
import {backupState,restoreState} from '../src/recovery.js';
import {createBackendModels} from '../src/runtime.js';
import {State} from '../src/state.js';
import {saveDelegationConfig,readDelegationConfig} from '../src/delegation-config.js';

test('official Terra entry retains native identity, metadata, authentication, dispatch and all model types',async()=>{
 const upstream=openaiProvider(),provider=bobOpenAIProvider(upstream);
 assert.equal(provider.auth,upstream.auth);assert.equal(provider.stream,upstream.stream);assert.equal(provider.streamSimple,upstream.streamSimple);
 assert.equal(provider.filterAllModels,upstream.filterAllModels);assert.equal(provider.classify,upstream.classify);
 const models=createModels({authContext:{env:async name=>name==='OPENAI_API_KEY'?'fixture-not-a-real-key':undefined,fileExists:async()=>false}});models.setProvider(provider);
 const terra=models.getModel('openai',terraModel.id)!;assert.ok(terra);assert.ok((await models.getAvailable('openai')).some(m=>m.id===terra.id));
 assert.deepEqual(getSupportedThinkingLevels(terra),['off','low','medium','high','xhigh','max']);
 assert.deepEqual(terra.input,['text','image']);assert.equal(terra.api,'openai-responses');assert.equal(terra,upstream.getModels().find(m=>m.id===terra.id));assert.equal(terra.contextWindow,272000);assert.equal(terra.maxTokens,128000);
 assert.equal(provider.getModels().filter(m=>m.id===terra.id).length,1);assert.equal(provider.getAllModels!().filter(m=>m.id===terra.id).length,1);
 for(const m of upstream.getAllModels!())assert.ok(provider.getAllModels!().includes(m));
 const usage={input:1000000,output:1000000,cacheRead:0,cacheWrite:0,totalTokens:2000000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
 assert.equal(calculateCost(terra,{...usage,input:1000,output:1000,totalTokens:2000}).total,.006);
 assert.equal(calculateCost(terra,usage).total,9.5);
});

test('a future native Terra catalogue entry wins without duplication or metadata replacement',()=>{
 const native=openaiProvider(),future={...terraModel,name:'Upstream Terra',contextWindow:999999};
 const provider={...native,getModels:()=>[...native.getModels().filter(m=>m.id!==future.id),future],getAllModels:()=>[...native.getAllModels!().filter(m=>m.id!==future.id),future]};
 assert.equal(bobOpenAIProvider(provider),provider);assert.equal(bobOpenAIProvider(provider).getModels().find(m=>m.id===terraModel.id),future);
});

test('Terra delegation profile validates and survives control-store reopen without changing other profiles',async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-terra-profile-'));let state=new State(dir);
 try{
  state.set('openaiKey','fixture-not-a-real-key');const models=createBackendModels(state);
  const profile=(name:string,model:string)=>({name,route:{provider:'openai',model,reasoning_effort:'high',credential:{kind:'provider',provider:'openai'}},cwd:dir,modules:['coding'],skills:[],instructions:'Preserve these instructions'});
  await saveDelegationConfig(state,models,{mode:'profile_routes',profileRoutes:{profiles:[{name:'researcher',description:'Research'},{name:'worker',description:'Implement'},{name:'reviewer',description:'Review'}],default:'worker'},profiles:[profile('researcher','gpt-6.1-terra'),profile('worker','gpt-6.1-sol'),profile('reviewer','gpt-6-astra')]});
  const saved=readDelegationConfig(state);state.close();state=new State(dir);
  assert.deepEqual(readDelegationConfig(state),saved);assert.ok(createBackendModels(state).getModel('openai','gpt-6.1-terra'));
  assert.deepEqual(saved.profiles.map(p=>p.route.model),['gpt-6.1-terra','gpt-6.1-sol','gpt-6-astra']);
 }finally{state.close();rmSync(dir,{recursive:true,force:true});}
});

test('GPT-6.3 Astra fallback activates when absent, preserves upstream precedence, and never invents a gpt-6.3-sol alias',async()=>{
 const upstream=openaiProvider();
 const withoutAstra={...upstream,getModels:()=>upstream.getModels().filter(m=>m.id!==astra63Model.id),getAllModels:()=>upstream.getAllModels!().filter(m=>m.id!==astra63Model.id)};
 const wrapped=bobOpenAIProvider(withoutAstra);
 assert.equal(wrapped.auth,upstream.auth);assert.equal(wrapped.stream,upstream.stream);assert.equal(wrapped.streamSimple,upstream.streamSimple);
 assert.equal(wrapped.filterAllModels,upstream.filterAllModels);assert.equal(wrapped.classify,upstream.classify);
 const fallback=wrapped.getModels().find(m=>m.id===astra63Model.id)!;
 assert.equal(fallback,astra63Model);
 assert.equal(wrapped.getAllModels!().filter(m=>m.id===astra63Model.id).length,1);
 assert.deepEqual(getSupportedThinkingLevels(fallback),['low','medium','high','xhigh','max']);
 assert.deepEqual(fallback.input,['text','image']);assert.equal(fallback.contextWindow,272000);assert.equal(fallback.maxTokens,128000);
 const usage={input:1000000,output:1000000,cacheRead:0,cacheWrite:0,totalTokens:2000000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
 assert.equal(calculateCost(fallback,{...usage,input:1000,output:1000,totalTokens:2000}).total,.048);
 assert.equal(calculateCost(fallback,usage).total,76);
 // Upstream entry wins unchanged when present, and no fake gpt-6.3-sol alias exists.
 const future={...astra63Model,name:'Upstream Astra 6.3',contextWindow:1050000};
 const withFuture={...withoutAstra,getModels:()=>[...withoutAstra.getModels(),future],getAllModels:()=>[...withoutAstra.getAllModels!(),future]};
 assert.equal(bobOpenAIProvider(withFuture),withFuture);
 assert.equal(bobOpenAIProvider(withFuture).getModels().find(m=>m.id===astra63Model.id),future);
 assert.equal(bobOpenAIProvider(upstream).getModels().some(m=>m.id==='gpt-6.3-sol'),false);
 // Fallback entry also passes strict remote-catalog schema validation (usable on live 1.5.1 via control-store catalog cache).
 assert.deepEqual(parseCatalog(upstream,[astra63Model]).map(m=>m.id),[astra63Model.id]);
});

test('GPT-6.3 Astra and GPT-6.2 Sol are selectable, available with ChatGPT subscription, and survive backup/restore',async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-astra63-sub-'));
 const stateDir=join(dir,'state'),backupDir=join(dir,'backup'),restoredDir=join(dir,'restored');
 let state=new State(stateDir);
 try{
  // Synthetic ChatGPT OAuth subscription credential (no network or inference).
  state.set('providerCredential:openai',{type:'oauth',access:'fixture-access',refresh:'fixture-refresh',expires:Date.now()+3600_000});
  state.set('model',{provider:'openai',modelId:'gpt-6.3-astra'});
  const models=createBackendModels(state);
  const available=await models.getAvailable('openai');
  assert.ok(available.some(m=>m.id==='gpt-6.3-astra'));
  assert.ok(available.some(m=>m.id==='gpt-6.2-sol'));
  assert.equal(available.some(m=>m.id==='gpt-6.3-sol'),false);
  assert.equal(models.getModel('openai','gpt-6.3-astra')?.id,'gpt-6.3-astra');
  assert.equal(models.getModel('openai','gpt-6.2-sol')?.id,'gpt-6.2-sol');
  assert.equal(models.getModel('openai','gpt-6.3-sol'),undefined);
  await backupState(state,backupDir);
  state.close();
  restoreState(backupDir,restoredDir);
  state=new State(restoredDir);
  assert.deepEqual(state.get('model'),{provider:'openai',modelId:'gpt-6.3-astra'});
  const restoredModels=createBackendModels(state);
  const restoredAvailable=await restoredModels.getAvailable('openai');
  assert.ok(restoredAvailable.some(m=>m.id==='gpt-6.3-astra'));
  assert.ok(restoredAvailable.some(m=>m.id==='gpt-6.2-sol'));
 }finally{state.close();rmSync(dir,{recursive:true,force:true});}
});

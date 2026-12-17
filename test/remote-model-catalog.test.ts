import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai/models';
import {State} from '../src/state.js';
import {createBackendModels} from '../src/backend-models.js';
import {parseCatalog,CATALOG_TTL,withRemoteCatalog} from '../src/remote-model-catalog.js';
import {bobOpenAIProvider,terraModel} from '../src/openai-provider.js';
import {createDelegationModels} from '../src/delegation-providers.js';
import {excludeRetiredModels} from '../src/retired-chat-profile.js';

const sol={...terraModel,id:'gpt-6.9-sol-synthetic',name:'GPT-6.9 Sol Synthetic',contextWindow:272000,
 thinkingLevelMap:{off:null,minimal:null,low:'low',medium:'medium',high:'high',xhigh:'xhigh',max:'max'}};
const cacheKey='remoteModelCatalog.v1.openai';
const response=(models:unknown=[sol])=>new Response(JSON.stringify(models),{headers:{etag:'"fixture"','last-modified':'Wed, 18 Nov 2026 13:22:55 GMT'}});
function fixture(){const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-catalog-'));const state=new State(dir);return {state,dir,close(){state.close();rmSync(dir,{recursive:true,force:true});}};}
const asFetch=(fn:(url:URL,init:RequestInit)=>Promise<Response>)=>fn as unknown as typeof fetch;

test('real SDK adopts exact compatible metadata; root/picker and delegation share lookup and auth without inference',async()=>{
 const f=fixture();let calls=0;const saved={provider:'openai',modelId:'gpt-6.1-terra'};f.state.set('model',saved);f.state.set('openaiKey','synthetic-only');
 const models=createBackendModels(f.state,{fetch:asFetch(async(url,init)=>{
  calls++;assert.equal(url.origin,'https://pi.dev');assert.equal(url.searchParams.get('types'),'chat,image,classifier');
  const headers=new Headers(init.headers);assert.match(headers.get('user-agent')!,/pi\/1\.5\.1/);assert.equal(headers.has('authorization'),false);
  assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');return response();
 })});
 try{
  const original=structuredClone(models.getModel('openai',terraModel.id));await models.refreshCatalog();assert.equal(calls,1);
  const actual=models.getModel('openai',sol.id)!;assert.deepEqual(actual,sol);assert.equal(actual.contextWindow,272000);
  assert.deepEqual(getSupportedThinkingLevels(actual),['low','medium','high','xhigh','max']);
  assert.ok((await models.getAvailable()).some(m=>m.id===sol.id));assert.deepEqual(f.state.get('model'),saved);assert.deepEqual(models.getModel('openai',terraModel.id),original);
  assert.equal(excludeRetiredModels(createDelegationModels(models,f.state).models).getModel('openai',sol.id),actual);
  const routes=createDelegationModels(models,f.state);const ref=routes.install({provider:'openai',model:sol.id,reasoning_effort:'high',service_tier:'normal'});
  assert.equal(routes.models.getModel(ref.provider,ref.modelId)?.id,sol.id);
  assert.equal(statSync(join(f.dir,'control.sqlite')).mode&0o777,0o600);
  assert.equal((await models.getAuth('openai'))?.auth.apiKey,'synthetic-only');
 }finally{await models.closeCatalog();f.close();}
});

test('synchronous cache restore survives real State reopen offline; configured availability remains credential-specific',async()=>{
 const f=fixture();f.state.set('openaiKey','synthetic');const one=createBackendModels(f.state,{fetch:asFetch(async()=>response())});
 await one.refreshCatalog();await one.closeCatalog();f.state.close();
 const reopened=new State(f.dir);let network=0;const two=createBackendModels(reopened,{fetch:asFetch(async()=>{network++;throw Error('offline');})});
 try{
  assert.deepEqual(two.getModel('openai',sol.id),sol);await two.refreshCatalog();assert.equal(network,0);
  reopened.delete('openaiKey');assert.ok(two.getModel('openai',sol.id));assert.equal((await two.getAvailable()).some(m=>m.id===sol.id),false);
  await two.refreshCatalog();assert.equal(network,0);
 }finally{await two.closeCatalog();reopened.close();rmSync(f.dir,{recursive:true,force:true});}
});

test('TTL, 304 validator, offline failures, omission and invalid responses retain last-good selection',async()=>{
 const f=fixture();let now=100000,mode='good',calls=0;f.state.set('openaiKey','synthetic');
 const models=createBackendModels(f.state,{now:()=>now,fetch:asFetch(async(_url,init)=>{
  calls++;if(mode==='304'){assert.equal(new Headers(init.headers).get('if-none-match'),'"fixture"');return new Response(null,{status:304});}
  if(mode==='fail')throw Error('offline');if(mode==='bad')return response([{...sol,baseUrl:'https://attacker.invalid'}]);
  if(mode==='omit')return response([]);return response();
 })});
 try{
  await models.refreshCatalog();assert.equal(calls,1);await models.refreshCatalog();assert.equal(calls,1);
  now+=CATALOG_TTL;mode='304';await models.refreshCatalog();assert.equal(calls,2);assert.equal(f.state.get<any>(cacheKey).checkedAt,now);
  now+=CATALOG_TTL;const good=f.state.get(cacheKey);
  for(mode of ['fail','bad']){await models.refreshCatalog();assert.deepEqual(f.state.get(cacheKey),good);assert.deepEqual(models.getModel('openai',sol.id),sol);}
  mode='omit';await models.refreshCatalog();assert.deepEqual(models.getModel('openai',sol.id),sol);
 }finally{await models.closeCatalog();f.close();}
});

test('catalog admission rejects provider, endpoint, headers, future APIs/types, malformed and oversized schemas',()=>{
 const provider=bobOpenAIProvider();
 for(const patch of [{provider:'openai-codex'},{baseUrl:'http://127.0.0.1:1'},{baseUrl:'https://api.openai.com/v1/redirect'},{headers:{Authorization:'not-permitted'}},{api:'future-api'},{type:'image'},{thinkingLevelMap:{high:42}},{cost:{input:'2'}},{contextWindow:-1},{name:'x'.repeat(300)},{compat:{supportsStrictMode:'yes'}},{unexpected:'future'}]){
  assert.throws(()=>parseCatalog(provider,[{...sol,...patch}]));
 }
 assert.throws(()=>parseCatalog(provider,{}));assert.throws(()=>parseCatalog(provider,Array(2001).fill(sol)));
 assert.deepEqual(parseCatalog(provider,[sol,{...sol,provider:'evil'}]),[sol]);
});

test('start is nonblocking, repeated callers singleflight, close aborts and prevents late publication or future IO',async()=>{
 const f=fixture();f.state.set('openaiKey','synthetic');let calls=0;let release!:(r:Response)=>void;let signal:AbortSignal|undefined;
 const models=createBackendModels(f.state,{fetch:asFetch(async(_url,init)=>{calls++;signal=init.signal!;return new Promise(r=>{release=r;});})});
 try{
  models.startCatalog();models.startCatalog();const a=models.refreshCatalog(),b=models.refreshCatalog();assert.equal(a,b);
  for(let i=0;i<100&&!calls;i++)await delay(2);assert.equal(calls,1);assert.equal(models.getModel('openai',sol.id),undefined);
  await models.closeCatalog();assert.equal(signal!.aborted,true);release(response());await delay(10);
  assert.equal(models.getModel('openai',sol.id),undefined);assert.equal(f.state.get(cacheKey),undefined);
  await models.refreshCatalog();models.startCatalog();assert.equal(calls,1);
 }finally{await models.closeCatalog();f.close();}
});

test('bounded body and failed/redirect responses cannot poison persisted catalog',async()=>{
 const f=fixture();f.state.set('openaiKey','synthetic');f.state.set(cacheKey,{models:[sol],checkedAt:0,etag:'"fixture"'});
 let mode='large';const models=createBackendModels(f.state,{fetch:asFetch(async()=>{
  if(mode==='large')return new Response(' '.repeat(2*1024*1024+1));
  if(mode==='length')return new Response('[]',{headers:{'content-length':String(3*1024*1024)}});
  if(mode==='invalid')return new Response('{');return new Response(null,{status:302,headers:{location:'https://evil.invalid'}});
 })});
 try{const stored=f.state.get(cacheKey);for(mode of ['large','length','invalid','redirect']){await models.refreshCatalog();assert.deepEqual(f.state.get(cacheKey),stored);assert.deepEqual(models.getModel('openai',sol.id),sol);}}
 finally{await models.closeCatalog();f.close();}
});

test('provider wrapping preserves transport, availability policy and static non-chat models',()=>{
 const base=bobOpenAIProvider();const image={...sol,type:'image' as const,id:'image-fixture',output:['image' as const]};
 const provider={...base,getAllModels:()=>[...base.getModels(),image]};const wrapped=withRemoteCatalog(provider,{models:[sol]});
 assert.equal(wrapped.stream,base.stream);assert.equal(wrapped.streamSimple,base.streamSimple);assert.equal(wrapped.filterModels,base.filterModels);assert.equal(wrapped.auth,base.auth);
 assert.ok(wrapped.getAllModels!().some(m=>m.type==='image'&&m.id===image.id));assert.ok(wrapped.getModels().some(m=>m.id===terraModel.id));
});

test('runtime-owned timer automatically rechecks stale catalogs without caller or UI refresh',async(t)=>{
 t.mock.timers.enable({apis:['setInterval']});
 const f=fixture();f.state.set('openaiKey','synthetic');let now=100000,calls=0;
 const models=createBackendModels(f.state,{now:()=>now,fetch:asFetch(async()=>{calls++;return response();})});
 try{
  models.startCatalog();await models.refreshCatalog();assert.equal(calls,1);
  t.mock.timers.tick(60000);await models.refreshCatalog();assert.equal(calls,1);
  now+=CATALOG_TTL;t.mock.timers.tick(60000);await models.refreshCatalog();assert.equal(calls,2);
  await models.closeCatalog();now+=CATALOG_TTL;t.mock.timers.tick(60000);assert.equal(calls,2);
 }finally{await models.closeCatalog();t.mock.timers.reset();f.close();}
});

test('network timeout is bounded and corrupt persistent metadata cannot redirect provider or suppress refresh',async()=>{
 const f=fixture();f.state.set('openaiKey','synthetic');f.state.set(cacheKey,{models:[{...sol,baseUrl:'https://evil.invalid'}],checkedAt:Number.MAX_SAFE_INTEGER});
 let calls=0;const models=createBackendModels(f.state,{fetch:asFetch(async(_url,init)=>{
  calls++;return new Promise((_resolve,reject)=>{init.signal!.addEventListener('abort',()=>reject(Error('timeout')),{once:true});});
 })});
 try{
  assert.equal(models.getModel('openai',sol.id),undefined);
  await Promise.race([models.refreshCatalog(),delay(6000).then(()=>{throw Error('refresh exceeded deadline');})]);
  assert.equal(calls,1);assert.equal(models.getModel('openai',sol.id),undefined);
 }finally{await models.closeCatalog();f.close();}
});

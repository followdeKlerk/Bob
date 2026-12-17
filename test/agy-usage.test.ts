import assert from 'node:assert/strict';
import test from 'node:test';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createModels} from '@earendil-works/pi-ai/models';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {agyUsage,agyArgs,findAgy,createAgyUsage,readAgyUsage,type AgyUsage} from '../src/agy-usage.js';
const raw=()=>({status:'SUCCESS',command:{name:'usage',data:{groups:[{name:'Synthetic models',buckets:[{id:'q',name:'Quota',window:'5h',remaining_fraction:.42,reset_time:'2030-01-01T00:00:00Z'}]}]}},account:{email:'SECRET',token:'SECRET'},usage:{tokens:999}});
test('AGY strictly projects actual quota and excludes account/token usage',()=>{
 const result=agyUsage(raw());assert.equal(result.status,'ok');assert.ok(!JSON.stringify(result).includes('SECRET'));assert.ok(!JSON.stringify(result).includes('tokens'));assert.deepEqual(result,{status:'ok',groups:[{name:'Synthetic models',buckets:[{id:'q',name:'Quota',window:'5h',remaining:42,resetsAt:'2030-01-01T00:00:00.000Z'}]}]});
});
test('AGY preserves enabled readings alongside disabled windows with no reset time',()=>{
 const enabled=raw().command.data.groups[0].buckets[0];
 const disabled={id:'disabled',name:'Disabled',window:'5h',disabled:true,remaining_fraction:0};
 const withGroups=(groups:unknown[])=>({status:'SUCCESS',command:{name:'usage',data:{groups}}});
 const group=(name:string,...buckets:unknown[])=>({name,buckets});
 assert.deepEqual(agyUsage(withGroups([group('Disabled models',disabled),group('Synthetic models',disabled,enabled)])),agyUsage(raw()));
 assert.deepEqual(agyUsage(withGroups([group('Disabled models',disabled)])),{status:'unavailable'});
 assert.deepEqual(agyUsage(withGroups([group('Synthetic models',enabled,{...disabled,disabled:false})])),{status:'unavailable'});
});
test('AGY accepts untouched full windows with omitted reset_time while rejecting partial or malformed resets',()=>{
 const active=raw().command.data.groups[0].buckets[0];
 const untouchedWeekly={id:'u-w',name:'Weekly pool',window:'weekly',remaining_fraction:1};
 const untouched5h={id:'u-5h',name:'5h pool',window:'5h',remaining_fraction:1};
 const withGroups=(groups:unknown[])=>({status:'SUCCESS',command:{name:'usage',data:{groups}}});
 assert.deepEqual(agyUsage(withGroups([{name:'Active models',buckets:[active]},{name:'Untouched models',buckets:[untouchedWeekly,untouched5h]}])),{
  status:'ok',
  groups:[
   {name:'Active models',buckets:[{id:'q',name:'Quota',window:'5h',remaining:42,resetsAt:'2030-01-01T00:00:00.000Z'}]},
   {name:'Untouched models',buckets:[{id:'u-w',name:'Weekly pool',window:'weekly',remaining:100},{id:'u-5h',name:'5h pool',window:'5h',remaining:100}]},
  ],
 });
 assert.deepEqual(agyUsage(withGroups([{name:'Partial missing reset',buckets:[{...untouched5h,remaining_fraction:.99}]}])),{status:'unavailable'});
 for(const badReset of [null,'','not-a-date'])assert.deepEqual(agyUsage(withGroups([{name:'Bad reset',buckets:[{...untouched5h,reset_time:badReset}]}])),{status:'unavailable'});
});
test('AGY malformed and unsupported quota fails closed, including nonfinite fractions',()=>{
 for(const fraction of [NaN,Infinity,-.01,1.01,'0.2',null]){const value=raw();value.command.data.groups[0].buckets[0].remaining_fraction=fraction as number;assert.deepEqual(agyUsage(value),{status:'unavailable'});}
 for(const value of [null,{},[],{status:'SUCCESS',usage:{tokens:1}}, {...raw(),status:'ERROR'}, {...raw(),command:{name:'other',data:raw().command.data}}])assert.deepEqual(agyUsage(value),{status:'unavailable'});
 const value=raw();value.command.data.groups[0].buckets[0].window='daily';assert.deepEqual(agyUsage(value),{status:'unavailable'});
});
const child=(source:string)=>async()=>spawn(process.execPath,['-e',source],{stdio:['ignore','pipe','ignore']});
test('AGY process boundary parses only successful bounded JSON and never returns errors',async()=>{
 assert.equal((await readAgyUsage(child(`console.log(${JSON.stringify(JSON.stringify(raw()))})`))).status,'ok');
 for(const source of [`console.error('SECRET');process.exit(1)`,`console.log('SECRET')`,`console.log('x'.repeat(140000))`,`setInterval(()=>{},1000)`])assert.deepEqual(await readAgyUsage(child(source),150),{status:'unavailable'});
 assert.deepEqual(await readAgyUsage(async()=>undefined),{status:'missing'});
 assert.deepEqual(await readAgyUsage(async()=>{throw new Error('SECRET');}),{status:'unavailable'});
 assert.deepEqual(await readAgyUsage(async()=>spawn('bob-missing-agy-fixture',[],{stdio:['ignore','pipe','ignore']})),{status:'unavailable'});
 assert.deepEqual(agyArgs,['--print','/usage','--output-format','json','--print-timeout','8s']);
});
test('AGY timeout kills the process',async()=>{
 let processChild:ReturnType<typeof spawn>|undefined;
 assert.deepEqual(await readAgyUsage(async()=>{const c=await child('setInterval(()=>{},1000)')();processChild=c;return c;},60),{status:'unavailable'});
 assert.equal(processChild?.killed,true);
});
test('AGY discovery prefers workstation local bin and ignores relative PATH entries',async()=>{
 const {mkdir,writeFile}=await import('node:fs/promises');const home=await mkdtemp(join(tmpdir(),'bob-agy-discovery-'));
 try{await mkdir(join(home,'.local/bin'),{recursive:true});const path=join(home,'.local/bin/agy');await writeFile(path,'#!/bin/sh\nexit 0\n',{mode:0o700});assert.equal(await findAgy(home,''),path);assert.equal(await findAgy('/nonexistent','.:relative'),undefined);}finally{await rm(home,{recursive:true,force:true});}
});
test('AGY coalesces independently, throttles and retains no quota',async()=>{
 let now=0,calls=0;const read=createAgyUsage(async()=>{calls++;return agyUsage(raw());},()=>now);const a=read();assert.equal(read(),a);assert.equal((await a).status,'ok');assert.deepEqual(await read(),{status:'busy'});now=3000;await read();assert.equal(calls,2);
 const failure=createAgyUsage(async()=>{throw new Error('SECRET');});assert.deepEqual(await failure(),{status:'unavailable'});
});
test('AGY quota HTTP endpoint requires a paired device and matching workstation, and does not cache responses',{timeout:20000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bob-agy-usage-test-')),state=new State(dir);
 let app:Awaited<ReturnType<typeof serve>>|undefined,runtime:Awaited<ReturnType<typeof openRuntime>>|undefined,reads=0;
 try{
  runtime=await openRuntime(state,createModels(),undefined,{resume:false});
  const entered=Promise.withResolvers<void>(),reply=Promise.withResolvers<AgyUsage>();
  app=await serve(state,{port:0,runtime,readAgyUsage:()=>{reads++;entered.resolve();return reply.promise;}});
  const {credential,deviceId}=state.pair(state.invite().token,'Codex fixture'),other=state.pair(state.invite().token,'Codex fixture 2');
  const url=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/agy-usage`;
  const get=(token?:string,backend=state.id)=>fetch(url,{headers:{'x-bob-backend':backend,...(token?{authorization:`Bearer ${token}`}:{})}});
  assert.equal((await get()).status,401);assert.equal((await get(credential,'wrong-workstation')).status,409);assert.equal(reads,0);
  const revoked=get(credential);await entered.promise;state.revoke(deviceId);
  const quota:AgyUsage={status:'ok',groups:[{name:'Synthetic',buckets:[{id:'a',name:'Quota',window:'5h',remaining:44,resetsAt:'2030-01-01T00:00:00.000Z'}]}]};
  reply.resolve(quota);
  assert.equal((await revoked).status,401);
  await delay(3100);
  const ok=await get(other.credential);
  assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'no-store');assert.deepEqual(await ok.json(),quota);assert.equal(reads,2);
 }finally{if(app)await app.close();else await runtime?.close();state.close();await rm(dir,{recursive:true,force:true});}
});

test('AGY subprocess environment keeps local sign-in discovery but drops arbitrary credential overrides',async()=>{
 const {agyEnvironment}=await import('../src/agy-env.js');
 const expected={HOME:'/synthetic/home',PATH:'/bin',XDG_CONFIG_HOME:'/synthetic/config'};
 assert.deepEqual(agyEnvironment({...expected,AGY_TOKEN:'synthetic',ANTIGRAVITY_REFRESH_TOKEN:'synthetic',GOOGLE_APPLICATION_CREDENTIALS:'/synthetic/key',GEMINI_API_KEY:'synthetic',OPENAI_API_KEY:'synthetic',NODE_OPTIONS:'synthetic'}),expected);
});

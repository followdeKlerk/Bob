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
import {codexWindows,createCodexLimits,readCodexLimits,type CodexLimits} from '../src/codex-limits.js';

function fixture(mode:string){
 return ()=>spawn(process.execPath,['-e',`
  const assert=require('node:assert/strict');
  const output=(id,result)=>console.log(JSON.stringify({id,result}));
  let initialized=false;
  require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
   const {id,method,params}=JSON.parse(line),mode=process.argv[1];
   if(method==='initialize'){
    assert.equal(params.clientInfo.name,'bob');
    if(mode==='hang')return;
    if(mode==='oversize'){console.log('x'.repeat(140000));return;}
    if(mode==='invalid'){console.log('{');return;}
    output(id,{userAgent:'synthetic'});
   }else if(method==='initialized'){assert.equal(id,undefined);initialized=true;}
   else if(method==='account/read'){
    assert.equal(initialized,true);assert.equal(params.refreshToken,false);
    output(id,{account:mode==='signed-out'?null:{type:mode==='api-key'?'apiKey':'chatgpt',email:'private-fixture'}});
   }else if(method==='account/rateLimits/read'){
    assert.notEqual(mode,'signed-out');assert.notEqual(mode,'api-key');
    if(mode==='rpc-error')console.log(JSON.stringify({id,error:{message:'private raw fixture'}}));
    else output(id,{accountId:'private-fixture',rateLimitsByLimitId:{codex:{limitId:'codex',primary:{usedPercent:5,windowDurationMins:300,resetsAt:1800000000},secondary:{usedPercent:30,windowDurationMins:10080,resetsAt:null}}}});
   }else assert.fail('unexpected request');
  });`,mode],{stdio:['pipe','pipe','ignore']});
}

test('Codex stdio handshake sends only read methods and returns normalized quota without account data',async()=>{
 assert.deepEqual(await readCodexLimits(fixture('ok'),2000),{status:'ok',windows:[{minutes:300,remaining:95,resetsAt:1800000000},{minutes:10080,remaining:70}]});
});
for(const [mode,status] of [['signed-out','signed-out'],['api-key','not-subscription'],['rpc-error','unavailable'],['invalid','unavailable'],['oversize','unavailable'],['hang','unavailable']] as const){
 test(`Codex ${mode} is bounded and sanitized`,async()=>assert.deepEqual(await readCodexLimits(fixture(mode),mode==='hang'?120:2000),{status}));
}
test('missing CLI is distinguishable from a protocol failure',async()=>{
 assert.deepEqual(await readCodexLimits(()=>spawn('bob-nonexistent-codex-test-command',[],{stdio:['pipe','pipe','ignore']})),{status:'missing'});
});
test('only valid Codex windows survive; missing windows, other buckets and invalid times are not invented',()=>{
 assert.deepEqual(codexWindows({rateLimits:{limitId:'other',primary:{usedPercent:0,windowDurationMins:300}}}),[]);
 assert.deepEqual(codexWindows({rateLimits:{primary:{usedPercent:101,windowDurationMins:300},secondary:{usedPercent:0,windowDurationMins:67,resetsAt:-1}}}),[{minutes:67,remaining:100}]);
 assert.deepEqual(codexWindows({rateLimits:{primary:{usedPercent:5,windowDurationMins:300}},rateLimitsByLimitId:{codex:{primary:null,secondary:{usedPercent:100,windowDurationMins:60}}}}),[{minutes:60,remaining:0}]);
});
test('concurrent reads coalesce, bursts are throttled, and quota is not cached across CLI logins',async()=>{
 let now=0,reads=0;
 const read=createCodexLimits(async():Promise<CodexLimits>=>++reads===1?{status:'ok',windows:[{minutes:300,remaining:10}]}:{status:'signed-out'},()=>now);
 const first=read();assert.equal(read(),first);assert.equal((await first).status,'ok');
 assert.deepEqual(await read(),{status:'busy'});now+=3000;
 assert.deepEqual(await read(),{status:'signed-out'});assert.equal(reads,2);
});

test('quota HTTP endpoint requires a paired device and matching workstation, and does not cache responses',{timeout:20000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bob-codex-limits-test-')),state=new State(dir);
 let app:Awaited<ReturnType<typeof serve>>|undefined,runtime:Awaited<ReturnType<typeof openRuntime>>|undefined,reads=0;
 try{
  runtime=await openRuntime(state,createModels(),undefined,{resume:false});
  const entered=Promise.withResolvers<void>(),reply=Promise.withResolvers<CodexLimits>();
  app=await serve(state,{port:0,runtime,readCodexLimits:()=>{reads++;entered.resolve();return reply.promise;}});
  const {credential,deviceId}=state.pair(state.invite().token,'Codex fixture'),other=state.pair(state.invite().token,'Codex fixture 2');
  const url=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/codex-limits`;
  const get=(token?:string,backend=state.id)=>fetch(url,{headers:{'x-bob-backend':backend,...(token?{authorization:`Bearer ${token}`}:{})}});
  assert.equal((await get()).status,401);assert.equal((await get(credential,'wrong-workstation')).status,409);assert.equal(reads,0);
  const revoked=get(credential);await entered.promise;state.revoke(deviceId);
  const quota:CodexLimits={status:'ok',windows:[{minutes:300,remaining:44}]};
  reply.resolve(quota);
  assert.equal((await revoked).status,401);
  await delay(3100);
  const ok=await get(other.credential);
  assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'no-store');assert.deepEqual(await ok.json(),quota);assert.equal(reads,2);
 }finally{if(app)await app.close();else await runtime?.close();state.close();await rm(dir,{recursive:true,force:true});}
});

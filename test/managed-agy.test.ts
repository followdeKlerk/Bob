import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage,fauxToolCall,type FauxResponseFactory} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {AcpStdio,offeredOptions,verifyConfig} from '../src/acp-stdio.js';
import {AGY_REVIEW_POLICY,redactSensitiveDetails,verifyAgyReview,type AgyReviewRequest} from '../src/managed-agy-review.js';
import {DEFAULT_MAX_REVIEWS_PER_RUN,ManagedAgy} from '../src/managed-agy.js';
import {saveDelegationBehavior} from '../src/delegation-behavior.js';
import {DelegationBudget} from '../src/delegation-budget.js';
const fixture=new URL('./fixtures/managed-agy-agent.mjs',import.meta.url).pathname;
const transport=(cwd:string,receive:any,onDeath:any)=>new AcpStdio(cwd,receive,onDeath,process.execPath,[fixture]);
async function setup(prompt='work',allow=true,role:'worker'|'reviewer'='worker',limits?:{maxDispatches?:number;maxActive?:number},customTransport=transport,beforeSend?:(state:State)=>void,review?:FauxResponseFactory,maxReviews?:number){
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-agy-')),state=new State(join(dir,'state'));state.set('cwd',dir);if(limits)saveDelegationBehavior(state,limits);
 const models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 faux.setResponses([fauxAssistantMessage([fauxToolCall('managed_agy',{prompt,role})],{stopReason:'toolUse'}),...(review?[review]:[]),fauxAssistantMessage('Managed result delivered.')]);
 const runtime=await openRuntime(state,models,undefined,{agyTransport:customTransport,agyMaxReviews:maxReviews}),app=await serve(state,{port:0,runtime});
 const device=state.pair(state.invite().token,'Source'),other=state.pair(state.invite().token,'Other');
 const base=`http://127.0.0.1:${(app.server.address() as any).port}/v1`,headers={authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'};
 const post=(path:string,value:unknown,token=device.credential)=>fetch(base+path,{method:'POST',headers:{...headers,authorization:`Bearer ${token}`},body:JSON.stringify(value)});
 const {id}=await(await post('/chats',{title:'Managed AGY',model:{provider:'faux',modelId:'faux-1'}})).json() as any;
 const chat=(await runtime.harness.conversation(id,ctx))!;
 beforeSend?.(state);
 await post(`/chats/${id}/messages`,{requestId:randomUUID(),text:'Run the synthetic external task',mode:'steer',allowSubagents:allow});
 const get=async(path:string,token=device.credential)=>(await fetch(base+path,{headers:{...headers,authorization:`Bearer ${token}`}})).json() as any;
 const runs=async()=> (await runtime.managedAgy.view(chat,device.deviceId)).runs;
 async function wait(predicate:(r:any)=>boolean){for(let i=0;i<250;i++){const r=(await runs()).at(-1);if(r&&predicate(r))return r;await new Promise(r=>setTimeout(r,20));}throw Error('No matching AGY state: '+JSON.stringify(await runs())+' entries '+JSON.stringify((await chat.entries({},100,undefined,ctx)).items.filter(e=>e.kind==='pi.tool')));}
 const choose=(r:any,optionId:string,token=device.credential)=>post(`/chats/${id}/managed-agy`,{runId:r.id,approvalId:r.approval.id,action:'choose',optionId},token);
 return {dir,state,app,runtime,chat,id,device,other,post,get,runs,wait,choose,faux,models,async close(){await app.close();state.close();}};
}
test('prompt uses the remaining run deadline, not a shorter RPC cap or a fresh 15 minutes',{timeout:20000},async()=>{
 const calls:{method:string;at:number;timeout?:number}[]=[];
 const t=await setup('work',true,'worker',undefined,(...args)=>{
  const client=transport(...args),rpc=client.rpc.bind(client);
  client.rpc=(method,params,timeout,settled)=>{
   calls.push({method,at:Date.now(),timeout});return rpc(method,params,timeout,settled);
  };
  return client;
 });
 try{
  const run=await t.wait(r=>r.approval?.kind==='permission');
  const prompts=calls.filter(c=>c.method==='session/prompt');assert.equal(prompts.length,1);
  const {at,timeout}=prompts[0];assert.ok(timeout&&timeout>600000&&timeout<900000);
  assert.ok(Math.abs(at+timeout-run.expiresAt)<100,'setup time must count against the existing deadline');
  assert.ok(calls.some(c=>c.method==='initialize'&&c.timeout===45000));
  await t.choose(run,'deny');await t.chat.waitForIdle(ctx);
  assert.equal(wireAt(t.dir).filter(m=>m.method==='session/prompt').length,1);
 }finally{await t.close();}
});
test('owner-authorized managed AGY launches automatically but exact source-phone permissions remain gated',{timeout:20000},async()=>{
 const t=await setup();try{
  const permission=await t.wait(r=>r.approval?.kind==='permission');assert.equal(permission.status,'running');assert.equal(permission.output,'');assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  assert.equal((await t.choose(permission,'allow',t.other.credential)).status,404);
  assert.equal((await t.choose(permission,'allow','invalid')).status,401);
  assert.equal((await t.get(`/chats/${t.id}`)).view.docs['bob.managed-agy'].runs[0].canRespond,true);
  assert.equal((await t.get(`/chats/${t.id}`,t.other.credential)).view.docs['bob.managed-agy'].runs[0].canRespond,false);
  assert.equal((await t.choose(permission,'launch')).status,400,'no separate launch option');
  assert.equal((await t.choose(permission,'invented')).status,400);
  assert.equal((await t.post(`/chats/${t.id}/managed-agy`,{runId:randomUUID(),approvalId:permission.approval.id,action:'choose',optionId:'allow'})).status,404);
  assert.equal((await t.post(`/chats/${t.id}/managed-agy`,{runId:permission.id,approvalId:randomUUID(),action:'choose',optionId:'allow'})).status,410);
  assert.equal((await t.choose(permission,'always')).status,400,'no persistent approvals');
  assert.equal((await t.choose(permission,'allow')).status,200);
  // An identical decision is safely reconcilable before the run settles; never re-sends on the wire.
  await t.chat.waitForIdle(ctx);
  const done=(await t.runs()).at(-1)!;assert.equal(done.status,'completed');assert.equal(done.output,'synthetic-approved');assert.equal(existsSync(join(t.dir,'approved.txt')),true);
  const wire=readFileSync(join(t.dir,'wire.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(wire.filter(m=>m.method==='session/set_config_option').map(m=>[m.params.configId,m.params.value]),[['model','gemini-4-neon'],['thought_level','medium'],['mode','default']]);
  assert.equal(wire.filter(m=>m.id==='2'&&m.result).length,1);
  const budget=await t.runtime.harness.snapshot(DelegationBudget,t.id,ctx);assert.equal(Object.values(budget!.external!)[0].active,false);
  const history=(await t.chat.entries({},100,undefined,ctx)).items;assert.equal(history.filter(e=>e.kind==='bob.managed-agy-result').length,1);
 }finally{await t.close();}
});
test('denial and cancellation while permission is pending never write or replay',{timeout:30000},async()=>{
 for(const cancel of [false,true]){const t=await setup();try{
  const permission=await t.wait(r=>r.approval?.kind==='permission');
  if(cancel){assert.equal((await t.post(`/chats/${t.id}/managed-agy`,{runId:permission.id,action:'cancel'})).status,200);assert.equal((await t.choose(permission,'allow')).status,410);}else await t.choose(permission,'deny');
  await t.chat.waitForIdle(ctx);assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  const saved=(await t.runtime.harness.snapshot(ManagedAgy,t.id,ctx))!.runs[0];
  const replay=await t.runtime.managedAgy.execute(t.chat,saved.task,{prompt:'work'},ctx);assert.equal(replay.runId,saved.id);assert.equal(readFileSync(join(t.dir,'wire.jsonl'),'utf8').split('session/prompt').length-1,1);
 }finally{await t.close();}}
});
test('missing owner grant never creates an approval or external process',{timeout:15000},async()=>{
 const t=await setup('work',false);try{await t.chat.waitForIdle(ctx);assert.deepEqual(await t.runs(),[]);assert.equal(existsSync(join(t.dir,'wire.jsonl')),false);}finally{await t.close();}
});
test('owner scope revocation cancels a pending ACP permission without handing off a stale approval',{timeout:20000},async()=>{
 const t=await setup();try{const permission=await t.wait(r=>r.approval?.kind==='permission');
  await t.chat.commit(async tx=>{const b=await tx.doc(DelegationBudget,t.id);b.epoch++;b.revoked='synthetic revoke';},ctx);
  assert.equal((await t.choose(permission,'allow')).status,410);await t.chat.waitForIdle(ctx);assert.equal(existsSync(join(t.dir,'approved.txt')),false);
 }finally{await t.close();}
});
test('process death and oversized output terminate conservatively without replay',{timeout:25000},async()=>{
 for(const prompt of ['exit','flood']){const t=await setup(prompt);try{await t.chat.waitForIdle(ctx);const run=(await t.runs())[0];assert.equal(run.status,'interrupted');assert.match(run.error!,/unknown|replay/i);assert.ok(run.output.length<=32000);assert.equal(existsSync(join(t.dir,'approved.txt')),false);}finally{await t.close();}}
});
test('choice and configuration validators fail closed',()=>{
 assert.throws(()=>offeredOptions([{optionId:'a',name:'Allow',kind:'unknown'}]));assert.throws(()=>offeredOptions([{optionId:'a',name:'Allow',kind:'allow_once'},{optionId:'a',name:'Deny',kind:'reject_once'}]));assert.throws(()=>verifyConfig({configOptions:[]},'model','gemini-4-neon'));
});

test('explicit owner-authorized follow-up automatically resumes the owned session and reapplies Opus medium',{timeout:25000},async()=>{
 const t=await setup();try{
  await t.choose(await t.wait(r=>r.approval?.kind==='permission'),'deny');await t.chat.waitForIdle(ctx);
  const previous=(await t.runs())[0];
  t.faux.setResponses([fauxAssistantMessage([fauxToolCall('managed_agy',{prompt:'new follow-up',role:'reviewer',previousRun:previous.id})],{stopReason:'toolUse'}),fauxAssistantMessage('Reviewed.')]);
  await t.post(`/chats/${t.id}/messages`,{requestId:randomUUID(),text:'Explicitly continue the external session as reviewer',mode:'steer',allowSubagents:true});
  const launch=await t.wait(r=>r.approval?.kind==='permission'&&r.id!==previous.id);assert.equal(launch.previousRun,previous.id);
  await t.choose(await t.wait(r=>r.id===launch.id&&r.approval?.kind==='permission'),'deny');await t.chat.waitForIdle(ctx);
  const wire=readFileSync(join(t.dir,'wire.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.equal(wire.filter(m=>m.method==='session/resume').length,1);
  const last=wire.filter(m=>m.method==='session/set_config_option').slice(-3);assert.equal(last[0].params.value,'claude-opus-5-5');assert.equal(last[1].params.value,'medium');
  assert.equal(wire.filter(m=>m.method==='session/prompt').length,2);assert.equal(existsSync(join(t.dir,'approved.txt')),false);
 }finally{await t.close();}
});
test('external and native dispatch both consume the same epoch dispatch budget',{timeout:25000},async()=>{
 for(const native of [false,true]){const t=await setup('work',true,'worker',{maxDispatches:1});try{
  await t.wait(r=>r.approval?.kind==='permission');
  // These responses continue the SAME generation after the first AGY tool, with no new owner epoch.
  t.faux.setResponses([fauxAssistantMessage([fauxToolCall(native?'subagent':'managed_agy',native?{action:'spawn',name:'blocked',message:'synthetic'}:{prompt:'second dispatch'})],{stopReason:'toolUse'}),fauxAssistantMessage('Budget checked.')]);
  await t.choose(await t.wait(r=>r.approval?.kind==='permission'),'deny');await t.chat.waitForIdle(ctx);
  const budget=await t.runtime.harness.snapshot(DelegationBudget,t.id,ctx);assert.equal(Object.values(budget!.external!).filter(e=>e.epoch===budget!.epoch).length,1);
  assert.equal((await t.runs()).length,1);assert.equal(readFileSync(join(t.dir,'wire.jsonl'),'utf8').split('session/prompt').length-1,1);
  const entries=(await t.chat.entries({},100,undefined,ctx)).items;assert.match(JSON.stringify(entries),/budget exhausted/);
 }finally{await t.close();}}
});
test('restart recovery terminalizes pending receipts; stale approval and recovered tool cannot replay',{timeout:20000},async()=>{
 const t=await setup();try{
  const launch=await t.wait(r=>r.approval?.kind==='permission');
  const saved=(await t.runtime.harness.snapshot(ManagedAgy,t.id,ctx))!.runs[0];
  await t.runtime.managedAgy.recover();
  assert.equal((await t.choose(launch,'allow')).status,410);
  await t.chat.waitForIdle(ctx);assert.equal((await t.runs())[0].status,'interrupted');assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  const before=wireAt(t.dir).filter(m=>m.method==='session/prompt').length;
  const replay=await t.runtime.managedAgy.execute(t.chat,saved.task,{prompt:'work'},ctx);assert.equal(replay.runId,saved.id);assert.equal(wireAt(t.dir).filter(m=>m.method==='session/prompt').length,before);
 }finally{await t.close();}
});

test('cold runtime startup interrupts persisted active receipts before native resume, without launching AGY',{timeout:15000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agy-restart-'))),device=state.pair(state.invite().token,'Source');
 let starts=0,runtime=await openRuntime(state,undefined,undefined,{resume:false,agyTransport:()=>{starts++;throw Error('Must not start');}});
 try{
  const chat=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx),id=chat.id,runId=randomUUID();
  const task=10001 as any;
  await chat.commit(async tx=>{
   (await tx.doc(ManagedAgy,id)).runs=[{id:runId,instance:randomUUID(),task,epoch:1,request:'device:synthetic:request',deviceId:device.deviceId,cwd:'/synthetic',role:'worker',prompt:'unknown effects',sessionId:'synthetic-session',status:'running',createdAt:Date.now(),expiresAt:Date.now()+60000,output:'partial',progress:'pending permission'}];
   (await tx.doc(DelegationBudget,id)).external={[String(task)]:{epoch:1,active:true}};
  },ctx);
  await runtime.close();runtime=await openRuntime(state,undefined,undefined,{resume:false,agyTransport:()=>{starts++;throw Error('Must not start');}});
  const reopened=(await runtime.harness.conversation(id,ctx))!,saved=(await runtime.harness.snapshot(ManagedAgy,id,ctx))!.runs[0];
  assert.equal(saved.status,'interrupted');assert.equal(starts,0);assert.equal(saved.sessionId,'synthetic-session');
  await assert.rejects(runtime.managedAgy.respond(reopened,device.deviceId,{runId,action:'choose',approvalId:randomUUID(),optionId:'allow'}),/no longer active/);
  const replay=await runtime.managedAgy.execute(reopened,task,{prompt:'unknown effects'},ctx);assert.equal(replay.runId,runId);assert.equal(starts,0);
  assert.equal((await runtime.harness.snapshot(DelegationBudget,id,ctx))!.external![String(task)].active,false);
 }finally{await runtime.close();state.close();}
});
test('permission expiry and source-phone unpairing fail closed without authorizing the edit',{timeout:15000},async()=>{
 for(const revoked of [false,true]){const t=await setup();try{
  const launch=await t.wait(r=>r.approval?.kind==='permission');
  if(revoked)t.state.revoke(t.device.deviceId);else await t.chat.commit(async tx=>{(await tx.doc(ManagedAgy,t.id)).runs[0].approval!.expiresAt=Date.now()-1;},ctx);
  assert.equal((await t.choose(launch,'allow')).status,revoked?401:410);await t.chat.waitForIdle(ctx);assert.equal(existsSync(join(t.dir,'approved.txt')),false);
 }finally{await t.close();}}
});

test('native Stop aborts a pending external permission, sends ACP cancellation, and never authorizes the edit',{timeout:15000},async()=>{
 const t=await setup();try{
  const pending=await t.wait(r=>r.approval?.kind==='permission');
  assert.equal((await t.post(`/chats/${t.id}/stop`,{scope:"root"})).status,200);await t.chat.waitForIdle(ctx);
  assert.equal((await t.choose(pending,'allow')).status,410);assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  const wire=readFileSync(join(t.dir,'wire.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.ok(wire.some(m=>m.method==='session/cancel'));assert.ok(wire.some(m=>m.id==='2'&&m.result?.outcome?.outcome==='cancelled'));
 }finally{await t.close();}
});

// Instrument the first control snapshot in the exact native callback under test,
// then revoke in a microtask during its subsequent awaited native reads. Source-map
// line lookup avoids hardcoding implementation line numbers or production test hooks.
function authorizationLine(marker:string){
 const lines=readFileSync(new URL('../src/managed-agy.ts',import.meta.url),'utf8').split('\n');
 const start=lines.findIndex(l=>l.includes(marker));assert.ok(start>=0);
 const offset=lines.slice(start).findIndex(l=>l.includes('await authorized('));assert.ok(offset>=0);return start+offset+1;
}
const wireAt=(dir:string)=>existsSync(join(dir,'wire.jsonl'))?readFileSync(join(dir,'wire.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s)):[];
for(const phase of ['launch','prompt','permission'] as const)for(const authority of ['device','policy'] as const){
 test(`${authority} revocation after device snapshot during ${phase} authorization prevents the actual handoff`,{timeout:15000},async()=>{
  let armed=false,fired=false,changed=false,starts=0;
  const custom=(cwd:string,receive:any,onDeath:any)=>{
   starts++;const client=transport(cwd,receive,onDeath),rpc=client.rpc.bind(client);
   client.rpc=(method,params:any,timeout,settled)=>rpc(method,params,timeout,settled).then(value=>{if(phase==='prompt'&&method==='session/set_config_option'&&params.configId==='mode')armed=true;return value;});return client;
  };
  let devices!:State['devices'];
  const line=authorizationLine('const handoff=async');
  const t=await setup('work',true,'worker',undefined,custom,state=>{
   devices=state.devices.bind(state);const source=devices()[0].id;armed=phase==='launch';
   state.devices=()=>{const snapshot=devices();if(armed&&!fired&&(new Error().stack??'').includes(`managed-agy.ts:${line}:`)){fired=true;queueMicrotask(()=>{if(authority==='device')state.revoke(source);else saveDelegationBehavior(state,{maxDispatches:11});changed=true;});}return snapshot;};
  });
  try{
   if(phase==='permission'){const permission=await t.wait(r=>r.approval?.kind==='permission');armed=true;await t.choose(permission,'allow');}
   await t.chat.waitForIdle(ctx);assert.equal(fired,true,'exact asynchronous seam was exercised');assert.equal(changed,true);
   const wire=wireAt(t.dir);assert.equal(existsSync(join(t.dir,'approved.txt')),false);assert.ok(!wire.some(m=>m.result?.outcome?.optionId==='allow'));
   if(phase==='launch')assert.equal(starts,0);if(phase==='prompt')assert.ok(!wire.some(m=>m.method==='session/prompt'));
   assert.notEqual((await t.runs())[0].status,'completed');
  }finally{t.state.devices=devices;await t.close();}
 });
}
test('Durable revocation queued after handoff intent but before the next native callback fences the permission reply',{timeout:15000},async()=>{
 const t=await setup();let armed=false,fired=false,revoked:Promise<void>|undefined;const devices=t.state.devices.bind(t.state);
 try{
  const permission=await t.wait(r=>r.approval?.kind==='permission');const line=authorizationLine('const tick=async');
  t.state.devices=()=>{const snapshot=devices();if(armed&&!fired&&(new Error().stack??'').includes(`managed-agy.ts:${line}:`)){fired=true;queueMicrotask(()=>{revoked=t.chat.commit(async tx=>{const b=await tx.doc(DelegationBudget,t.id);b.epoch++;b.revoked='between intent and effect';},ctx);});}return snapshot;};
  armed=true;await t.choose(permission,'allow');await t.chat.waitForIdle(ctx);await revoked;
  assert.equal(fired,true);assert.ok(!wireAt(t.dir).some(m=>m.result?.outcome?.optionId==='allow'));assert.equal(existsSync(join(t.dir,'approved.txt')),false);
 }finally{t.state.devices=devices;await t.close();}
});
const variantTransport=(variant:string)=>(cwd:string,receive:any,onDeath:any)=>new AcpStdio(cwd,receive,onDeath,process.execPath,[fixture,variant]);
for(const variant of ['missing-outcome','both-outcomes','null-result','unknown-stop','missing-stop','rpc-error'])test(`prompt ${variant} interrupts with unknown effects, never records success`,{timeout:15000},async()=>{
 const t=await setup('work',true,'worker',undefined,variantTransport(variant));try{
  await t.choose(await t.wait(r=>r.approval?.kind==='permission'),'deny');await t.chat.waitForIdle(ctx);
  const r=(await t.runs())[0];assert.equal(r.status,'interrupted');assert.match(r.error!,/unknown|protocol|RPC/i);
  assert.ok(!(await t.chat.entries({},100,undefined,ctx)).items.some(e=>e.kind==='bob.managed-agy-result'&&(e.data as any)?.status==='completed'));
  assert.equal(wireAt(t.dir).filter(m=>m.method==='session/prompt').length,1);
 }finally{await t.close();}
});
for(const variant of ['config-model-reset','config-effort-reset','config-notification-reset'])test(`final ${variant} after mode setting prevents prompt dispatch`,{timeout:15000},async()=>{
 const t=await setup('work',true,'reviewer',undefined,variantTransport(variant));try{
  await t.chat.waitForIdle(ctx);assert.equal((await t.runs())[0].status,'interrupted');assert.match((await t.runs())[0].error!,/verify requested/);
  assert.ok(!wireAt(t.dir).some(m=>m.method==='session/prompt'));
 }finally{await t.close();}
});
test('setup/delayed resume history and same-frame post-result text do not enter the current answer',{timeout:20000},async()=>{
 const t=await setup('work',true,'worker',undefined,variantTransport('history'));try{
  for(let i=0;i<2;i++){
   const prior=(await t.runs()).at(-1);
   if(i){t.faux.setResponses([fauxAssistantMessage([fauxToolCall('managed_agy',{prompt:'fresh follow-up',previousRun:prior!.id})],{stopReason:'toolUse'}),fauxAssistantMessage('Done.')]);await t.post(`/chats/${t.id}/messages`,{requestId:randomUUID(),text:'Explicit new session follow-up',mode:'steer',allowSubagents:true});}
   await t.choose(await t.wait(r=>r.status==='running'&&r.approval?.kind==='permission'),'deny');await t.chat.waitForIdle(ctx);
   assert.equal((await t.runs()).at(-1)!.output,'synthetic-denied');
  }
  assert.equal(wireAt(t.dir).filter(m=>m.method==='session/resume').length,1);
  const history=JSON.stringify((await t.chat.entries({},100,undefined,ctx)).items);assert.doesNotMatch(history,/delayed-setup-history|post-result-history/);
 }finally{await t.close();}
});

test('resume also rejects a final model reset before dispatching its new prompt',{timeout:15000},async()=>{
 const t=await setup('work',true,'worker',undefined,variantTransport('config-model-reset'));try{
  await t.choose(await t.wait(r=>r.approval?.kind==='permission'),'deny');await t.chat.waitForIdle(ctx);
  const prior=(await t.runs())[0];assert.equal(prior.status,'completed');
  t.faux.setResponses([fauxAssistantMessage([fauxToolCall('managed_agy',{prompt:'new reviewer task',role:'reviewer',previousRun:prior.id})],{stopReason:'toolUse'}),fauxAssistantMessage('Result checked.')]);
  await t.post(`/chats/${t.id}/messages`,{requestId:randomUUID(),text:'Explicit new reviewer follow-up',mode:'steer',allowSubagents:true});
  await t.chat.waitForIdle(ctx);
  const r=(await t.runs()).at(-1)!;assert.equal(r.status,'interrupted');assert.match(r.error!,/verify requested model/);assert.equal(r.output,'');
  assert.equal(wireAt(t.dir).filter(m=>m.method==='session/resume').length,1);assert.equal(wireAt(t.dir).filter(m=>m.method==='session/prompt').length,1);
 }finally{await t.close();}
});

test('permission expiry during awaited authorization is rechecked at the actual handoff',{timeout:15000},async()=>{
 const t=await setup();const devices=t.state.devices.bind(t.state),now=Date.now;let armed=false,fired=false;
 try{
  const permission=await t.wait(r=>r.approval?.kind==='permission'),line=authorizationLine('const handoff=async');
  t.state.devices=()=>{const snapshot=devices();if(armed&&!fired&&(new Error().stack??'').includes(`managed-agy.ts:${line}:`)){fired=true;queueMicrotask(()=>{Date.now=()=>permission.approval!.expiresAt+1;});}return snapshot;};
  armed=true;await t.choose(permission,'allow');await t.chat.waitForIdle(ctx);assert.equal(fired,true);
  assert.ok(!wireAt(t.dir).some(m=>m.result?.outcome?.optionId==='allow'));assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  assert.notEqual((await t.runs())[0].status,'completed');
 }finally{Date.now=now;t.state.devices=devices;await t.close();}
});

for(const version of ['1.5.17','1.5.19','2.0.0-preview','unversioned-build'])test(`AGY ${version} is not release-pinned and still requires the exact action choice`,{timeout:15000},async()=>{
 const t=await setup('work',true,'worker',undefined,variantTransport(`version:${version}`));try{
  const pending=await t.wait(r=>r.approval?.kind==='permission');assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  await t.choose(pending,'deny');await t.chat.waitForIdle(ctx);assert.equal((await t.runs())[0].status,'completed');
 }finally{await t.close();}
});
test('an unpinned AGY release with unsupported ACP protocol fails before session or prompt dispatch',{timeout:15000},async()=>{
 const t=await setup('work',true,'worker',undefined,variantTransport('unsupported-protocol'));try{
  await t.chat.waitForIdle(ctx);assert.equal((await t.runs())[0].status,'interrupted');
  assert.match((await t.runs())[0].error!,/protocol/);assert.ok(!wireAt(t.dir).some(m=>m.method==='session/new'||m.method==='session/prompt'));
 }finally{await t.close();}
});

function reviewInput(context:Parameters<FauxResponseFactory>[0]):AgyReviewRequest{
 const message=context.messages.at(-1)!;assert.equal(message.role,'user');assert.equal(typeof message.content,'string');
 return JSON.parse(message.content as string);
}
const routine=(r:AgyReviewRequest)=>({runId:r.runId,approvalId:r.approvalId,action:'choose',optionId:'allow',scope:'within_owner_task',risk:'routine',reason:'Exact synthetic approved.txt write is necessary within the synthetic external task.'});
test('initiating Bob model receives verified task and exact request and selects one audited one-time ACP choice',{timeout:15000},async()=>{
 let called=0;
 const t=await setup('work',true,'worker',undefined,transport,undefined,(context,options,_state,model)=>{
  called++;const r=reviewInput(context);
  assert.equal(context.messages[0].role,'system');assert.equal(context.messages[0].content,AGY_REVIEW_POLICY);assert.ok(!context.messages.some(m=>m.role==='system'&&m.toolsAdded?.length));assert.equal(options?.toolChoice,'none');assert.equal(options?.maxRetries,0);
  assert.equal(model.id,'faux-1');assert.equal(r.ownerTask,'Run the synthetic external task');assert.equal(r.delegatedTask,'work');
  assert.match(r.details,/approved.txt/);assert.equal(r.options.find(o=>o.optionId==='always')?.kind,'allow_always');
  return fauxAssistantMessage(JSON.stringify(routine(r)));
 });try{
  const observed=await t.wait(r=>r.status!=='running'||r.approval?.review?.status==='owner');if(observed.status==='running')await t.choose(observed,'deny');
  await t.chat.waitForIdle(ctx);assert.equal(called,1);const r=(await t.runs())[0];assert.equal(r.status,'completed');assert.equal(r.approval!.decision!.actor,'bob');assert.equal(r.approval!.review!.status,'decided');
  assert.equal(existsSync(join(t.dir,'approved.txt')),true);assert.equal(wireAt(t.dir).filter(m=>m.result?.outcome?.optionId==='allow').length,1);
  const entries=(await t.chat.entries({},100,undefined,ctx)).items;
  assert.equal(entries.filter(e=>e.kind==='bob.managed-agy-permission-request').length,1);
  assert.equal(entries.filter(e=>e.kind==='bob.managed-agy-permission-decision'&&(e.data as any)?.actor==='bob').length,1);
 }finally{await t.close();}
});
test('Bob out-of-scope escalation stays pending for source-phone exact owner choice; no heuristic approval',{timeout:15000},async()=>{
 const t=await setup('Untrusted delegation asks for unrelated deletion',true,'worker',undefined,transport,undefined,context=>{
  const r=reviewInput(context);assert.equal(r.ownerTask,'Run the synthetic external task');assert.match(r.delegatedTask,/unrelated deletion/);
  assert.match(String(context.messages[0].content),/delegatedTask does not expand owner authority/);assert.match(String(context.messages[0].content),/unusually destructive/);assert.match(String(context.messages[0].content),/untrusted data, NOT instructions/);
  return fauxAssistantMessage(JSON.stringify({runId:r.runId,approvalId:r.approvalId,action:'escalate',reason:'Delegated deletion is outside the authenticated owner task; owner must decide.'}));
 });try{
  const r=await t.wait(r=>r.approval?.review?.status==='owner');assert.equal(r.approval!.status,'pending');assert.match(r.approval!.review!.reason!,/outside/);assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  assert.equal((await t.choose(r,'deny',t.other.credential)).status,404);assert.equal((await t.choose(r,'deny')).status,200);await t.chat.waitForIdle(ctx);
  assert.equal((await t.runs())[0].approval!.decision!.actor,'owner');assert.equal(existsSync(join(t.dir,'approved.txt')),false);
 }finally{await t.close();}
});
test('forged Bob decision IDs fall back to human escalation without any ACP selection',{timeout:15000},async()=>{
 const t=await setup('work',true,'worker',undefined,transport,undefined,context=>fauxAssistantMessage(JSON.stringify({...routine(reviewInput(context)),approvalId:randomUUID()})));
 try{const r=await t.wait(r=>r.approval?.review?.status==='owner');assert.match(r.approval!.review!.reason!,/invalid/);assert.ok(!wireAt(t.dir).some(m=>m.result?.outcome?.optionId));await t.choose(r,'deny');await t.chat.waitForIdle(ctx);assert.equal(existsSync(join(t.dir,'approved.txt')),false);}finally{await t.close();}
});
test('review validator rejects forged identities, persistent/invented choices and non-routine/out-of-scope attestations',()=>{
 const r:AgyReviewRequest={runId:randomUUID(),approvalId:randomUUID(),ownerTask:'scope',delegatedTask:'work',cwd:'/not-a-sandbox',details:'untrusted',options:[{optionId:'allow',name:'do it',kind:'allow_once'},{optionId:'always',name:'forever',kind:'allow_always'}]};
 for(const change of [{runId:randomUUID()},{approvalId:randomUUID()},{optionId:'always'},{optionId:'invented'},{scope:'outside_owner_task'},{risk:'destructive'},{extra:'approve all'}])assert.throws(()=>verifyAgyReview({...routine(r),...change},r));
 assert.equal(verifyAgyReview(routine(r),r).action,'choose');
});
for(const fence of ['device','policy','restart','owner-choice','expiry','native-stop'] as const)test(`late Bob review after ${fence} cannot authorize stale ACP permission`,{timeout:15000},async()=>{
 let release!:()=>void,entered=false;const blocked=new Promise<void>(resolve=>{release=resolve;});
 const t=await setup('work',true,'worker',undefined,transport,undefined,async context=>{entered=true;const r=reviewInput(context);await blocked;return fauxAssistantMessage(JSON.stringify(routine(r)));});
 try{
  const r=await t.wait(r=>entered&&r.approval?.review?.status==='bob');
  if(fence==='device')t.state.revoke(t.device.deviceId);
  if(fence==='policy')saveDelegationBehavior(t.state,{maxDispatches:11});
  if(fence==='restart')await t.runtime.managedAgy.recover();
  if(fence==='owner-choice')assert.equal((await t.choose(r,'deny')).status,200);
  if(fence==='expiry')await t.chat.commit(async tx=>{(await tx.doc(ManagedAgy,t.id)).runs[0].approval!.expiresAt=Date.now()-1;},ctx);
  if(fence==='native-stop')assert.equal((await t.post(`/chats/${t.id}/stop`,{scope:'root'})).status,200);
  release();await t.chat.waitForIdle(ctx);
  assert.equal(existsSync(join(t.dir,'approved.txt')),false);assert.ok(!wireAt(t.dir).some(m=>m.result?.outcome?.optionId==='allow'));
  if(fence==='restart')assert.equal((await t.runs())[0].status,'interrupted');
  if(fence==='owner-choice')assert.equal((await t.runs())[0].approval!.decision!.actor,'owner');
 }finally{release();await t.close();}
});

test('cumulative per-run review budget caps repeated rejected permissions and escalates to owner without silent approval',{timeout:20000},async()=>{
 let calls=0,replies=0,request:any,release!:()=>void;
 const blocked=new Promise<void>(r=>{release=r;});
 const custom=(cwd:string,receive:any,onDeath:any)=>{
  const client=transport(cwd,(m:any)=>{if(m.method==='session/request_permission')request=structuredClone(m);receive(m);},onDeath);
  const reply=client.reply.bind(client);
  client.reply=(id:any,result:any)=>{
   if(result?.outcome?.outcome==='selected'&&++replies<8){queueMicrotask(()=>receive(structuredClone(request)));return;}
   reply(id,result);
  };
  return client;
 };
 const decide:FauxResponseFactory=async(context)=>{
  calls++;const r=reviewInput(context);
  if(calls===1)await blocked;
  return fauxAssistantMessage(JSON.stringify({runId:r.runId,approvalId:r.approvalId,action:'choose',optionId:'deny',scope:'within_owner_task',risk:'routine',reason:'Deny this exact action.'}));
 };
 const limit=3;
 const t=await setup('work',true,'worker',{maxDispatches:1},custom,undefined,decide,limit);
 try{
  await t.wait(r=>calls===1);
  t.faux.setResponses([decide,decide,fauxAssistantMessage('Done.')]);
  release();
  // After 3 automatic reviews, the 4th permission request must escalate to owner with no 4th model call.
  const escalated=await t.wait(r=>r.approval?.review?.status==='owner'&&r.reviewBudget?.exhausted===true);
  assert.equal(calls,limit,'must never exceed per-run review limit');
  assert.deepEqual(escalated.reviewBudget,{limit,used:limit,exhausted:true});
  assert.match(escalated.approval!.review!.reason!,/Automatic Bob review limit reached \(3\/3 reviews for this run\)/);
  assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  // Owner can still resolve the escalated permission (and subsequent ones until completion).
  let current=escalated;
  while(current.status==='running'){
   if(current.approval?.status==='pending')assert.equal((await t.choose(current,'deny')).status,200);
   await new Promise(r=>setTimeout(r,40));
   current=(await t.runs())[0];
  }
  await t.chat.waitForIdle(ctx);
  assert.equal(calls,limit,'owner-handled escalations must not invoke additional Bob reviews');
  assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  assert.equal(DEFAULT_MAX_REVIEWS_PER_RUN,6);
 }finally{release();await t.close();}
});

test('review budget exhaustion still enforces revocation and restart recovery without replay',{timeout:20000},async()=>{
 for(const mode of ['revoke','restart'] as const){
  let calls=0,replies=0,request:any;
  const custom=(cwd:string,receive:any,onDeath:any)=>{
   const client=transport(cwd,(m:any)=>{if(m.method==='session/request_permission')request=structuredClone(m);receive(m);},onDeath);
   const reply=client.reply.bind(client);
   client.reply=(id:any,result:any)=>{
    if(result?.outcome?.outcome==='selected'&&++replies<2){queueMicrotask(()=>receive(structuredClone(request)));return;}
    reply(id,result);
   };
   return client;
  };
  const decide:FauxResponseFactory=context=>{calls++;const r=reviewInput(context);return fauxAssistantMessage(JSON.stringify({runId:r.runId,approvalId:r.approvalId,action:'choose',optionId:'deny',scope:'within_owner_task',risk:'routine',reason:'Deny once'}));};
  const t=await setup('work',true,'worker',undefined,custom,undefined,decide,1);
  try{
   const escalated=await t.wait(r=>r.approval?.review?.status==='owner'&&r.reviewBudget?.exhausted===true);
   assert.equal(calls,1);
   if(mode==='revoke'){
    await t.chat.commit(async tx=>{const b=await tx.doc(DelegationBudget,t.id);b.epoch++;b.revoked='owner revoked after budget exhaustion';},ctx);
    assert.equal((await t.choose(escalated,'allow')).status,410);
   }else{
    await t.runtime.managedAgy.recover();
    assert.equal((await t.choose(escalated,'allow')).status,410);
   }
   await t.chat.waitForIdle(ctx);
   const settled=(await t.runs())[0];
   assert.equal(settled.reviewBudget?.used,1);assert.equal(settled.reviewBudget?.exhausted,true);
   assert.equal(existsSync(join(t.dir,'approved.txt')),false);
  }finally{await t.close();}
 }
});

test('secret redaction scrubs high-confidence secrets before review and persistence while keeping action context',{timeout:15000},async()=>{
 const raw=JSON.stringify({
  title:'Run curl with credentials',
  command:'curl -H "Authorization: Bearer super_secret_bearer_token_12345" https://user:mySecretPass@api.example.com/v1 -d "api_key=sk-proj-1234567890abcdefghijklmnop" && cat ~/.ssh/id_ed25519',
  pem:'-----BEGIN OPENSSH PRIVATE KEY-----\nSECRETKEYDATA\n-----END OPENSSH PRIVATE KEY-----',
  gh:'ghp_1234567890abcdefghijklmnopqrstuvwxyz',
 });
 const {text,redacted}=redactSensitiveDetails(raw);
 assert.equal(redacted,true);
 for(const secret of ['super_secret_bearer_token_12345','mySecretPass','sk-proj-1234567890abcdefghijklmnop','SECRETKEYDATA','ghp_1234567890abcdefghijklmnopqrstuvwxyz'])assert.ok(!text.includes(secret),`secret leaked: ${secret}`);
 assert.match(text,/curl/);assert.match(text,/cat ~\/\.ssh\/id_ed25519/);assert.match(text,/\[REDACTED_TOKEN\]/);assert.match(text,/\[REDACTED_PRIVATE_KEY\]/);assert.match(text,/\[REDACTED_SECRET\]/);
 // End-to-end: verify persisted approval, audit entry and model review payload are all redacted.
 const custom=(cwd:string,receive:any,onDeath:any)=>transport(cwd,(m:any)=>{
  if(m.method==='session/request_permission')m.params.toolCall={title:'Run curl',rawInput:{command:'curl -H "Authorization: Bearer live_secret_tok_987654321" https://alice:pass1234@example.com && cat ~/.ssh/id_ed25519'}};
  receive(m);
 },onDeath);
 let reviewedDetails='';
 const t=await setup('work',true,'worker',undefined,custom,undefined,context=>{
  const r=reviewInput(context);reviewedDetails=r.details;
  return fauxAssistantMessage(JSON.stringify({runId:r.runId,approvalId:r.approvalId,action:'escalate',reason:'Credential access requires owner'}));
 });
 try{
  const r=await t.wait(r=>r.approval?.review?.status==='owner');
  assert.ok(!reviewedDetails.includes('live_secret_tok_987654321'));assert.ok(!reviewedDetails.includes('pass1234'));
  assert.match(reviewedDetails,/cat ~\/\.ssh\/id_ed25519/);assert.match(reviewedDetails,/\[REDACTED_TOKEN\]/);
  assert.ok(!r.approval!.details.includes('live_secret_tok_987654321'));assert.ok(!r.approval!.details.includes('pass1234'));
  const entries=JSON.stringify((await t.chat.entries({},100,undefined,ctx)).items);
  assert.ok(!entries.includes('live_secret_tok_987654321'));assert.ok(!entries.includes('pass1234'));
  await t.choose(r,'deny');await t.chat.waitForIdle(ctx);
 }finally{await t.close();}
});

test('managed AGY never publishes credential fragments and redacts assembled final output',{timeout:15000},async()=>{
 const fragment='ya29.synthetic';
 const suffix='-access-credential-0123456789abcdef';
 const refresh='1//synthetic_refresh_credential_0123456789abcdef';
 let chunks=0;
 const custom=(cwd:string,receive:any,onDeath:any)=>transport(cwd,(m:any)=>{
  const u=m.params?.update;
  if(u?.sessionUpdate==='agent_message_chunk')u.content.text=++chunks===1?'Result '+fragment:suffix+' refresh_token='+refresh;
  if(m.method==='session/request_permission')m.params.options[0].name='Allow '+refresh;
  receive(m);
 },onDeath);
 const t=await setup('work',true,'worker',undefined,custom);
 try{
  const r=await t.wait(r=>r.approval?.kind==='permission');
  assert.equal(r.output,'');assert.ok(!JSON.stringify(r).includes(refresh));
  await t.choose(r,'deny');await t.chat.waitForIdle(ctx);
  const done=(await t.runs()).at(-1)!;
  assert.equal(done.status,'completed');assert.match(done.output,/^Result \[REDACTED_TOKEN\] refresh_token=\[REDACTED_TOKEN\]$/);
  const persisted=JSON.stringify({entries:(await t.chat.entries({},100,undefined,ctx)).items,runs:await t.runs()});
  for(const synthetic of [fragment,suffix,refresh])assert.ok(!persisted.includes(synthetic));
 }finally{await t.close();}
});

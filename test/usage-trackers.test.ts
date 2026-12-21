import test from 'node:test';
import assert from 'node:assert/strict';
import {createUsageTrackers} from '../src/usage-trackers.js';

test('usage trackers cache fresh readings, revalidate stale readings in background, and auto-detect missing CLIs',async()=>{
 let now=1_000,codexCalls=0,agyCalls=0;
 const trackers=createUsageTrackers({
  now:()=>now,
  freshTtlMs:20_000,
  staleMaxMs:120_000,
  detectCodex:async()=>true,
  detectAgy:async()=>true,
  detectGrok:async()=>true,
  readCodex:async()=>{codexCalls++;return {status:'ok',windows:[{minutes:300,remaining:90-codexCalls}]};},
  readAgy:async()=>{agyCalls++;return {status:'ok',groups:[{name:'Neon',buckets:[{id:'b1',name:'5h',window:'5h',remaining:80-agyCalls}]}]};},
 });
 try{
  // First read populates cache
  const first=await trackers.snapshot();
  assert.equal(first.codex.detected,true);
  assert.equal(first.codex.data.status,'ok');
  assert.equal(first.agy.detected,true);
  assert.equal(first.agy.data.status,'ok');
  assert.equal(first.grok.detected,true);
  assert.equal(first.grok.status,'unsupported');
  assert.equal(codexCalls,1);
  assert.equal(agyCalls,1);

  // Within fresh TTL: served instantly from cache with 0 extra reads
  now+=5_000;
  const cached=await trackers.snapshot();
  assert.equal(codexCalls,1);
  assert.equal(agyCalls,1);
  assert.deepEqual(cached.codex.data,first.codex.data);

  // Past fresh TTL but within stale window: returns cached immediately and kicks off background refresh
  now+=25_000;
  const stale=await trackers.snapshot();
  assert.deepEqual(stale.codex.data,first.codex.data);
  await new Promise(r=>setTimeout(r,15));
  assert.equal(codexCalls,2);
  assert.equal(agyCalls,2);

  // Force refresh always reads live
  const forced=await trackers.snapshot({force:true});
  assert.equal(codexCalls,3);
  assert.equal(agyCalls,3);
  assert.equal(forced.codex.data.status,'ok');
 }finally{trackers.close();}
});

test('usage trackers report missing without spawning CLI readers when binaries are absent',async()=>{
 let called=false;
 const trackers=createUsageTrackers({
  detectCodex:async()=>false,
  detectAgy:async()=>false,
  detectGrok:async()=>false,
  readCodex:async()=>{called=true;return {status:'unavailable'};},
  readAgy:async()=>{called=true;return {status:'unavailable'};},
 });
 try{
  const view=await trackers.snapshot();
  assert.equal(called,false);
  assert.equal(view.codex.detected,false);
  assert.equal(view.codex.data.status,'missing');
  assert.equal(view.agy.detected,false);
  assert.equal(view.agy.data.status,'missing');
  assert.equal(view.grok.detected,false);
  assert.equal(view.grok.status,'missing');
 }finally{trackers.close();}
});

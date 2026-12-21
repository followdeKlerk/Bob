import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotDelivery} from '../src/snapshot-delivery.js';
import {spliceRunningRuntime} from '../src/runtime-activity-stream.js';

test('a running ACP update splices runtime state and leaves the transcript object alone',()=>{
 const entries=[{id:1,text:'stable transcript'}];
 const view={activity:'idle',entries,docs:{'bob.runtime':{runtime:'agy',activeRun:{id:'run-1',status:'running',progress:'Starting…'}}}};
 const next=spliceRunningRuntime(view,{activeRun:{id:'run-1',status:'running',progress:'Working…'}});
 assert.ok(next);
 assert.equal(next.activity,'working');
 assert.equal(next.entries,entries);
 assert.equal(next.docs['bob.runtime'].activeRun.progress,'Working…');
 assert.equal(view.docs['bob.runtime'].activeRun.progress,'Starting…');
});

test('settlement and a different run still require a full snapshot',()=>{
 const view={activity:'working',docs:{'bob.runtime':{activeRun:{id:'run-1',status:'running'}}}};
 assert.equal(spliceRunningRuntime(view,{activeRun:{id:'run-1',status:'completed'}}),undefined);
 assert.equal(spliceRunningRuntime(view,{activeRun:{id:'run-2',status:'running'}}),undefined);
 assert.equal(spliceRunningRuntime(view,{}),undefined);
});

test('a runtime activity offer does not discard a pending transcript watch',async()=>{
 const reads:string[]=[];
 let release:()=>void=()=>{};
 const held=new Promise<void>(resolve=>{release=resolve;});
 const delivery=createSnapshotDelivery<{kind:'watch'|'runtime';entries:number}>({
  heartbeats:false,patches:false,authorized:()=>true,
  coalesce:(pending,next)=>pending.kind==='watch'&&next.kind==='runtime'?pending:next,
  read:async value=>{reads.push(value.kind+':'+value.entries);if(reads.length===1)await held;return JSON.stringify(value);},
  write:async()=>{},
  heartbeat:()=>'{}',
  end(){},
 });
 delivery.offer({kind:'watch',entries:1});
 await Promise.resolve();
 delivery.offer({kind:'watch',entries:2});
 delivery.offer({kind:'runtime',entries:0});
 release();
 await new Promise(r=>setTimeout(r,400));
 assert.deepEqual(reads,['watch:1','watch:2']);
 delivery.stop();
});

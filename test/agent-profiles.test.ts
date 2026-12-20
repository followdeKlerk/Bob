import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {agentCatalogue,archiveAgentProfile,createAgentProfile,deleteAgentProfile,listAgentProfiles,readAgentForLaunch,readBobPhoto,updateAgentProfile,updateBobPhoto,validateAgentProfile} from '../src/agent-profiles.js';
import {safeAgentMascot,type AgentMascot} from '../src/agent-mascot.js';
import {deflateSync} from 'node:zlib';
const value={name:'Researcher',purpose:'Find facts',instructions:'Private instructions',wisp:{variant:'classic',palette:'sage'}};
test('native profiles: revisions, catalogue privacy, snapshots, archive, reopen and workstation isolation',{timeout:30000},async()=>{
 const a=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agent-a-'))),b=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agent-b-')));
 let ra=await openRuntime(a);const rb=await openRuntime(b);
 try{
  assert.deepEqual(await listAgentProfiles(ra.library),[]);
  const p=await createAgentProfile(ra.library,value),other=await createAgentProfile(rb.library,{...value,instructions:'Other workstation'});
  assert.notEqual(p.id,other.id);
  assert.deepEqual(await agentCatalogue(ra.library),[{id:p.id,name:p.name,purpose:p.purpose}]);
  const snap=await readAgentForLaunch(ra.library,p.id);snap.instructions='mutated';assert.equal((await readAgentForLaunch(ra.library,p.id)).instructions,value.instructions);
  const updated=await updateAgentProfile(ra.library,p.id,1,{...value,name:'Edited'});assert.equal(updated.revision,2);
  await assert.rejects(updateAgentProfile(ra.library,p.id,1,value),/revision conflict/);
  const races=await Promise.allSettled([updateAgentProfile(ra.library,p.id,2,value),updateAgentProfile(ra.library,p.id,2,value)]);assert.equal(races.filter(r=>r.status==='fulfilled').length,1);
  const archived=await archiveAgentProfile(ra.library,p.id,3,true);assert.equal(archived.revision,4);
  assert.deepEqual(await agentCatalogue(ra.library),[]);await assert.rejects(readAgentForLaunch(ra.library,p.id),/not found/);
  assert.equal((await agentCatalogue(rb.library)).length,1);
  await ra.close();ra=await openRuntime(a);
  assert.equal((await listAgentProfiles(ra.library))[0].archived,true);
  await archiveAgentProfile(ra.library,p.id,4,false);assert.equal((await readAgentForLaunch(ra.library,p.id)).revision,5);
  await assert.rejects(deleteAgentProfile(ra.library,p.id,4),/revision conflict/);await deleteAgentProfile(ra.library,p.id,5);assert.deepEqual(await listAgentProfiles(ra.library),[]);
  assert.equal((await readAgentForLaunch(rb.library,other.id)).instructions,'Other workstation');
 }finally{await ra.close();await rb.close();a.close();b.close();}
});
test('validation rejects malformed, excessive and unsupported input',async()=>{
 for(const v of [{...value,name:'  '},{...value,purpose:'two\nlines'},{...value,instructions:'x'.repeat(20001)},{...value,wisp:{variant:'bad',palette:'sage'}},{...value,credentials:'secret'},{...value,route:{provider:'bob-ad-private',model:'x'}}])assert.throws(()=>validateAgentProfile(v));
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agent-invalid-'))),r=await openRuntime(state);
 try{await assert.rejects(createAgentProfile(r.library,{...value,route:{provider:'openai',model:'unknown'}}),/registry required/);await assert.rejects(readAgentForLaunch(r.library,'__proto__'));await assert.rejects(readAgentForLaunch(r.library,randomUUID()),/not found/);assert.deepEqual(await listAgentProfiles(r.library),[]);}finally{await r.close();state.close();}
});

test('mascot lifecycle on saved profiles and bobPhoto: create, preserve, update, clear and validate',{timeout:30000},async()=>{
 function tinyPng(){
  function chunk(type:string,data:Buffer){const name=Buffer.from(type);let c=0xffffffff;for(const byte of Buffer.concat([name,data])){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}const n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([n,name,data,crc]);}
  const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
  return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,30,80,120,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');
 }
 const mascotA:AgentMascot={body:'bot',eyes:'visor',hat:'antenna',palette:'cobalt'};
 const mascotB:AgentMascot={body:'owl',eyes:'glasses',hat:'wizard',palette:'plum'};
 assert.deepEqual(safeAgentMascot(mascotA),mascotA);
 for(const bad of [null,undefined,{},{...mascotA,body:'dragon'},{...mascotA,extra:1}])assert.equal(safeAgentMascot(bad),undefined);
 assert.throws(()=>validateAgentProfile({...value,mascot:{...mascotA,hat:'sombrero'}}));
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-agent-mascot-')));
 let r=await openRuntime(state);
 try{
  const created=await createAgentProfile(r.library,{...value,mascot:mascotA});
  assert.deepEqual(created.mascot,mascotA);
  // Creating with mascot: null omits mascot from stored shape.
  const noMascot=await createAgentProfile(r.library,{...value,name:'Plain',mascot:null});
  assert.equal('mascot' in noMascot,false);
  // Older client update omitting mascot preserves existing mascot.
  const preserved=await updateAgentProfile(r.library,created.id,1,{...value,purpose:'Updated purpose'});
  assert.deepEqual(preserved.mascot,mascotA);
  // Explicit update changes mascot.
  const changed=await updateAgentProfile(r.library,created.id,2,{...value,mascot:mascotB});
  assert.deepEqual(changed.mascot,mascotB);
  // Explicit null clears mascot cleanly.
  const cleared=await updateAgentProfile(r.library,created.id,3,{...value,mascot:null});
  assert.equal('mascot' in cleared,false);
  assert.equal((await readAgentForLaunch(r.library,created.id)).mascot,undefined);
  // bobPhoto mascot: set mascot alone, then set photo preserving mascot, then clear mascot preserving photo.
  const png=tinyPng();
  assert.deepEqual(await readBobPhoto(r.library),{revision:0,photo:null});
  const b1=await updateBobPhoto(r.library,0,undefined,mascotA);
  assert.deepEqual(b1,{revision:1,photo:null,mascot:mascotA});
  const b2=await updateBobPhoto(r.library,1,png);
  assert.deepEqual(b2,{revision:2,photo:png,mascot:mascotA});
  await r.close();r=await openRuntime(state);
  assert.deepEqual(await readBobPhoto(r.library),{revision:2,photo:png,mascot:mascotA});
  const b3=await updateBobPhoto(r.library,2,undefined,mascotB);
  assert.deepEqual(b3,{revision:3,photo:png,mascot:mascotB});
  const b4=await updateBobPhoto(r.library,3,undefined,null);
  assert.deepEqual(b4,{revision:4,photo:png});
  assert.equal('mascot' in b4,false);
  await assert.rejects(updateBobPhoto(r.library,3,undefined,mascotA),/revision conflict/);
 }finally{await r.close();state.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {agentCatalogue,archiveAgentProfile,createAgentProfile,deleteAgentProfile,listAgentProfiles,readAgentForLaunch,updateAgentProfile,validateAgentProfile} from '../src/agent-profiles.js';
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

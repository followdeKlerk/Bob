import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import type {ConversationId,TaskId} from '@earendil-works/pi-durable';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {archiveAgentProfile,createAgentProfile,updateAgentProfile} from '../src/agent-profiles.js';
import {createAgentCatalogueExtension,readAuthorizedCatalogue} from '../src/agent-catalogue.js';
import {createCatalogueHandoffFence} from '../src/agent-catalogue-fence.js';
import {ownerInputProof} from '../src/owner-input-proof.js';

const value={name:'Reviewer',purpose:'Review code',instructions:'PRIVATE instructions',wisp:{variant:'classic',palette:'sage'}};
test('unregistered catalogue: transactional gate, live sanitized stable summaries, archive and restart',{timeout:30000},async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-catalogue-')));let runtime=await openRuntime(state);
 const source=123 as ConversationId,task=456 as TaskId;
 let allowed=true,checks=0;
 // Fixture gate only; production must install its own native provenance adapter.
 const authorize=async(_tx:unknown,id:ConversationId,tid:TaskId)=>{checks++;if(!allowed||id!==source||tid!==task)throw Error('denied');};
 try{
  const ext=createAgentCatalogueExtension(runtime.harness,runtime.library.id,authorize,createCatalogueHandoffFence(state),ownerInputProof(state));
  assert.equal(ext.name,'bob.agent-catalogue');assert.equal(ext.sections?.length??0,0);
  assert.equal(ext.tools?.length,1);assert.equal(ext.tools?.[0].name,'agent_catalogue');
  assert.doesNotMatch(JSON.stringify(ext.tools?.[0].parameters),/PRIVATE|Reviewer|spawn/i);
  assert.equal(runtime.registry.snapshot().extension('bob.agent-catalogue'),undefined);
  const read=(id=source,tid=task)=>readAuthorizedCatalogue(runtime.harness,runtime.library.id,id,tid,authorize,ctx);
  const a=await createAgentProfile(runtime.library,value),b=await createAgentProfile(runtime.library,{...value,name:'Researcher'});
  const expected=[a,b].map(({id,name,purpose})=>({id,name,purpose})).sort((x,y)=>x.id<y.id?-1:1);
  assert.deepEqual(await read(),expected);assert.doesNotMatch(JSON.stringify(await read()),/PRIVATE|instructions|wisp|route/);
  await assert.rejects(read(999 as ConversationId),/denied/);await assert.rejects(read(source,999 as TaskId),/denied/);
  allowed=false;await assert.rejects(read(),/denied/);allowed=true;
  await updateAgentProfile(runtime.library,a.id,1,{...value,name:'Updated'});
  await archiveAgentProfile(runtime.library,b.id,1,true);
  assert.deepEqual(await read(),[{id:a.id,name:'Updated',purpose:value.purpose}]);
  await runtime.close();runtime=await openRuntime(state);
  assert.deepEqual(await read(),[{id:a.id,name:'Updated',purpose:value.purpose}]);
  assert.ok(checks>=7);
 }finally{await runtime.close();state.close();}
});

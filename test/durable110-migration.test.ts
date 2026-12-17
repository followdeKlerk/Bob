import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {ChatMeta} from '../src/documents.js';
import {MaintenanceStore,MaintenanceSupervisor,type Release} from '../src/maintenance.js';
import {
 assertBridgeActivation,
 assertReleaseFloor,
 assertRuntimeFloor,
 pi110Fingerprint,
 pi110SupervisorProtocol,
 pi151Fingerprint,
 patchSupervisorProtocol,
 prepareFreshPi151Floor,
 preparePi110Floor,
 readControlFloor,
 supervisorProtocol,
 type Pi110MigrationIntent,
 type SupervisorEvidence,
} from '../src/maintenance-migration.js';

function fakeRelease(dir:string,name:string,durableVersion:'1.5.1'|'1.10.0',compatibility:string):Release{
 const root=join(dir,name);
 mkdirSync(join(root,'dist'),{recursive:true});
 const cli=join(root,'dist/cli.js');
 writeFileSync(cli,'#!/usr/bin/env node\n');
 writeFileSync(join(root,'package.json'),JSON.stringify({name:'@bob-local/cli',version:'0.3.0',dependencies:{'@earendil-works/pi-durable':durableVersion}}));
 return {id:name,cli,compatibility,durableVersion,sourceHash:`hash-${name}`};
}

/** Build a real Bob durable.sqlite with a saved chat + transcript, then encode it in exact
 * Pi 1.5.1 on-disk format (durable_schema v2 with JSON-quoted indexed strings + control-v4 pi151 floor). */
async function seedSynthetic151State(parentDir:string,stateDir:string,release151:Release){
 const seedDir=join(parentDir,'seed');
 const models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(faux.provider);
 faux.setResponses([fauxAssistantMessage('saved in 1.5.1')]);
 const seedState=new State(seedDir);
 seedState.set('model',{provider:'faux',modelId:'faux-1'});
 const rt=await openRuntime(seedState,models);
 let chatId:any;
 try{
  const chat=await rt.harness.createConversation({ownership:{kind:'ownerless'},agent:{model:{provider:'faux',modelId:'faux-1'}}},ctx);
  chatId=chat.id;
  await rt.harness.commit(async tx=>{(await tx.doc(ChatMeta,chat.id)).title='Saved 1.5.1 chat';},ctx);
  const sub=await chat.submit({type:'input',content:'remember this from 1.5.1',requestId:'req-151-chat'},ctx);
  await sub.wait(ctx);
  await chat.waitForIdle(ctx);
 }finally{await rt.close();seedState.close();}

 // Prepare control.sqlite with exact Pi 1.5.1 (control-v4) floor while durable.sqlite is absent.
 const s=new State(stateDir);
 s.set('model',{provider:'faux',modelId:'faux-1'});
 s.close();
 prepareFreshPi151Floor(stateDir,release151);

 // Copy durable.sqlite and convert indexed strings + schema version to exact 1.5.1 (v2) representation.
 const dbPath=join(stateDir,'durable.sqlite');
 copyFileSync(join(seedDir,'durable.sqlite'),dbPath);
 const db=new DatabaseSync(dbPath);
 try{
  db.exec('BEGIN IMMEDIATE');
  db.exec(`UPDATE tasks SET kind = json_quote(kind)`);
  db.exec(`UPDATE submissions SET request_id = json_quote(request_id) WHERE request_id IS NOT NULL`);
  db.exec(`UPDATE documents SET kind = json_quote(kind), key_value = json_quote(key_value)`);
  db.exec(`UPDATE durable_schema SET version = 2 WHERE singleton = 1`);
  db.exec('COMMIT');
 }finally{db.close();}
 rmSync(seedDir,{recursive:true,force:true});
 return chatId;
}

test('1.5.1 -> 1.10.0 supervisor crossing backs up, migrates SQLite v2->v3, reopens saved chat, and refuses downgrade',{timeout:25000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-pi110-upgrade-'));
 try{
  const stateDir=join(dir,'state'),home=join(dir,'maint');
  const prev=fakeRelease(dir,'rel-151','1.5.1',pi151Fingerprint);
  const next=fakeRelease(dir,'rel-110','1.10.0',pi110Fingerprint);
  const chatId=await seedSynthetic151State(dir,stateDir,prev);

  // Direct open on 1.10.0 must refuse uncrossed 1.5.1 state (v4 floor + existing durable.sqlite).
  assert.throws(()=>new State(stateDir),/Pi 1\.10\.0|Pi 1\.5\.1/);

  // Bridge evidence check requires exact bob-pi110-v1 protocol + live pid + exact 1.5.1 identity.
  const evidence:SupervisorEvidence={
   supervisorProtocol,patchSupervisorProtocol,pi110SupervisorProtocol,
   pid:process.pid,release:{id:prev.id,cli:prev.cli,compatibility:prev.compatibility,sourceHash:prev.sourceHash},at:Date.now(),
  };
  assertBridgeActivation(prev,next,evidence);
  assert.throws(()=>assertBridgeActivation(prev,next,{...evidence,pi110SupervisorProtocol:undefined}),/bob-pi110-v1/);

  // Execute explicit supervisor floor crossing (verified backup -> control-v5 commit).
  const store=new MaintenanceStore(home);
  const intent:Pi110MigrationIntent={protocol:pi110SupervisorProtocol,previous:prev,candidate:next,phase:'intent'};
  store.set('active',prev);
  store.set('pi110MigrationIntent',intent);
  preparePi110Floor(home,stateDir,store,intent);

  const committedIntent=store.get<Pi110MigrationIntent>('pi110MigrationIntent')!;
  assert.equal(committedIntent.phase,'floor-committed');
  assert.ok(committedIntent.backup && existsSync(join(committedIntent.backup,'maintenance-backup.json')));
  assert.ok(existsSync(join(committedIntent.backup,'durable.sqlite')));
  assert.ok(existsSync(join(committedIntent.backup,'control.sqlite')));

  // Floor is now v5 (pi110) while historical pi151 and pi15-fresh remain intact.
  const floor=readControlFloor(stateDir,true);
  assert.equal(floor.kind,'pi110');
  assert.equal(floor.origin,'migration');
  assert.equal(floor.from,pi151Fingerprint);
  assert.equal(floor.to,pi110Fingerprint);
  assert.equal(readControlFloor(stateDir,true,'pi151').kind,'pi151');
  assert.equal(readControlFloor(stateDir,true,'pi15').kind,'pi15-fresh');

  // Downgrade refusal: older runtimes and 1.5.1 releases are strictly rejected on control-v5.
  assert.throws(()=>assertRuntimeFloor(floor,'1.5.1'),/forbids older/);
  assert.throws(()=>assertRuntimeFloor(floor,'1.5.0'),/forbids older/);
  assert.throws(()=>assertReleaseFloor(floor,prev,undefined,undefined,committedIntent),/forbids old/);

  // Reopen upgraded state with real 1.10.0 runtime: SQLite migrates v2->v3 and saved 1.5.1 chat loads cleanly.
  const models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
  models.setProvider(faux.provider);
  faux.setResponses([fauxAssistantMessage('post-upgrade reply')]);
  const state=new State(stateDir);
  const rt=await openRuntime(state,models);
  try{
   const savedMeta=await rt.harness.snapshot(ChatMeta,chatId,ctx);
   assert.equal(savedMeta?.title,'Saved 1.5.1 chat');
   const chat=await rt.harness.conversation(chatId,ctx);
   assert.ok(chat);
   const beforeEntries=await rt.harness.commit(tx=>tx.scanEntries({conversationId:chatId},100),ctx);
   assert.ok(JSON.stringify(beforeEntries.items).includes('saved in 1.5.1'));
   const sub=await chat.submit({type:'input',content:'hello after upgrade'},ctx);
   await sub.wait(ctx);
   await chat.waitForIdle(ctx);
   const afterEntries=await rt.harness.commit(tx=>tx.scanEntries({conversationId:chatId},100),ctx);
   assert.ok(JSON.stringify(afterEntries.items).includes('post-upgrade reply'));
  }finally{await rt.close();state.close();}

  // Verify durable_schema upgraded to v3 and indexed strings are plain text.
  const ddb=new DatabaseSync(join(stateDir,'durable.sqlite'),{readOnly:true});
  try{
   assert.equal(ddb.prepare('SELECT version FROM durable_schema WHERE singleton=1').get()?.version,3);
   assert.equal(ddb.prepare('SELECT request_id FROM submissions WHERE request_id=?').get('req-151-chat')?.request_id,'req-151-chat');
  }finally{ddb.close();}
  store.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('interrupted 1.5.1 -> 1.10.0 migration after floor commit recovers forward to 1.10.0 and never restarts 1.5.1',{timeout:20000},async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-pi110-interrupt-'));
 try{
  const stateDir=join(dir,'state'),home=join(dir,'maint');
  const prev=fakeRelease(dir,'rel-151','1.5.1',pi151Fingerprint);
  const next=fakeRelease(dir,'rel-110','1.10.0',pi110Fingerprint);
  await seedSynthetic151State(dir,stateDir,prev);

  const store=new MaintenanceStore(home);
  const intent:Pi110MigrationIntent={protocol:pi110SupervisorProtocol,previous:prev,candidate:next,phase:'intent'};
  store.set('active',prev);
  store.set('transition',{previous:prev,candidate:next});
  store.set('pi110MigrationIntent',intent);
  preparePi110Floor(home,stateDir,store,intent);

  // Simulate crash right after floor commit: active is still 1.5.1, transition is still present.
  const supervisor=new MaintenanceSupervisor(home,{
   sourceRoot:dir,stateDir,backendId:'test-backend',node:process.execPath,serveArgs:['--state',stateDir,'serve'],origin:'http://127.0.0.1:1',
  },store);
  const recovered=supervisor.recoveryRelease();
  assert.equal(recovered.id,next.id);
  assert.equal(recovered.durableVersion,'1.10.0');
  assert.equal(store.get<Release>('active')?.id,next.id);
  assert.equal(store.get('transition'),null);
  store.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('fresh install on 1.10.0 establishes control-v5 fresh floor and durable_schema v3',async()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-pi110-fresh-'));
 try{
  const state=new State(dir);
  state.set('model',{provider:'faux',modelId:'faux-1'});
  const models=createModels();models.setProvider(fauxProvider({tokensPerSecond:100000}).provider);
  const rt=await openRuntime(state,models);
  await rt.close();state.close();

  const floor=readControlFloor(dir,true);
  assert.equal(floor.kind,'pi110');
  assert.equal(floor.origin,'fresh');
  const ddb=new DatabaseSync(join(dir,'durable.sqlite'),{readOnly:true});
  try{assert.equal(ddb.prepare('SELECT version FROM durable_schema WHERE singleton=1').get()?.version,3);}
  finally{ddb.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
});

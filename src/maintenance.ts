import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync,openSync,closeSync,readFileSync,existsSync,readdirSync,statSync} from 'node:fs';
import {spawn,type ChildProcess} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {join} from 'node:path';
import {acquireOwner} from './ownership.js';
import {readControlFloor,assertReleaseFloor,assertFloorIntent,assertLegacyIntent,assertBridgeActivation,preparePi15Floor,prepareFreshPi15ReleaseFloor,verifiedBackup,type MigrationIntent,type SupervisorEvidence,patchSupervisorProtocol,pi110SupervisorProtocol,assertPatchFloorIntent,assertPrePatchIntent,assertPi110FloorIntent,assertPrePi110Intent,preparePi151Floor,prepareFreshPi151ReleaseFloor,preparePi110Floor,prepareFreshPi110ReleaseFloor,type PatchMigrationIntent,type Pi110MigrationIntent} from './maintenance-migration.js';
export type UpdateRequest={id:string;action:'build'|'update'|'rollback';target:'android'|'backend'|'all';conversationId?:number};
export function assertUpdateTarget(request:UpdateRequest){
 if(request.action==='rollback'&&request.target!=='backend')throw Error('Rollback supports target=backend only; Android rollback is not supported');
}
export type UpdateJob=UpdateRequest&{status:string;stage:string;created:number;updated:number;error?:string;releaseId?:string;cancelRequested?:boolean;validation?:{lane:'ui-fast'|'full';reason:string;baselineId?:string;changedFiles?:string[]}};
/** Deployment journal only. Conversation/tool execution remains in official Durable. */
export class MaintenanceStore{
 readonly db:DatabaseSync;
 constructor(readonly home:string){mkdirSync(home,{recursive:true,mode:0o700});this.db=new DatabaseSync(join(home,'journal.sqlite'));chmodSync(join(home,'journal.sqlite'),0o600);this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,request TEXT NOT NULL,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');}
 enqueue(request:UpdateRequest):UpdateJob{
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(request.id)||!['build','update','rollback'].includes(request.action)||!['android','backend','all'].includes(request.target))throw Error('Invalid self-update request');
  assertUpdateTarget(request);
  const canonical=JSON.stringify({id:request.id,action:request.action,target:request.target,conversationId:request.conversationId});
  const job:UpdateJob={...request,status:'queued',stage:'Queued',created:Date.now(),updated:Date.now()};
  this.db.prepare('INSERT OR IGNORE INTO jobs VALUES(?,?,?)').run(request.id,canonical,JSON.stringify(job));
  const row=this.db.prepare('SELECT request,value FROM jobs WHERE id=?').get(request.id)!;
  if(row.request!==canonical)throw Error('Self-update request conflict');return JSON.parse(String(row.value));
 }
 jobs():UpdateJob[]{return this.db.prepare('SELECT value FROM jobs ORDER BY rowid DESC LIMIT 100').all().map(r=>JSON.parse(String(r.value)));}
 /** Execution is independent of the bounded display/history window. Sole runner owns selection. */
 nextQueued():UpdateJob|undefined{const row=this.db.prepare("SELECT value FROM jobs WHERE json_extract(value,'$.status')='queued' ORDER BY rowid LIMIT 1").get();return row?JSON.parse(String(row.value)):undefined;}
 failInterrupted(){return this.db.prepare("UPDATE jobs SET value=json_set(value,'$.status','failed','$.stage','Interrupted; running state retained. Request a new build.','$.error','Supervisor restarted during operation; build was not replayed.','$.updated',?) WHERE json_extract(value,'$.status') IN ('building','activating')").run(Date.now()).changes;}
 job(id:string):UpdateJob|undefined{const row=this.db.prepare('SELECT value FROM jobs WHERE id=?').get(id);return row?JSON.parse(String(row.value)):undefined;}
 patch(id:string,change:Partial<UpdateJob>){const job=this.job(id);if(!job)throw Error('Unknown update');const next={...job,...change,id,updated:Date.now()};this.db.prepare('UPDATE jobs SET value=? WHERE id=?').run(JSON.stringify(next),id);return next;}
 cancel(id:string):UpdateJob|undefined{
  const job=this.job(id);if(!job)return undefined;
  if(job.status==='queued')return this.patch(id,{status:'failed',stage:'Cancelled',error:'Build cancelled.',cancelRequested:true});
  if(job.status==='building')return this.patch(id,{cancelRequested:true,stage:'Cancelling build…'});
  return job;
 }
 get<T>(key:string):T|undefined{const row=this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);return row?JSON.parse(String(row.value)):undefined;}
 set(key:string,value:unknown){this.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(key,JSON.stringify(value));}
 close(){this.db.close();}
}
export function sourceFingerprint(root:string){
 const hash=createHash('sha256');
 const excluded=new Set(['node_modules','dist','build','.gradle','.cxx','.git','local.properties','bob-host.js']);
 const visit=(relative:string)=>{const path=join(root,relative);if(!existsSync(path))return;const st=statSync(path);if(st.isDirectory()){for(const name of readdirSync(path).sort())if(!excluded.has(name))visit(join(relative,name));}else{hash.update(relative+'\0');hash.update(readFileSync(path));}};
 for(const path of ['src','packages','apps','test','package.json','package-lock.json','tsconfig.json'])visit(path);
 return hash.digest('hex');
}
export function rawCompatibilityFingerprint(root:string){
 const hash=createHash('sha256');const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
 for(const name of ['@earendil-works/pi-durable','@earendil-works/pi-ai','@earendil-works/chord'])hash.update(name+':'+manifest.dependencies[name]);
 for(const file of ['src/control-migrations.ts','packages/core/src/documents.ts','packages/subagents/src/index.ts','packages/peers/src/index.ts','packages/interactive/src/index.ts'])hash.update(file+':').update(readFileSync(join(root,file)));
 return hash.digest('hex');
}
/** Persistence compatibility identities, not source identities. This exact reviewed
 * schema-builder conversion changes no document/task format or executor. Keep the
 * original raw hash calculation above, and the full sourceHash, for audit. Never
 * accept aliases from configuration, requests, environment or journal metadata.
 * Any other source/version change retains its distinct raw fingerprint and fails
 * the existing transition gate. The historical Pi1.5 floor/intent stay untouched. */
export function compatibilityFingerprint(root:string){
 const raw=rawCompatibilityFingerprint(root);
 // The second exact raw pin is the 1.5.0 bridge: same persistence code, plus
 // the monotonic v4 lifecycle guard. Its type-only imports use Chord's old root.
 return (raw==='95750e8918ed663e0607933a0e3867674fec8098d32981b45008b15806a072f9'||raw==='2a4bc4fcd5898898e00e03fb5d89702df671c264061eb2d8eff983e086e2f60c')
  ?'5c798ab849e5ebf456f1aa4da70f8ef88f87af72bd8e709292083776ba1d0b45':raw;
}
export type Release={id:string;cli:string;sourceHash?:string;compatibility?:string;durableVersion?:string;apk?:{path:string;sha256:string;size:number;versionCode:number;versionName:string;signer:string}};
export type MaintenanceConfig={sourceRoot:string;stateDir:string;backendId:string;node:string;serveArgs:string[];origin:string;healthTimeoutMs?:number;javaHome?:string;androidHome?:string;signingProperties?:string;referenceApk?:string};
const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
export class MaintenanceSupervisor{
 child?:ChildProcess;transitioning=false;expectedStop=true;private healthToken=randomBytes(32).toString('hex');
 constructor(readonly home:string,readonly config:MaintenanceConfig,readonly store=new MaintenanceStore(home)){}
 async health(){const response=await fetch(this.config.origin+'/internal/update-health',{headers:{authorization:'Bearer '+this.healthToken},signal:AbortSignal.timeout(3000)});if(!response.ok)throw Error('Backend health unavailable');const value=await response.json() as {backendId:string;releaseId:string;foreground:number};if(value.backendId!==this.config.backendId)throw Error('Backend identity mismatch');return value;}
 /** Every recovery decision reads the actual floor, including COMMIT-before-phase crashes. */
 recoveryRelease():Release{
  const intent=this.store.get<MigrationIntent>('migrationIntent'),patch=this.store.get<PatchMigrationIntent>('patchMigrationIntent'),pi110=this.store.get<Pi110MigrationIntent>('pi110MigrationIntent');let floor=this.readFloor();
  let active=this.store.get<Release>('active');
  const interrupted=this.store.get<{previous:Release;candidate:Release}>('transition');
  if(floor.kind==='pi110'){
   assertPi110FloorIntent(floor,pi110);
   if(interrupted?.previous?.compatibility===floor.to&&interrupted.previous.durableVersion==='1.10.0')active=interrupted.previous;
   if(!active||active.compatibility!==floor.to||active.durableVersion!=='1.10.0'){
    if(!pi110)throw Error('Fresh Pi 1.10.0 floor has no compatible installed recovery release');
    active=pi110.candidate;
   }
  }else if(pi110){
   assertPrePi110Intent(pi110);active=pi110.previous;
  }else if(floor.kind==='pi151'){
   assertPatchFloorIntent(floor,patch);
   if(interrupted?.previous?.compatibility===floor.to&&interrupted.previous.durableVersion==='1.5.1')active=interrupted.previous;
   if(!active||active.compatibility!==floor.to||active.durableVersion!=='1.5.1'){
    if(!patch)throw Error('Fresh Pi 1.5.1 floor has no compatible installed recovery release');
    active=patch.candidate;
   }
  }else if(patch){
   assertPrePatchIntent(patch);active=patch.previous;
  }else if(floor.kind==='pi15'){
   assertFloorIntent(floor,intent);
   // The stable loader may still have selected the old bridge runner. It must recover forward.
   if(interrupted?.previous?.compatibility===floor.to&&interrupted.previous.durableVersion==='1.5.0')active=interrupted.previous;
   if(!active||active.compatibility!==floor.to||active.durableVersion!=='1.5.0')active=intent!.candidate;
  }else if(intent){
   assertLegacyIntent(intent);active=intent.previous;
  }else if(interrupted){active=interrupted.previous;}
  if(!active)throw Error('No installed backend recovery release');
  if(floor.kind==='legacy'&&!intent&&active.durableVersion==='1.5.0'){
   const releaseOwner=acquireOwner(this.config.stateDir);
   try{floor=prepareFreshPi15ReleaseFloor(this.config.stateDir,active,intent);}finally{releaseOwner();}
  }
  if((floor.kind==='legacy'||floor.kind==='pi15-fresh')&&!intent&&!patch&&active.durableVersion==='1.5.1'){
   const releaseOwner=acquireOwner(this.config.stateDir);
   try{floor=prepareFreshPi151ReleaseFloor(this.config.stateDir,active,intent,patch);}finally{releaseOwner();}
  }
  if((floor.kind==='legacy'||floor.kind==='pi15-fresh'||(floor.kind==='pi151'&&floor.origin==='fresh'))&&!intent&&!patch&&!pi110&&active.durableVersion==='1.10.0'){
   const releaseOwner=acquireOwner(this.config.stateDir);
   try{floor=prepareFreshPi110ReleaseFloor(this.config.stateDir,active,intent,patch,pi110);}finally{releaseOwner();}
  }
  assertReleaseFloor(floor,active,intent,patch,pi110);
  this.store.set('active',active);this.store.set('transition',null);
  if(floor.kind==='legacy'&&intent)this.store.set('migrationIntent',null);
  if(floor.kind!=='pi151'&&floor.kind!=='pi110'&&patch)this.store.set('patchMigrationIntent',null);
  if(floor.kind!=='pi110'&&pi110)this.store.set('pi110MigrationIntent',null);
  return active;
 }
 /** v4/v5 preserve and validate historical floors/intents rather than replacing them. */
 private readFloor(){
  const intent=this.store.get<MigrationIntent>('migrationIntent'),patch=this.store.get<PatchMigrationIntent>('patchMigrationIntent'),pi110=this.store.get<Pi110MigrationIntent>('pi110MigrationIntent');
  const floor=readControlFloor(this.config.stateDir,!!intent||!!patch||!!pi110);
  if(floor.kind==='pi110'){
   const patchFloor=readControlFloor(this.config.stateDir,true,'pi151');
   if(patchFloor.kind!=='pi151')throw Error('Pi 1.10.0 historical patch floor mismatch');
   assertPatchFloorIntent(patchFloor,patch);
   const historical=readControlFloor(this.config.stateDir,true,'pi15');
   if(historical.kind==='pi15')assertFloorIntent(historical,intent);
   else if(historical.kind!=='pi15-fresh'||intent)throw Error('Pi 1.10.0 historical floor/intent mismatch');
  }else if(floor.kind==='pi151'){
   const historical=readControlFloor(this.config.stateDir,true,true);
   if(historical.kind==='pi15')assertFloorIntent(historical,intent);
   else if(historical.kind!=='pi15-fresh'||intent)throw Error('Pi 1.5.1 historical floor/intent mismatch');
  }
  return floor;
 }
 private assertRelease(release:Release){assertReleaseFloor(this.readFloor(),release,this.store.get<MigrationIntent>('migrationIntent'),this.store.get<PatchMigrationIntent>('patchMigrationIntent'),this.store.get<Pi110MigrationIntent>('pi110MigrationIntent'));}
 async start(release:Release){
  if(this.child&&this.child.exitCode===null&&this.child.signalCode===null)throw Error('Backend already running');
  // Check under the same OS-backed ownership lock used by the runtime. Release for handoff;
  // the child's own runtime lock remains the final single-owner authority.
  const releaseOwner=acquireOwner(this.config.stateDir);
  try{
   const intent=this.store.get<MigrationIntent>('migrationIntent'),patch=this.store.get<PatchMigrationIntent>('patchMigrationIntent'),pi110=this.store.get<Pi110MigrationIntent>('pi110MigrationIntent');let floor=this.readFloor();
   if(floor.kind==='legacy'&&!intent&&release.durableVersion==='1.5.0')floor=prepareFreshPi15ReleaseFloor(this.config.stateDir,release,intent);
   if((floor.kind==='legacy'||floor.kind==='pi15-fresh')&&!intent&&!patch&&release.durableVersion==='1.5.1')floor=prepareFreshPi151ReleaseFloor(this.config.stateDir,release,intent,patch);
   if((floor.kind==='legacy'||floor.kind==='pi15-fresh'||(floor.kind==='pi151'&&floor.origin==='fresh'))&&!intent&&!patch&&!pi110&&release.durableVersion==='1.10.0')floor=prepareFreshPi110ReleaseFloor(this.config.stateDir,release,intent,patch,pi110);
   assertReleaseFloor(floor,release,intent,patch,pi110);
  }finally{releaseOwner();}
  this.expectedStop=false;
  const fd=openSync(join(this.home,'backend.log'),'a',0o600);
  this.child=spawn(this.config.node,[release.cli,...this.config.serveArgs],{cwd:this.config.sourceRoot,env:{...process.env,BOB_MAINTENANCE_HOME:this.home,BOB_RELEASE_ID:release.id,BOB_HEALTH_TOKEN:this.healthToken},stdio:['ignore',fd,fd]});closeSync(fd);
  let spawnError=false;this.child.once('error',()=>{spawnError=true;});
  const until=Date.now()+(this.config.healthTimeoutMs??30000);
  while(Date.now()<until){if(spawnError||this.child.exitCode!==null||this.child.signalCode!==null)break;try{if((await this.health()).releaseId===release.id)return;}catch{}await sleep(150);}
  throw Error('Candidate backend unhealthy');
 }
 async stop(){
  this.expectedStop=true;
  const child=this.child;if(!child||child.exitCode!==null||child.signalCode!==null)return;
  child.kill('SIGTERM');const until=Date.now()+30000;
  while(child.exitCode===null&&child.signalCode===null&&Date.now()<until)await sleep(100);
  if(child.exitCode===null&&child.signalCode===null)throw Error('Backend did not stop gracefully; no second owner started');
 }
 async activate(candidate:Release){
  if(this.transitioning)throw Error('A release transition is already in progress');
  const previous=this.store.get<Release>('active');if(!previous)throw Error('No rollback release');
  this.assertRelease(previous);
  const crossing=candidate.compatibility!==previous.compatibility,patchCrossing=crossing&&candidate.durableVersion==='1.5.1',pi110Crossing=crossing&&candidate.durableVersion==='1.10.0';
  if(crossing)assertBridgeActivation(previous,candidate,this.store.get<SupervisorEvidence>('supervisorEvidence'));
  else this.assertRelease(candidate);
  this.transitioning=true;this.store.set('draining',true);
  try{
   const until=Date.now()+600000;
   while((await this.health()).foreground!==0){if(Date.now()>until)throw Error('Active work did not settle; release remains staged');await sleep(1000);}
   if(crossing)assertBridgeActivation(previous,candidate,this.store.get<SupervisorEvidence>('supervisorEvidence'));
   this.store.set('transition',{previous,candidate});
   if(pi110Crossing)this.store.set('pi110MigrationIntent',{protocol:pi110SupervisorProtocol,previous,candidate,phase:'intent'} satisfies Pi110MigrationIntent);
   else if(patchCrossing)this.store.set('patchMigrationIntent',{protocol:patchSupervisorProtocol,previous,candidate,phase:'intent'} satisfies PatchMigrationIntent);
   else if(crossing)this.store.set('migrationIntent',{protocol:'bob-pi15-v1',previous,candidate,phase:'intent'} satisfies MigrationIntent);
   await this.stop();
   try{
    if(pi110Crossing)preparePi110Floor(this.home,this.config.stateDir,this.store,this.store.get<Pi110MigrationIntent>('pi110MigrationIntent')!);
    else if(patchCrossing)preparePi151Floor(this.home,this.config.stateDir,this.store,this.store.get<PatchMigrationIntent>('patchMigrationIntent')!);
    else if(crossing)preparePi15Floor(this.home,this.config.stateDir,this.store,this.store.get<MigrationIntent>('migrationIntent')!);
    else{
     const releaseOwner=acquireOwner(this.config.stateDir);
     try{
      this.assertRelease(candidate);
      this.store.set('lastBackup',verifiedBackup(this.home,this.config.stateDir,candidate.id));
     }finally{releaseOwner();}
    }
    await this.start(candidate);this.store.set('previous',previous);this.store.set('active',candidate);this.store.set('transition',null);
    const intent=this.store.get<MigrationIntent>('migrationIntent');
    if(pi110Crossing){const pi110=this.store.get<Pi110MigrationIntent>('pi110MigrationIntent')!;this.store.set('pi110MigrationIntent',{...pi110,phase:'complete'});}
    else if(patchCrossing){const patch=this.store.get<PatchMigrationIntent>('patchMigrationIntent')!;this.store.set('patchMigrationIntent',{...patch,phase:'complete'});}
    else if(crossing&&intent)this.store.set('migrationIntent',{...intent,phase:'complete'});
   }
   catch(error){
    await this.stop();
    // This read is mandatory even if migration threw before it could journal its COMMIT.
    // Unknown/corrupt floors throw here, leaving intent and state intact, with no spawn.
    const intent=this.store.get<MigrationIntent>('migrationIntent'),patch=this.store.get<PatchMigrationIntent>('patchMigrationIntent'),pi110=this.store.get<Pi110MigrationIntent>('pi110MigrationIntent'),floor=this.readFloor();
    if(floor.kind==='pi110'){
     assertPi110FloorIntent(floor,pi110);
     if(crossing)throw Error('Pi 1.10.0 floor committed; compatible candidate recovery required. Migration intent retained; no old restart or database restore.',{cause:error});
    }else if(pi110)assertPrePi110Intent(pi110);
    if(floor.kind==='pi151'){
     assertPatchFloorIntent(floor,patch);
     if(crossing&&!pi110Crossing)throw Error('Pi 1.5.1 floor committed; compatible candidate recovery required. Patch intent retained; no old restart or database restore.',{cause:error});
    }else if(patch&&floor.kind!=='pi110')assertPrePatchIntent(patch);
    if(floor.kind==='pi15'){
     assertFloorIntent(floor,intent);
     if(crossing&&!patchCrossing&&!pi110Crossing)throw Error('Pi 1.5 floor committed; compatible candidate recovery required. Intent retained; no old restart or database restore.',{cause:error});
    }
    if(floor.kind==='legacy'&&intent)assertLegacyIntent(intent);
    assertReleaseFloor(floor,previous,intent,patch,pi110);
    await this.start(previous);this.store.set('active',previous);this.store.set('transition',null);
    if(pi110Crossing)this.store.set('pi110MigrationIntent',null);
    else if(patchCrossing)this.store.set('patchMigrationIntent',null);
    else if(crossing)this.store.set('migrationIntent',null);
    throw Error('Unhealthy candidate rolled back to previous code; state retained',{cause:error});
   }
  }finally{this.store.set('draining',false);this.transitioning=false;}
 }
}

/** A completed build is not an activation receipt. Keep the existing terminal
 * status contract, but state precisely which operation actually finished. */
export async function runUpdateJob(store:MaintenanceStore,job:UpdateJob,build:()=>Promise<Release>,activate:(release:Release)=>Promise<void>){
 // Also fence jobs admitted by older installed controllers before this runner.
 assertUpdateTarget(job);
 let stage:string;
 if(job.action==='rollback'){
  const previous=store.get<Release>('previous');if(!previous)throw Error('No previous release available');
  store.patch(job.id,{status:'activating',stage:'Waiting for active work, then restoring previous backend code'});
  await activate(previous);
  stage='Previous backend code activated; chat data retained. Android app unchanged';
 }else{
  const release=await build();
  if(job.action==='update'&&job.target!=='android'){
   store.patch(job.id,{status:'activating',stage:'Waiting for active work, then restarting backend'});
   await activate(release);
   stage=job.target==='backend'?'Backend update activated':'Backend update activated; signed APK ready — Android installation requires owner approval';
  }else{
   stage=job.target==='backend'?'Backend build staged; not activated':job.target==='all'?'Backend build staged; not activated. Signed APK ready — Android installation requires owner approval':'Signed APK ready — Android installation requires owner approval; backend unchanged';
  }
 }
 return store.patch(job.id,{status:'complete',stage});
}

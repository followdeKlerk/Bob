import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {delimiter,join} from 'node:path';
import {findAgy,type AgyUsage} from './agy-usage.js';
import type {CodexLimits} from './codex-limits.js';

export type TrackerProviderId='codex'|'agy'|'grok';

export type UsageTrackersView={
 codex:{detected:boolean;checkedAt?:number;data:CodexLimits};
 agy:{detected:boolean;checkedAt?:number;data:AgyUsage};
 grok:{detected:boolean;status:'unsupported'|'missing';reason:string};
};

type CachedEntry<T>={checkedAt:number;data:T};

const FRESH_TTL_MS=20_000;
const STALE_MAX_MS=120_000;
const WARM_DEBOUNCE_MS=1_500;

async function findExecutable(name:string,extraDirs:string[]=[],pathEnv=process.env.PATH??''):Promise<string|undefined>{
 for(const dir of [...extraDirs,...pathEnv.split(delimiter).filter(p=>p.startsWith('/'))]){
  const file=join(dir,name);
  try{await access(file,constants.X_OK);return file;}catch{/* Optional CLI. */}
 }
 return undefined;
}

export type UsageTrackersOptions={
 readCodex:()=>Promise<CodexLimits>;
 readAgy:()=>Promise<AgyUsage>;
 detectCodex?:()=>Promise<boolean>;
 detectAgy?:()=>Promise<boolean>;
 detectGrok?:()=>Promise<boolean>;
 now?:()=>number;
 freshTtlMs?:number;
 staleMaxMs?:number;
};

export function createUsageTrackers(options:UsageTrackersOptions){
 const now=options.now??Date.now;
 const freshTtlMs=options.freshTtlMs??FRESH_TTL_MS;
 const staleMaxMs=options.staleMaxMs??STALE_MAX_MS;
 const detectCodex=options.detectCodex??(async()=>!!await findExecutable('codex'));
 const detectAgy=options.detectAgy??(async()=>!!await findAgy());
 const detectGrok=options.detectGrok??(async()=>!!await findExecutable('grok',['/usr/bin']));

 let codexCache:CachedEntry<CodexLimits>|undefined;
 let agyCache:CachedEntry<AgyUsage>|undefined;
 let codexInFlight:Promise<CachedEntry<CodexLimits>>|undefined;
 let agyInFlight:Promise<CachedEntry<AgyUsage>>|undefined;
 const warmTimers=new Map<TrackerProviderId,NodeJS.Timeout>();
 let closed=false;

 const refreshCodex=():Promise<CachedEntry<CodexLimits>>=>{
  if(codexInFlight)return codexInFlight;
  codexInFlight=Promise.resolve()
   .then(()=>options.readCodex())
   .catch(():CodexLimits=>({status:'unavailable'}))
   .then(data=>{
    const entry:CachedEntry<CodexLimits>={checkedAt:now(),data};
    if(data.status==='ok'||data.status==='missing'||data.status==='signed-out'||data.status==='not-subscription'){
     codexCache=entry;
    }else if(!codexCache){
     codexCache=entry;
    }
    return codexCache??entry;
   })
   .finally(()=>{codexInFlight=undefined;});
  return codexInFlight;
 };

 const refreshAgy=():Promise<CachedEntry<AgyUsage>>=>{
  if(agyInFlight)return agyInFlight;
  agyInFlight=Promise.resolve()
   .then(()=>options.readAgy())
   .catch(():AgyUsage=>({status:'unavailable'}))
   .then(data=>{
    const entry:CachedEntry<AgyUsage>={checkedAt:now(),data};
    if(data.status==='ok'||data.status==='missing'){
     agyCache=entry;
    }else if(!agyCache){
     agyCache=entry;
    }
    return agyCache??entry;
   })
   .finally(()=>{agyInFlight=undefined;});
  return agyInFlight;
 };

 async function readCodexEntry(force:boolean):Promise<{detected:boolean;entry:CachedEntry<CodexLimits>}>{
  const detected=await detectCodex();
  if(!detected){
   codexCache=undefined;
   return {detected:false,entry:{checkedAt:now(),data:{status:'missing'}}};
  }
  const age=codexCache?now()-codexCache.checkedAt:Infinity;
  if(!force&&codexCache&&age<freshTtlMs){
   return {detected:true,entry:codexCache};
  }
  if(!force&&codexCache&&codexCache.data.status==='ok'&&age<staleMaxMs){
   void refreshCodex();
   return {detected:true,entry:codexCache};
  }
  return {detected:true,entry:await refreshCodex()};
 }

 async function readAgyEntry(force:boolean):Promise<{detected:boolean;entry:CachedEntry<AgyUsage>}>{
  const detected=await detectAgy();
  if(!detected){
   agyCache=undefined;
   return {detected:false,entry:{checkedAt:now(),data:{status:'missing'}}};
  }
  const age=agyCache?now()-agyCache.checkedAt:Infinity;
  if(!force&&agyCache&&age<freshTtlMs){
   return {detected:true,entry:agyCache};
  }
  if(!force&&agyCache&&agyCache.data.status==='ok'&&age<staleMaxMs){
   void refreshAgy();
   return {detected:true,entry:agyCache};
  }
  return {detected:true,entry:await refreshAgy()};
 }

 async function snapshot(opts:{force?:boolean}={}):Promise<UsageTrackersView>{
  const force=opts.force===true;
  const [codex,agy,grokDetected]=await Promise.all([
   readCodexEntry(force),
   readAgyEntry(force),
   detectGrok(),
  ]);
  return {
   codex:{detected:codex.detected,checkedAt:codex.entry.checkedAt,data:codex.entry.data},
   agy:{detected:agy.detected,checkedAt:agy.entry.checkedAt,data:agy.entry.data},
   grok:grokDetected
    ?{detected:true,status:'unsupported',reason:'Grok CLI does not expose headless plan usage yet; run /usage inside grok.'}
    :{detected:false,status:'missing',reason:'Grok CLI not found on this workstation.'},
  };
 }

 /** Debounced background refresh after a turn completes so quota rings are already warm. */
 function warm(provider:'codex'|'agy'){
  if(closed)return;
  const existing=warmTimers.get(provider);
  if(existing)clearTimeout(existing);
  const timer=setTimeout(()=>{
   warmTimers.delete(provider);
   if(closed)return;
   if(provider==='agy'){
    void detectAgy().then(ok=>{if(ok&&!closed)void refreshAgy();});
   }else{
    void detectCodex().then(ok=>{if(ok&&!closed)void refreshCodex();});
   }
  },WARM_DEBOUNCE_MS);
  timer.unref();
  warmTimers.set(provider,timer);
 }

 function close(){
  closed=true;
  for(const timer of warmTimers.values())clearTimeout(timer);
  warmTimers.clear();
 }

 return {snapshot,warm,close};
}

import {NativeModules} from 'react-native';

// No caller-provided labels, identities, errors or content cross this boundary.
export const STARTUP_PHASES=['saved-shell','shell-ready','selected-context','draft-read','pending-read','list-cache','list-request','configure','profile-known','profile-writable','credential','list-credential','list-http','history-credential','history-http','configure-credential','configure-http','native-credential','native-start','native-read','history-empty','history-nonempty','history-more','snapshot-empty','snapshot-nonempty','cached-snapshot-empty','cached-snapshot-nonempty','snapshot-cache','transport-start','transport-native','transport-sse','transport-connected','transport-waiting','snapshot-received','snapshot-applied','history-cache','history-request','history-received','history-merged','transcript-commit','transcript-frame','editor-ready','background','foreground'] as const;
export type StartupPhase=typeof STARTUP_PHASES[number];
type Outcome='pending'|'ok'|'error'|'cancelled';
type Phase={phase:StartupPhase;startMs:number;endMs?:number;outcome:Outcome};
type Visit={visit:number;kind:'js-runtime'|'conversation';sinceJsMs:number;elapsedMs:number;closed:boolean;phases:Phase[]};
const clock=()=>(globalThis as unknown as {performance:{now:()=>number}}).performance.now();
const elapsed=(n:number)=>Math.min(86400000,Math.max(0,Math.round(n)));
export class StartupTrace {
 private origin:number;private visits:{value:Visit;start:number}[]=[];private sequence=0;
 constructor(private now=clock,private changed=()=>{}){this.origin=now();}
 open(kind:Visit['kind']){
  const start=this.now(),value:Visit={visit:++this.sequence,kind,sinceJsMs:elapsed(start-this.origin),elapsedMs:0,closed:false,phases:[]};
  this.visits.push({value,start});this.visits=this.visits.slice(-6);this.changed();
  const begin=(phase:StartupPhase)=>{
   if(value.closed||!STARTUP_PHASES.includes(phase))return (_outcome:Exclude<Outcome,'pending'>='ok')=>{};
   const existing=value.phases.find(p=>p.phase===phase);
   if(existing)return (_outcome:Exclude<Outcome,'pending'>='ok')=>{};
   const row:Phase={phase,startMs:elapsed(this.now()-start),outcome:'pending'};value.phases.push(row);this.changed();
   return (outcome:Exclude<Outcome,'pending'>='ok')=>{if(value.closed||row.outcome!=='pending')return;row.endMs=elapsed(this.now()-start);row.outcome=outcome;this.changed();};
  };
  return {begin,mark:(phase:StartupPhase)=>{const row=value.phases.find(p=>p.phase===phase);if(row&&!value.closed&&row.outcome==='pending'){row.endMs=elapsed(this.now()-start);row.outcome='ok';this.changed();}else if(!row)begin(phase)();},close:()=>{if(value.closed)return;value.elapsedMs=elapsed(this.now()-start);value.closed=true;for(const row of value.phases)if(row.outcome==='pending'){row.outcome='cancelled';row.endMs=value.elapsedMs;}this.changed();}};
 }
 report(){return this.visits.map(({value,start})=>({...value,elapsedMs:value.closed?value.elapsedMs:elapsed(this.now()-start),phases:value.phases.map(row=>({...row}))}));}
}
let timer:ReturnType<typeof setTimeout>|undefined;
// At most one small native batch per 1.5 seconds; no storage IO or JSON work in
// phase callbacks. Native saves only allowlisted numbers/enums in its local ring.
export const startupTrace=new StartupTrace(clock,()=>{if(typeof NativeModules.BobPlatform?.recordStartupTrace!=='function')return;if(!timer)timer=setTimeout(()=>{timer=undefined;void flushStartupDiagnostics();},1500);});
export const startupShell=startupTrace.open('js-runtime');
export async function flushStartupDiagnostics(){
 clearTimeout(timer);timer=undefined;
 try{await NativeModules.BobPlatform?.recordStartupTrace?.(JSON.stringify(startupTrace.report()));}catch{/* Never gate startup on diagnostics. */}
}
export type StartupVisit=ReturnType<StartupTrace['open']>;

import {useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {readBackendCredential,retireBackendCredentialRead} from './backend-credential';
export type BuildBackend={backendId:string;endpoint:string;name:string};
export type BuildJob={id:string;status:string;stage:string;action?:'build'|'update'|'rollback';error?:string;conversationId?:number;target?:string};
export type BuildState={enabled:boolean;reason?:string;message?:string;installCommand?:string;androidBuild?:{configured:boolean;reason?:string};supervisorOnline?:boolean;draining?:boolean;jobs?:BuildJob[];apk?:{releaseId:string;sha256:string;size:number;versionCode:number;versionName:string}};
export const activeBuild=(state?:BuildState)=>state?.jobs?.find(job=>['queued','building','activating'].includes(job.status));
export function useBuildStatus(backend?:BuildBackend){
 const [value,setValue]=useState<{backendId:string;endpoint:string;state:BuildState}>(),[failure,setFailure]=useState<{backendId:string;endpoint:string;message:string}>();
 const json=useRef(''),refreshRef=useRef<()=>void>(()=>{});
 useEffect(()=>{
  if(!backend){refreshRef.current=()=>{};return;}
  const source=backend;
  type Attempt={controller:AbortController;timeout?:ReturnType<typeof setTimeout>;credential?:ReturnType<typeof readBackendCredential>};
  let stopped=false,foreground=AppState.currentState==='active',timer:ReturnType<typeof setTimeout>|undefined,attempt:Attempt|undefined,failures=0,lastKnownWorking=false,lastKnownRestarting=false,hasState=false,resumeGrace=false;
  json.current='';
  const current=(owned:Attempt)=>!stopped&&foreground&&attempt===owned;
  const isTransientTransport=(message:string)=>!/^Build status unavailable \(([1-5]\d\d)\)$/.test(message)&&message!=='Pairing credential unavailable';
  const nextDelay=(failed:boolean,grace:boolean)=>{
   if(!failed)return lastKnownWorking?3000:15000;
   if(grace)return 1200;
   // Recover quickly during expected backend activation restarts, then back off.
   if(lastKnownRestarting&&failures<=3)return 2500;
   if(lastKnownWorking&&failures===1)return 6000;
   return Math.min(60000,15000*Math.pow(2,Math.max(0,failures-1)));
  };
  function retire(){
   const old=attempt;attempt=undefined;
   if(old){clearTimeout(old.timeout);old.controller.abort();if(old.credential)retireBackendCredentialRead(source.backendId,old.credential);}
  }
  function schedule(delay:number){clearTimeout(timer);if(!stopped&&foreground)timer=setTimeout(()=>void poll(),delay);}
  async function poll(){
   if(stopped||attempt||!foreground)return;
   const owned:Attempt={controller:new AbortController()};attempt=owned;
   const allowResumeGrace=resumeGrace&&hasState;
   resumeGrace=false;
   // An owned deadline is a real status-read failure. Lifecycle cancellation is
   // silent and releases ownership immediately, even if native fetch settles late.
   owned.timeout=setTimeout(()=>{
    if(!current(owned))return;
    failures++;
    const grace=allowResumeGrace&&failures===1;
    if(!grace&&(!lastKnownRestarting||failures>2))setFailure({backendId:source.backendId,endpoint:source.endpoint,message:'Build status request timed out'});
    retire();schedule(nextDelay(true,grace));
   },12000);
   let failed=false,usedGrace=false;
   try{
    owned.credential=readBackendCredential(source.backendId);
    const c=await owned.credential;if(!current(owned))return;
    if(!c)throw Error('Pairing credential unavailable');
    const response=await fetch(`${source.endpoint}/v1/updates`,{headers:{Authorization:`Bearer ${c.password}`,'x-bob-backend':source.backendId},signal:owned.controller.signal});
    if(!current(owned))return;
    if(!response.ok)throw Error(`Build status unavailable (${response.status})`);
    const state=await response.json() as BuildState;if(!current(owned))return;
    failures=0;hasState=true;const currentActive=activeBuild(state);lastKnownWorking=state.supervisorOnline!==false&&!!currentActive;lastKnownRestarting=state.supervisorOnline!==false&&(state.draining===true||currentActive?.status==='activating');const raw=JSON.stringify(state);if(raw!==json.current){json.current=raw;setValue({backendId:source.backendId,endpoint:source.endpoint,state});}setFailure(undefined);
   }catch(e){
    if(current(owned)){
     failed=true;failures++;
     const message=String((e as Error).message??e);
     usedGrace=allowResumeGrace&&failures===1&&isTransientTransport(message);
     if(!usedGrace&&(!lastKnownRestarting||failures>2))setFailure({backendId:source.backendId,endpoint:source.endpoint,message});
    }
   }
   finally{
    clearTimeout(owned.timeout);
    if(attempt===owned){attempt=undefined;schedule(nextDelay(failed,usedGrace));}
   }
  }
  refreshRef.current=()=>{
   if(stopped)return;
   foreground=AppState.currentState==='active';
   clearTimeout(timer);retire();
   if(foreground)void poll();
  };
  void poll();
  const listener=AppState.addEventListener('change',state=>{
   const wasForeground=foreground;
   foreground=state==='active';clearTimeout(timer);
   if(foreground){
    if(!wasForeground){failures=0;resumeGrace=true;}
    void poll();
   }else retire();
  });
  return()=>{stopped=true;refreshRef.current=()=>{};clearTimeout(timer);retire();listener.remove();};
 },[backend?.backendId,backend?.endpoint]);
 return {state:value?.backendId===backend?.backendId&&value?.endpoint===backend?.endpoint?value?.state:undefined,error:failure?.backendId===backend?.backendId&&failure?.endpoint===backend?.endpoint?failure?.message??'':'',refresh:()=>refreshRef.current()};
}

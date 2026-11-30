import {useCallback,useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {safeAgentPhoto} from './agent-photo';
import type {AgentWispValue} from './components/agent-wisp';
export type SessionFilter='all'|'archived'|'trash';
export type AgentStatus='working'|'stopping'|'idle'|'unknown';
export type OverviewAgent={name:string;conversationId:number;status:AgentStatus};
export type SessionPresentation={agentName:string;wisp:AgentWispValue;profileId?:string;builtin?:boolean;photo?:string|null;updatedAt?:number;preview?:string};
export type AgentSession={presentation?:SessionPresentation;conversationId:number;title:string;status:AgentStatus;agents:OverviewAgent[];pinned?:boolean;archived?:boolean;trashed?:boolean;readOnly?:boolean};
export type AgentOverviewPage={backendId:string;sessions:AgentSession[];next?:string};
const EMPTY_SESSIONS:AgentSession[]=[];
Object.freeze(EMPTY_SESSIONS);
type Backend={backendId:string;endpoint:string};
function checkedPage(value:AgentOverviewPage,backendId:string){
 const id=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>0;
 const status=(value:unknown)=>['working','stopping','idle','unknown'].includes(String(value));
 if(value?.backendId!==backendId||!Array.isArray(value.sessions)||value.sessions.some(s=>!id(s.conversationId)||typeof s.title!=='string'||!status(s.status)||['pinned','archived','trashed','readOnly'].some(key=>(s as any)[key]!==undefined&&typeof (s as any)[key]!=='boolean')||!Array.isArray(s.agents)||s.agents.some(a=>!id(a.conversationId)||typeof a.name!=='string'||!status(a.status)))||(value.next!==undefined&&typeof value.next!=='string'))throw Error('Invalid agent overview');
 return {...value,sessions:value.sessions.map(s=>{
  const p=s.presentation as SessionPresentation|undefined;
  if(!p||typeof p.agentName!=='string'||!p.agentName.trim()||!p.wisp||!['classic','spark','orbit'].includes(p.wisp.variant)||!['neutral','sage','sand','blue','rose'].includes(p.wisp.palette))return {...s,presentation:undefined};
  return {...s,presentation:{agentName:p.agentName,wisp:p.wisp,...(p.builtin===true?{builtin:true}:{}),...(typeof p.profileId==='string'?{profileId:p.profileId}:{}),...(safeAgentPhoto(p.photo)?{photo:p.photo}:{}),...(typeof p.updatedAt==='number'&&Number.isFinite(p.updatedAt)&&p.updatedAt>0&&p.updatedAt<=8640000000000000?{updatedAt:p.updatedAt}:{}),...(typeof p.preview==='string'&&p.preview.trim()?{preview:p.preview}: {})}};
 })};
}
/** One bounded, metadata-only overview poll; only the explicitly opened helper
 * gets a transcript stream. Old results cannot cross workstation/visibility changes. */
export function useAgentOverview(backend:Backend|undefined,visible:boolean,request:(path:string,signal:AbortSignal)=>Promise<AgentOverviewPage>,filter?:SessionFilter){
 const read=useRef(request);read.current=request;
 const scope=backend?backend.backendId+':'+backend.endpoint+':'+(filter??''):'';
 const [state,setState]=useState<{scope:string;sessions:AgentSession[];next?:string;loading:boolean;error?:string}>();
 const [version,setVersion]=useState(0),pages=useRef(1),refresh=useRef<()=>void>(()=>{});
 useEffect(()=>{pages.current=1;},[scope]);
 useEffect(()=>{
  setState(old=>old?.scope===scope?old:undefined);
  if(!backend||!visible)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined,failures=0,hasRetained=false;
  const clear=()=>{clearTimeout(timer);controller?.abort();controller=undefined;};
  async function poll(background=false){
   if(stopped||controller||AppState.currentState!=='active')return;
   const current=new AbortController();controller=current;
   if(!background)setState(old=>{
    const retained=old?.scope===scope?old.sessions:[];
    if(retained.length)hasRetained=true;
    return {scope,sessions:retained,next:old?.scope===scope?old.next:undefined,loading:true};
   });
   const timeout=setTimeout(()=>current.abort(),20000);
   let nextDelay=8000;
   try{
    let next:string|undefined;const sessions=new Map<number,AgentSession>(),cursors=new Set<string>();
    for(let page=0;page<pages.current;page++){
     const result=checkedPage(await read.current('agent-overview?'+['presentation=1',filter?'filter='+filter:'',next?'cursor='+encodeURIComponent(next):''].filter(Boolean).join('&'),current.signal),backend!.backendId);
     if(stopped||current.signal.aborted||controller!==current)return;
     for(const session of result.sessions)sessions.set(session.conversationId,session);
     next=result.next;if(!next)break;
     if(cursors.has(next))throw Error('Repeated overview cursor');cursors.add(next);
    }
    failures=0;
    const nextSessions=[...sessions.values()];
    if(nextSessions.length)hasRetained=true;
    setState(old=>{
     if(old&&old.scope===scope&&!old.loading&&!old.error&&old.next===next&&old.sessions.length===nextSessions.length&&JSON.stringify(old.sessions)===JSON.stringify(nextSessions))return old;
     return {scope,sessions:nextSessions,next,loading:false};
    });
   }catch(err){
    if(!stopped&&controller===current){
     const invalid=err instanceof Error&&(err.message==='Invalid agent overview'||err.message==='Repeated overview cursor');
     failures++;
     if(invalid){
      setState(old=>({scope,sessions:old?.scope===scope?old.sessions:[],next:old?.scope===scope?old.next:undefined,loading:false,error:'Could not refresh sessions.'}));
      nextDelay=15000;
     }else if(hasRetained){
      // Keep retained sessions intact without wiping statuses or flashing an error banner; retry silently with backoff.
      setState(old=>old?.scope===scope&&old.loading?{...old,loading:false,error:undefined}:old);
      nextDelay=Math.min(15000,2000*Math.pow(2,Math.min(failures-1,3)));
     }else if(failures===1){
      // One fast silent retry on initial load (e.g. socket wake-up after sleep) before showing an empty error state.
      nextDelay=1200;
     }else{
      setState(old=>({scope,sessions:old?.scope===scope?old.sessions:[],next:old?.scope===scope?old.next:undefined,loading:false,error:'Could not load sessions.'}));
      nextDelay=Math.min(15000,2000*Math.pow(2,Math.min(failures-1,3)));
     }
    }
   }finally{
    clearTimeout(timeout);
    if(!stopped&&controller===current){controller=undefined;timer=setTimeout(()=>void poll(true),nextDelay);}
   }
  }
  refresh.current=()=>{failures=0;clear();void poll();};void poll();
  const listener=AppState.addEventListener('change',value=>{clear();if(value==='active'){failures=0;void poll(hasRetained);}});
  return()=>{stopped=true;clear();refresh.current=()=>{};listener.remove();};
 },[scope,visible,version]);
 const retry=useCallback(()=>refresh.current(),[]);
 const loadMore=useCallback(()=>{if(state?.next&&!state.loading){pages.current++;setVersion(value=>value+1);}},[state?.next,state?.loading]);
 return {sessions:state?.scope===scope?state.sessions:EMPTY_SESSIONS,loading:visible&&(!state||state.scope!==scope||state.loading),error:state?.scope===scope?state.error:undefined,next:state?.scope===scope?state.next:undefined,retry,loadMore};
}

import {useCallback,useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {safeAgentPhoto} from './agent-photo';
import {safeAgentMascot,type AgentMascot} from './agent-mascot';
import type {AgentWispValue} from './components/agent-wisp';
import {cacheGeneration} from './download-cache';
import {clearBackendSessionsCache,peekOverviewCache,readOverviewCache,reconcileSessions,writeOverviewCache,type SessionsCacheScope} from './sessions-cache';

export type SessionFilter='all'|'archived'|'trash';
export type AgentStatus='working'|'stopping'|'idle'|'unknown';
export type OverviewAgent={name:string;conversationId:number;status:AgentStatus};
export type SessionPresentation={agentName:string;wisp:AgentWispValue;profileId?:string;builtin?:boolean;photo?:string|null;mascot?:AgentMascot|null;updatedAt?:number;preview?:string;replyPreview?:string;replyUpdatedAt?:number};
export type AgentSession={presentation?:SessionPresentation;conversationId:number;title:string;status:AgentStatus;agents:OverviewAgent[];pinned?:boolean;archived?:boolean;trashed?:boolean;readOnly?:boolean};
export type AgentOverviewPage={backendId:string;sessions:AgentSession[];next?:string;etag?:string};
export type AgentOverviewNotModified={backendId:string;notModified:true;etag:string};
export type AgentOverviewResponse=AgentOverviewPage|AgentOverviewNotModified;

const EMPTY_SESSIONS:AgentSession[]=[];
Object.freeze(EMPTY_SESSIONS);
const VALID_ETAG=/^[a-f0-9]{16,64}$/;
type Backend={backendId:string;endpoint:string;deviceId?:string};
type CachedPageState={sessions:AgentSession[];next?:string;etag?:string;allIdle?:boolean};
type OverviewState={scope:string;sessions:AgentSession[];next?:string;loading:boolean;hydrating:boolean;fromCache?:boolean;error?:string};

function isNotModified(value:unknown):value is AgentOverviewNotModified{
 const item=value as AgentOverviewNotModified|null|undefined;
 return !!item&&typeof item==='object'&&item.notModified===true&&typeof item.backendId==='string'&&typeof item.etag==='string'&&VALID_ETAG.test(item.etag);
}

function checkedPage(value:AgentOverviewPage,backendId:string):AgentOverviewPage{
 const id=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>0;
 const status=(v:unknown)=>['working','stopping','idle','unknown'].includes(String(v));
 if(value?.backendId!==backendId||!Array.isArray(value.sessions)||value.sessions.some(s=>!id(s.conversationId)||typeof s.title!=='string'||!status(s.status)||['pinned','archived','trashed','readOnly'].some(key=>(s as any)[key]!==undefined&&typeof (s as any)[key]!=='boolean')||!Array.isArray(s.agents)||s.agents.some(a=>!id(a.conversationId)||typeof a.name!=='string'||!status(a.status)))||(value.next!==undefined&&typeof value.next!=='string')||(value.etag!==undefined&&(typeof value.etag!=='string'||!VALID_ETAG.test(value.etag))))throw Error('Invalid agent overview');
 return {
  ...value,
  sessions:value.sessions.map(s=>{
   const p=s.presentation as SessionPresentation|undefined;
   if(!p||typeof p.agentName!=='string'||!p.agentName.trim()||!p.wisp||!['classic','spark','orbit'].includes(p.wisp.variant)||!['neutral','sage','sand','blue','rose'].includes(p.wisp.palette))return {...s,presentation:undefined};
   const validMascot=safeAgentMascot(p.mascot);
   return {...s,presentation:{agentName:p.agentName,wisp:p.wisp,...(p.builtin===true?{builtin:true}:{}),...(typeof p.profileId==='string'?{profileId:p.profileId}:{}),...(safeAgentPhoto(p.photo)?{photo:p.photo}:{}),...(validMascot?{mascot:validMascot}:{}),...(typeof p.updatedAt==='number'&&Number.isFinite(p.updatedAt)&&p.updatedAt>0&&p.updatedAt<=8640000000000000?{updatedAt:p.updatedAt}:{}),...(typeof p.preview==='string'&&p.preview.trim()?{preview:p.preview}:{}),...(typeof p.replyPreview==='string'&&p.replyPreview.trim()?{replyPreview:p.replyPreview}:{}),...(typeof p.replyUpdatedAt==='number'&&Number.isFinite(p.replyUpdatedAt)&&p.replyUpdatedAt>0&&p.replyUpdatedAt<=8640000000000000?{replyUpdatedAt:p.replyUpdatedAt}:{})}};
  }),
 };
}

function confirmIdleSessions(sessions:AgentSession[]):AgentSession[]{
 return sessions.map(session=>({
  ...session,
  status:'idle' as AgentStatus,
  agents:session.agents.map(agent=>({...agent,status:'idle' as AgentStatus})),
 }));
}

function isAuthRejected(error:unknown):boolean{
 const code=(error as {httpStatus?:number}|undefined)?.httpStatus;
 return code===401||code===403;
}

/** One bounded, metadata-only overview poll with cache-first hydration; only the
 * explicitly opened helper gets a transcript stream. Old results cannot cross
 * workstation/visibility/filter changes. */
export function useAgentOverview(
 backend:Backend|undefined,
 visible:boolean,
 request:(path:string,signal:AbortSignal)=>Promise<AgentOverviewResponse>,
 filter?:SessionFilter,
){
 const read=useRef(request);read.current=request;
 const backendId=backend?.backendId??'',endpoint=backend?.endpoint??'',pairedIdentity=backend?.deviceId??'';
 const scope=backend?JSON.stringify([backendId,endpoint,pairedIdentity,filter??'']):'';
 const [state,setState]=useState<OverviewState|undefined>(()=>{
  if(!backend||!visible)return undefined;
  const hot=peekOverviewCache({backendId,endpoint,pairedIdentity,filter});
  if(!hot)return undefined;
  return {scope,sessions:hot.sessions,next:hot.next,loading:false,hydrating:false,fromCache:true};
 });
 const stateRef=useRef(state);stateRef.current=state;
 const [version,setVersion]=useState(0),pages=useRef(1),refresh=useRef<()=>void>(()=>{});
 const retainedPages=useRef(new Map<string,CachedPageState>());
 useEffect(()=>{pages.current=1;retainedPages.current.clear();},[scope]);
 useEffect(()=>{
  setState(old=>old?.scope===scope?old:undefined);
  if(!backend||!visible)return;
  const cacheScope:SessionsCacheScope={backendId,endpoint,pairedIdentity,filter};
  let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined,failures=0,hasRetained=false,liveReceived=false;
  const pageCache=retainedPages.current;
  const clear=()=>{clearTimeout(timer);controller?.abort();controller=undefined;};

  async function poll(background=false){
   if(stopped||controller||AppState.currentState!=='active')return;
   const current=new AbortController();controller=current;
   const cacheEpoch=cacheGeneration();
   if(!background)setState(old=>{
    const retained=old?.scope===scope?old.sessions:EMPTY_SESSIONS;
    if(retained.length||old?.scope===scope&&old.fromCache)hasRetained=true;
    return {scope,sessions:retained,next:old?.scope===scope?old.next:undefined,loading:true,hydrating:false,fromCache:old?.scope===scope?old.fromCache:undefined};
   });
   const timeout=setTimeout(()=>current.abort(),20000);
   let nextDelay=8000;
   try{
    let next:string|undefined,changed=false;
    const sessions=new Map<number,AgentSession>(),cursors=new Set<string>();
    const nextPages=new Map<string,CachedPageState>();
    for(let page=0;page<pages.current;page++){
     const cursorKey=next??'';
     const cachedPage=pageCache.get(cursorKey);
     const etagParam=cachedPage?.etag?'ifNoneMatch='+encodeURIComponent(cachedPage.etag):'';
     const path='agent-overview?'+['presentation=1',filter?'filter='+filter:'',next?'cursor='+encodeURIComponent(next):'',etagParam].filter(Boolean).join('&');
     const raw=await read.current(path,current.signal);
     if(stopped||current.signal.aborted||controller!==current)return;
     if(isNotModified(raw)){
      if(raw.backendId!==backendId||!cachedPage||raw.etag!==cachedPage.etag)throw Error('Invalid agent overview');
      const confirmed=cachedPage.allIdle?confirmIdleSessions(cachedPage.sessions):cachedPage.sessions;
      const entry:CachedPageState={sessions:confirmed,next:cachedPage.next,etag:cachedPage.etag,allIdle:cachedPage.allIdle};
      nextPages.set(cursorKey,entry);
      for(const session of confirmed)sessions.set(session.conversationId,session);
      next=cachedPage.next;
     }else{
      changed=true;
      const result=checkedPage(raw as AgentOverviewPage,backendId);
      const allIdle=result.sessions.every(s=>s.status==='idle'&&s.agents.every(a=>a.status==='idle'));
      nextPages.set(cursorKey,{sessions:result.sessions,next:result.next,etag:result.etag,allIdle});
      for(const session of result.sessions)sessions.set(session.conversationId,session);
      next=result.next;
     }
     if(!next)break;
     if(cursors.has(next))throw Error('Repeated overview cursor');
     cursors.add(next);
    }
    pageCache.clear();
    for(const [k,v] of nextPages)pageCache.set(k,v);
    failures=0;
    liveReceived=true;
    const nextSessions=[...sessions.values()];
    hasRetained=true;
    setState(old=>{
     const previous=old?.scope===scope?old.sessions:EMPTY_SESSIONS;
     const reconciled=reconcileSessions(previous,nextSessions);
     if(old&&old.scope===scope&&!old.loading&&!old.hydrating&&!old.error&&!old.fromCache&&old.next===next&&reconciled===old.sessions)return old;
     return {scope,sessions:reconciled,next,loading:false,hydrating:false,fromCache:false};
    });
    // An unchanged response has already been saved. Avoid re-encoding all avatars.
    if(!changed)return;
    const firstPage=nextPages.get('');
    const allIdle=nextSessions.every(s=>s.status==='idle'&&s.agents.every(a=>a.status==='idle'));
    void writeOverviewCache(cacheScope,{
     sessions:nextSessions,
     next,
     etag:nextPages.size===1?firstPage?.etag:undefined,
     allIdle,
    },cacheEpoch);
   }catch(err){
    if(!stopped&&controller===current){
     const invalid=err instanceof Error&&(err.message==='Invalid agent overview'||err.message==='Repeated overview cursor');
     failures++;
     if(isAuthRejected(err)){
      liveReceived=true;
      hasRetained=false;
      pageCache.clear();
      void clearBackendSessionsCache(backendId);
      setState({scope,sessions:EMPTY_SESSIONS,next:undefined,loading:false,hydrating:false,error:'Could not load sessions.'});
      nextDelay=15000;
     }else if(invalid){
      setState(old=>({scope,sessions:old?.scope===scope?old.sessions:EMPTY_SESSIONS,next:old?.scope===scope?old.next:undefined,loading:false,hydrating:false,fromCache:old?.scope===scope?old.fromCache:undefined,error:'Could not refresh sessions.'}));
      nextDelay=15000;
     }else if(hasRetained){
      // Keep retained/cached sessions intact without wiping statuses or flashing an error banner; retry silently with backoff.
      setState(old=>old?.scope===scope&&(old.loading||old.hydrating)?{...old,loading:false,hydrating:false,error:undefined}:old);
      nextDelay=Math.min(15000,2000*Math.pow(2,Math.min(failures-1,3)));
     }else if(failures===1){
      // One fast silent retry on initial load (e.g. socket wake-up after sleep) before showing an empty error state.
      setState(old=>old?.scope===scope&&old.hydrating?{...old,hydrating:false}:old);
      nextDelay=1200;
     }else{
      setState(old=>({scope,sessions:old?.scope===scope?old.sessions:EMPTY_SESSIONS,next:old?.scope===scope?old.next:undefined,loading:false,hydrating:false,error:'Could not load sessions.'}));
      nextDelay=Math.min(15000,2000*Math.pow(2,Math.min(failures-1,3)));
     }
    }
   }finally{
    clearTimeout(timeout);
    if(!stopped&&controller===current){controller=undefined;timer=setTimeout(()=>void poll(true),nextDelay);}
   }
  }

  refresh.current=()=>{failures=0;clear();void poll();};

  const existing=stateRef.current?.scope===scope?stateRef.current:undefined;
  const hot=existing&&!existing.fromCache?undefined:peekOverviewCache(cacheScope);
  if(!hot&&existing&&(existing.sessions.length>0||existing.fromCache)){
   hasRetained=true;
   void poll(false);
  }else if(hot){
   hasRetained=true;
   pageCache.set('',{sessions:hot.sessions,next:hot.next,etag:hot.etag,allIdle:hot.allIdle});
   setState({scope,sessions:hot.sessions,next:hot.next,loading:false,hydrating:false,fromCache:true});
   void poll(true);
  }else{
   setState({scope,sessions:EMPTY_SESSIONS,next:undefined,loading:true,hydrating:true});
   void readOverviewCache(cacheScope).then(cached=>{
    if(stopped||liveReceived)return;
    if(cached){
     hasRetained=true;
     pageCache.set('',{sessions:cached.sessions,next:cached.next,etag:cached.etag,allIdle:cached.allIdle});
     setState(old=>{
      if(old&&old.scope===scope&&!old.fromCache&&!old.loading&&!old.hydrating)return old;
      return {scope,sessions:cached.sessions,next:cached.next,loading:false,hydrating:false,fromCache:true};
     });
     void poll(true);
    }else{
     setState(old=>old?.scope===scope&&old.hydrating?{...old,hydrating:false}:old);
     void poll(false);
    }
   },()=>{
    if(stopped||liveReceived)return;
    setState(old=>old?.scope===scope&&old.hydrating?{...old,hydrating:false}:old);
    void poll(false);
   });
  }

  const listener=AppState.addEventListener('change',value=>{clear();if(value==='active'){failures=0;void poll(hasRetained);}});
  return()=>{stopped=true;clear();refresh.current=()=>{};listener.remove();};
 },[scope,visible,version]);
 const retry=useCallback(()=>refresh.current(),[]);
 const loadMore=useCallback(()=>{if(state?.next&&!state.loading){pages.current++;setVersion(value=>value+1);}},[state?.next,state?.loading]);
 return {
  sessions:state?.scope===scope?state.sessions:EMPTY_SESSIONS,
  loading:visible&&(!state||state.scope!==scope||state.loading),
  hydrating:visible&&!!backend&&(!state||state.scope!==scope||state.hydrating),
  error:state?.scope===scope?state.error:undefined,
  next:state?.scope===scope?state.next:undefined,
  retry,
  loadMore,
 };
}

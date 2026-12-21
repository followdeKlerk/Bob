import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {HistoryPage} from '../../src/contracts';
import {retryDelay,retryableError} from './network-policy';
import {readHistoryCache,writeHistoryCache,type HotHistoryCache} from './history-cache';
import {cacheGeneration} from './download-cache';
import type {StartupVisit} from './startup-diagnostics';
import {reusePresentedEntry} from './snapshot-cache';
type Page=ReturnType<typeof HistoryPage.parse>;
type Session={scope:string;backendId?:string;conversationId?:number;ready:boolean;loading:boolean;page?:Page;error?:string;controller?:AbortController;retry?:ReturnType<typeof setTimeout>;attempts?:number;retryAfterAt?:number;diagnostic?:StartupVisit};
const sorted=(items:Page['items'])=>Array.from(new Map(items.map(entry=>[entry.id,entry])).values()).sort((a,b)=>a.id-b.id);
export function mergeLatestHistory(previous:Page|undefined,page:Page):Page{
 if(!previous?.items.length)return {...page,items:sorted(page.items)};
 if(!page.items.length)return previous;
 const known=new Map(previous.items.map(item=>[item.id,item]));
 // If more than a page arrived while offline, do not jump over the missing middle.
 if(!page.items.some(item=>known.has(item.id)))return {...page,items:sorted(page.items)};
 const older=Math.min(...previous.items.map(item=>item.id))<Math.min(...page.items.map(item=>item.id));
 // Durable entries are immutable, but passive memory rows are a read-only server
 // projection of the current save receipt. Refresh changed projections without
 // replacing unchanged message objects and remeasuring all variable-height cells.
 const items=sorted([...previous.items,...page.items.map(item=>reusePresentedEntry(known.get(item.id),item))]),next=older?previous.next:page.next;
 if(next===previous.next&&items.length===previous.items.length&&items.every((item,index)=>item===previous.items[index]))return previous;
 return {...page,items,next};
}
/** Restore cached history immediately, then fetch the latest stored page on every conversation open. */
export function useStoredHistory(backendId:string|undefined,conversationId:number|undefined,request:(path:string,signal?:AbortSignal)=>Promise<unknown>,options:{refreshOnForeground?:boolean;diagnostic?:StartupVisit;hotHistory?:HotHistoryCache}={}){
 const refreshOnForeground=useRef(options.refreshOnForeground!==false);refreshOnForeground.current=options.refreshOnForeground!==false;
 const hotHistoryRef=useRef(options.hotHistory);hotHistoryRef.current=options.hotHistory;
 const scope=backendId&&conversationId?`${backendId}:${conversationId}`:'';
 const active=useRef<Session|undefined>(undefined),requestRef=useRef(request);requestRef.current=request;
 const scopeRef=useRef(scope);scopeRef.current=scope;
 const [state,setState]=useState<Session>({scope:'',ready:false,loading:false});
 function publish(session:Session){if(active.current===session&&scopeRef.current===session.scope)setState({...session});}
 async function fetchPage(session:Session,older=false){
  if(!session.scope||session.loading||active.current!==session||scopeRef.current!==session.scope)return;
  if((session.retryAfterAt??0)>Date.now()){
   if(!session.retry)session.retry=setTimeout(()=>{session.retry=undefined;if(AppState.currentState!=='background'&&AppState.currentState!=='inactive')void fetchPage(session,older).catch(()=>{});},session.retryAfterAt!-Date.now());
   return;
  }
  clearTimeout(session.retry);session.retry=undefined;session.loading=true;publish(session);
  const generation=cacheGeneration(),previous=session.page,controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);session.controller=controller;
  const timing=session.diagnostic?.begin('history-request');
  try{
   const cursor=older?previous?.next:undefined;
   const page=HistoryPage.parse(await requestRef.current(`chats/${session.conversationId}/history${cursor?'?cursor='+encodeURIComponent(cursor):''}`,controller.signal));
   timing?.();session.diagnostic?.mark('history-received');
   if(page.backendId!==session.backendId||page.conversationId!==session.conversationId)throw Object.assign(Error('History identity mismatch'),{httpStatus:409});
   if(active.current!==session||scopeRef.current!==session.scope)return;
   session.diagnostic?.mark(page.items.length?'history-nonempty':'history-empty');
   if(page.next)session.diagnostic?.mark('history-more');
   session.page=older&&previous?{...page,items:sorted([...previous.items,...page.items])}:mergeLatestHistory(session.page,page);
   session.diagnostic?.mark('history-merged');
   session.ready=true;session.error=undefined;session.attempts=0;session.retryAfterAt=undefined;publish(session);
   hotHistoryRef.current?.write(`history-pages:${session.scope}`,session.page,generation);
   void writeHistoryCache(`history-pages:${session.scope}`,JSON.stringify(session.page),generation).catch(()=>{});
  }catch(error){
   timing?.('error');
   if(active.current===session&&scopeRef.current===session.scope){session.error=String((error as Error).message??error);session.ready=true;publish(session);
    if(retryableError(error)&&AppState.currentState!=='background'&&AppState.currentState!=='inactive'){
     session.attempts=(session.attempts??0)+1;
     const minimum=(error as {retryAfterMs?:number}).retryAfterMs??0;
     session.retryAfterAt=Number.isFinite(minimum)&&minimum>0?Date.now()+minimum:undefined;
     const delay=Math.max(retryDelay(session.attempts),minimum);
     session.retry=setTimeout(()=>{session.retry=undefined;if(AppState.currentState!=='background'&&AppState.currentState!=='inactive')void fetchPage(session,older).catch(()=>{});},delay);
    }}
   throw error;
  }finally{clearTimeout(timeout);session.controller=undefined;session.loading=false;publish(session);}
 }
 useEffect(()=>{
  const hot=scope?hotHistoryRef.current?.read<Page>(`history-pages:${scope}`):undefined;
  const initialPage=hot&&hot.backendId===backendId&&hot.conversationId===conversationId?hot:undefined;
  const session:Session={scope,backendId,conversationId,ready:false,loading:false,page:initialPage,diagnostic:options.diagnostic};active.current=session;publish(session);
  if(!scope)return;
  const generation=cacheGeneration();
  // Optional local recovery and authenticated IO have independent ownership.
  // Cache may paint while the first request waits, never after fresh authority.
  if(!initialPage){
   void(async()=>{
    const cacheTiming=session.diagnostic?.begin('history-cache');
    try{
     const cached=await readHistoryCache(`history-pages:${scope}`);cacheTiming?.();
     if(active.current!==session||scopeRef.current!==scope||cacheGeneration()!==generation||session.page)return;
     if(cached){const page=HistoryPage.parse(JSON.parse(cached));if(page.backendId===backendId&&page.conversationId===conversationId){session.page={...page,items:sorted(page.items)};hotHistoryRef.current?.write(`history-pages:${scope}`,session.page,generation);publish(session);}}
    }catch{cacheTiming?.('error');/* Invalid local cache cannot block authoritative history loading. */}
   })();
  }
  session.ready=true;
  void fetchPage(session).catch(()=>{});
  const listener=AppState.addEventListener('change',state=>{clearTimeout(session.retry);session.retry=undefined;if(state==='active'&&session.ready&&(refreshOnForeground.current||session.error||!session.page))void fetchPage(session).catch(()=>{});});
  return()=>{listener.remove();clearTimeout(session.retry);session.controller?.abort();if(active.current===session)active.current=undefined;};
 },[scope]);
 const fetchPageRef=useRef(fetchPage);fetchPageRef.current=fetchPage;
 const load=useCallback(async()=>{const session=active.current;if(session&&session.scope===scope)await fetchPageRef.current(session,!!session.page?.next);},[scope]);
 const refresh=useCallback(async()=>{const session=active.current;if(session&&session.scope===scope)await fetchPageRef.current(session);},[scope]);
 const visible=state.scope===scope?state:undefined;
 const hotFallback=!visible&&scope?options.hotHistory?.read<Page>(`history-pages:${scope}`):undefined;
 const page=visible?.page??(hotFallback&&hotFallback.backendId===backendId&&hotFallback.conversationId===conversationId?hotFallback:undefined);
 const ready=!!scope&&!!visible?.ready,loading=!!visible?.loading,error=visible?.error;
 return useMemo(()=>({page,ready,loading,error,load,refresh}),[page,ready,loading,error,load,refresh]);
}

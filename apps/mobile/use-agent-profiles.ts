import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {v4 as uuid} from 'uuid';
import {cacheGeneration} from './download-cache';
import {safeAgentMascot,type AgentMascot} from './agent-mascot';
import {
 clearBackendSessionsCache,
 peekProfilesCache,
 readProfilesCache,
 reconcileProfiles,
 writeProfilesCache,
 type CachedCarouselProfile,
 type ProfilesCacheScope,
} from './sessions-cache';

const VALID_ETAG=/^[a-f0-9]{16,64}$/;

export type AgentProfilesSource={
 scopeKey:string;
 cacheScope?:ProfilesCacheScope;
 request:(path:string,method:string,body?:unknown)=>Promise<any>;
 onStart:(id:number,cleanupReceipt?:string)=>void;
 onNewBob:()=>void;
};

export type UseAgentProfilesResult={
 profiles:CachedCarouselProfile[];
 bobPhoto:string|null|undefined;
 bobMascot:AgentMascot|null|undefined;
 bobEditable:boolean;
 error:string;
 busy:boolean;
 startingId:string|undefined;
 reload:(background?:boolean)=>Promise<void>;
 startProfile:(profileId:string)=>Promise<void>;
 startBob:()=>void;
};

/** Cache-first agent profile loader and idempotent conversation starter shared
 * by the singular-agent roster and legacy carousel. */
export function useAgentProfiles(
 source:AgentProfilesSource|undefined,
 visible:boolean,
 newBusy=false,
):UseAgentProfilesResult{
 const scopeKey=source?.scopeKey??'';
 const cacheBackendId=source?.cacheScope?.backendId;
 const cacheEndpoint=source?.cacheScope?.endpoint;
 const cachePairedIdentity=source?.cacheScope?.pairedIdentity;
 const initialCache=visible&&source?.cacheScope?peekProfilesCache(source.cacheScope):undefined;

 const [profiles,setProfiles]=useState<CachedCarouselProfile[]>(()=>initialCache?.profiles??[]);
 const [bobPhoto,setBobPhoto]=useState<string|null|undefined>(()=>initialCache?.bobPhoto);
 const [bobMascot,setBobMascot]=useState<AgentMascot|null|undefined>(()=>initialCache?.bobMascot);
 const [bobEditable,setBobEditable]=useState(()=>initialCache?.bobEditable??false);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [startingId,setStartingId]=useState<string>();

 const alive=useRef(false);
 const visit=useRef(0);
 const locked=useRef(false);
 const readVersion=useRef(0);
 const loadedScope=useRef(initialCache?scopeKey:'');
 const etagRef=useRef<string|undefined>(initialCache?.etag);
 const sourceRef=useRef(source);
 sourceRef.current=source;
 const newBusyRef=useRef(newBusy);
 newBusyRef.current=newBusy;

 useLayoutEffect(()=>{
  alive.current=visible&&!!source;
  visit.current++;
  return()=>{
   alive.current=false;
   visit.current++;
  };
 },[visible,!!source]);

 const load=useCallback(async(background=false)=>{
  const activeSource=sourceRef.current;
  if(!activeSource)return;
  const activeScopeKey=activeSource.scopeKey;
  const version=++readVersion.current;
  const current=visit.current;
  const cacheEpoch=cacheGeneration();
  const activeCacheScope=cacheBackendId&&cacheEndpoint
   ?{backendId:cacheBackendId,endpoint:cacheEndpoint,pairedIdentity:cachePairedIdentity}
   :undefined;
  const sentEtag=loadedScope.current===activeScopeKey?etagRef.current:undefined;
  const path=sentEtag?`agent-profiles?photos=1&ifNoneMatch=${encodeURIComponent(sentEtag)}`:'agent-profiles?photos=1';
  try{
   const result=await activeSource.request(path,'GET');
   if(!(alive.current&&visit.current===current&&version===readVersion.current))return;
   if(result?.notModified===true&&sentEtag&&result.etag===sentEtag){
    loadedScope.current=activeScopeKey;
    setError('');
    return;
   }
   if(!Array.isArray(result?.profiles))throw Error('Agents are unavailable on this workstation.');
   const nextEtag=typeof result.etag==='string'&&VALID_ETAG.test(result.etag)?result.etag:undefined;
   const nextBobPhoto=result.bobPhoto?.photo;
   const nextBobMascot=safeAgentMascot(result.bobPhoto?.mascot)??(result.bobPhoto?.mascot===null?null:undefined);
   const nextBobEditable=!!result.bobPhoto;
   loadedScope.current=activeScopeKey;
   etagRef.current=nextEtag;
   setProfiles(prev=>reconcileProfiles(prev,result.profiles));
   setBobPhoto(nextBobPhoto);
   setBobMascot(nextBobMascot);
   setBobEditable(nextBobEditable);
   setError('');
   if(activeCacheScope){
    void writeProfilesCache(activeCacheScope,{
     profiles:result.profiles,
     bobPhoto:nextBobPhoto,
     bobMascot:nextBobMascot,
     bobEditable:nextBobEditable,
     etag:nextEtag,
    },cacheEpoch);
   }
  }catch(e){
   if(!(alive.current&&visit.current===current&&version===readVersion.current))return;
   const status=(e as {httpStatus?:number}|undefined)?.httpStatus;
   if((status===401||status===403)&&activeCacheScope){
    loadedScope.current='';
    etagRef.current=undefined;
    setProfiles([]);
    setBobPhoto(undefined);
    setBobMascot(undefined);
    setBobEditable(false);
    void clearBackendSessionsCache(activeCacheScope.backendId);
    setError(String((e as Error).message??e));
    return;
   }
   if(!(background&&loadedScope.current===activeScopeKey))setError(String((e as Error).message??e));
  }
 },[cacheBackendId,cacheEndpoint,cachePairedIdentity]);

 useEffect(()=>{
  if(!visible||!source)return;
  setBusy(locked.current);
  const activeCacheScope=cacheBackendId&&cacheEndpoint
   ?{backendId:cacheBackendId,endpoint:cacheEndpoint,pairedIdentity:cachePairedIdentity}
   :undefined;
  if(loadedScope.current===scopeKey){
   void load(true);
   return;
  }
  etagRef.current=undefined;
  if(!activeCacheScope){
   void load(false);
   return;
  }
  const hot=peekProfilesCache(activeCacheScope);
  if(hot){
   loadedScope.current=scopeKey;
   etagRef.current=hot.etag;
   setProfiles(prev=>reconcileProfiles(prev,hot.profiles));
   setBobPhoto(hot.bobPhoto);
   setBobMascot(hot.bobMascot);
   setBobEditable(hot.bobEditable);
   setError('');
   void load(true);
   return;
  }
  const version=++readVersion.current;
  const current=visit.current;
  void readProfilesCache(activeCacheScope).then(cached=>{
   if(!(alive.current&&visit.current===current&&version===readVersion.current))return;
   if(cached){
    loadedScope.current=scopeKey;
    etagRef.current=cached.etag;
    setProfiles(prev=>reconcileProfiles(prev,cached.profiles));
    setBobPhoto(cached.bobPhoto);
    setBobMascot(cached.bobMascot);
    setBobEditable(cached.bobEditable);
    setError('');
    void load(true);
   }else{
    void load(false);
   }
  },()=>{
   if(alive.current&&visit.current===current&&version===readVersion.current)void load(false);
  });
 },[visible,!!source,scopeKey,cacheBackendId,cacheEndpoint,cachePairedIdentity,load]);

 const startProfile=useCallback(async(profileId:string)=>{
  const activeSource=sourceRef.current;
  if(!activeSource||!alive.current||locked.current||newBusyRef.current)return;
  locked.current=true;
  setBusy(true);
  setStartingId(profileId);
  setError('');
  const current=visit.current;
  const valid=()=>alive.current&&visit.current===current;
  const key=`agent-start:v1:${activeSource.scopeKey}:${profileId}`;
  try{
   let id=await AsyncStorage.getItem(key);
   if(!valid())return;
   if(!id){
    id=uuid();
    await AsyncStorage.setItem(key,id);
   }
   if(!valid())return;
   const result=await activeSource.request(`agent-profiles/${profileId}/start`,'POST',{requestId:id});
   if(!Number.isSafeInteger(result?.conversationId)||result.conversationId<=0){
    throw Error('Invalid start response; retry to recover the new session.');
   }
   if(!valid())return;
   await AsyncStorage.removeItem(key);
   if(valid()){
    if(typeof result.cleanupReceipt==='string')activeSource.onStart(result.conversationId,result.cleanupReceipt);
    else activeSource.onStart(result.conversationId);
   }
  }catch(e){
   if(valid())setError(String((e as Error).message??e));
  }finally{
   locked.current=false;
   if(alive.current){
    setBusy(false);
    setStartingId(undefined);
   }
  }
 },[]);

 const startBob=useCallback(()=>{
  const activeSource=sourceRef.current;
  if(!activeSource||!alive.current||locked.current||newBusyRef.current)return;
  activeSource.onNewBob();
 },[]);

 const reload=useCallback(async(background=false)=>{
  await load(background);
 },[load]);

 return {profiles,bobPhoto,bobMascot,bobEditable,error,busy,startingId,reload,startProfile,startBob};
}

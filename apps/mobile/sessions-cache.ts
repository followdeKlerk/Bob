import {safeAgentPhoto} from './agent-photo';
import {safeAgentMascot,sameAgentMascot,type AgentMascot} from './agent-mascot';
import type {AgentWispValue} from './components/agent-wisp';
import {cacheGeneration,readChatListCache,removeChatListCachePrefix,writeChatListCache} from './download-cache';
import type {AgentSession,AgentStatus,OverviewAgent,SessionFilter,SessionPresentation} from './use-agent-overview';

export const SESSIONS_CACHE_VERSION=1;
export const MAX_CACHED_SESSIONS=100;
export const MAX_CACHED_AGENTS_PER_SESSION=50;
export const MAX_CACHED_PHOTOS=32;
export const MAX_OVERVIEW_CACHE_CHARS=2*1024*1024;
export const MAX_CACHED_PROFILES=100;
export const MAX_PROFILES_CACHE_CHARS=4*1024*1024;
const MAX_MEMORY_SCOPES=16;
const MAX_TIMESTAMP=8640000000000000;
const WISP_VARIANTS=new Set(['classic','spark','orbit']);
const WISP_PALETTES=new Set(['neutral','sage','sand','blue','rose']);
const VALID_ETAG=/^[a-f0-9]{16,64}$/;

export type SessionsCacheScope={backendId:string;endpoint:string;pairedIdentity?:string;filter?:SessionFilter};
export type ProfilesCacheScope={backendId:string;endpoint:string;pairedIdentity?:string};

export type CachedOverviewResult={
 sessions:AgentSession[];
 next?:string;
 etag?:string;
 savedAt:number;
 allIdle?:boolean;
};

export type CachedCarouselProfile={
 id:string;
 name:string;
 purpose?:string;
 archived:boolean;
 photo?:string|null;
 mascot?:AgentMascot|null;
 wisp?:AgentWispValue;
 revision?:number;
 updatedAt?:number;
};

export type CachedProfilesResult={
 profiles:CachedCarouselProfile[];
 bobPhoto:string|null|undefined;
 bobMascot?:AgentMascot|null;
 bobEditable:boolean;
 etag?:string;
 savedAt:number;
};

type CachedSessionRecord={
 conversationId:number;
 title:string;
 agents:{name:string;conversationId:number}[];
 pinned?:boolean;
 archived?:boolean;
 trashed?:boolean;
 readOnly?:boolean;
 presentation?:{
  agentName:string;
  wisp:AgentWispValue;
  profileId?:string;
  builtin?:boolean;
  photoRef?:number;
  mascot?:AgentMascot;
  updatedAt?:number;
 };
};

type CachedOverviewEnvelope={
 version:1;
 backendId:string;
 endpoint:string;
 pairedIdentity:string;
 filter:string;
 savedAt:number;
 next?:string;
 etag?:string;
 allIdle?:boolean;
 photos:string[];
 sessions:CachedSessionRecord[];
};

type CachedProfilesEnvelope={
 version:1;
 backendId:string;
 endpoint:string;
 pairedIdentity:string;
 savedAt:number;
 etag?:string;
 bobPhoto:string|null;
 bobMascot?:AgentMascot|null;
 bobEditable:boolean;
 profiles:CachedCarouselProfile[];
};

function encodeSegment(value:string):string{
 return encodeURIComponent(value).replace(/[:~\s.]/g,char=>`%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0')}`);
}

/** Deterministic 64-bit hex hash (two independent 32-bit FNV-1a passes).
 * Exact scope fields are also stored inside the envelope and verified on read. */
function scopeHash(parts:string[]):string{
 const input=JSON.stringify(parts);
 let h1=0x811c9dc5,h2=0x01000193;
 for(let i=0;i<input.length;i++){
  const code=input.charCodeAt(i);
  h1^=code;h1=Math.imul(h1,0x01000193);
  h2^=(code+i)&0xffff;h2=Math.imul(h2,0x85ebca6b);
 }
 return (h1>>>0).toString(16).padStart(8,'0')+(h2>>>0).toString(16).padStart(8,'0');
}

export function overviewPrefix(backendId:string):string{
 return `chats:sessions-v1~${encodeSegment(backendId)}~`;
}

export function profilesPrefix(backendId:string):string{
 return `chats:agent-profiles-v1~${encodeSegment(backendId)}~`;
}

export function overviewCacheKey(scope:SessionsCacheScope):string{
 return `${overviewPrefix(scope.backendId)}${scopeHash([scope.endpoint,scope.pairedIdentity??'',scope.filter??''])}`;
}

export function profilesCacheKey(scope:ProfilesCacheScope):string{
 return `${profilesPrefix(scope.backendId)}${scopeHash([scope.endpoint,scope.pairedIdentity??''])}`;
}

const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const isPositiveId=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>0;
const isValidTimestamp=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=MAX_TIMESTAMP;
const isValidWisp=(value:unknown):value is AgentWispValue=>isRecord(value)&&WISP_VARIANTS.has(String(value.variant))&&WISP_PALETTES.has(String(value.palette));
const isValidEtag=(value:unknown):value is string=>typeof value==='string'&&VALID_ETAG.test(value);

/** Sanitize a session for cached/offline display: never present stale activity
 * as live and never persist transcript previews. */
export function sanitizeCachedSession(session:AgentSession):AgentSession{
 const validMascot=session.presentation?safeAgentMascot(session.presentation.mascot):undefined;
 const presentation:SessionPresentation|undefined=session.presentation
  ?{
   agentName:session.presentation.agentName,
   wisp:{variant:session.presentation.wisp.variant,palette:session.presentation.wisp.palette},
   ...(session.presentation.builtin===true?{builtin:true}:{}),
   ...(typeof session.presentation.profileId==='string'?{profileId:session.presentation.profileId}:{}),
   ...(safeAgentPhoto(session.presentation.photo)?{photo:session.presentation.photo}:{}),
   ...(validMascot?{mascot:validMascot}:{}),
   ...(isValidTimestamp(session.presentation.updatedAt)?{updatedAt:session.presentation.updatedAt}:{}),
  }
  :undefined;
 return {
  conversationId:session.conversationId,
  title:session.title,
  status:'unknown',
  agents:session.agents.slice(0,MAX_CACHED_AGENTS_PER_SESSION).map(agent=>({
   name:agent.name,
   conversationId:agent.conversationId,
   status:'unknown' as AgentStatus,
  })),
  ...(session.pinned!==undefined?{pinned:session.pinned}:{}),
  ...(session.archived!==undefined?{archived:session.archived}:{}),
  ...(session.trashed!==undefined?{trashed:session.trashed}:{}),
  ...(session.readOnly!==undefined?{readOnly:session.readOnly}:{}),
  ...(presentation?{presentation}:{}),
 };
}

function serializeOverview(
 scope:SessionsCacheScope,
 sessions:AgentSession[],
 next:string|undefined,
 etag:string|undefined,
 allIdle:boolean,
 now:number,
):{serialized:string;fingerprint:string;cached:CachedOverviewResult}{
 const bounded=sessions.slice(0,MAX_CACHED_SESSIONS);
 const truncated=bounded.length<sessions.length;
 const safeEtag=!truncated&&allIdle&&isValidEtag(etag)?etag:undefined;
 const safeNext=truncated?undefined:next;

 const build=(photoLimit:number,sessionLimit:number)=>{
  let complete=true;
  const photos:string[]=[],photoIndex=new Map<string,number>();
  const records:CachedSessionRecord[]=bounded.slice(0,sessionLimit).map(session=>{
   if(session.agents.length>MAX_CACHED_AGENTS_PER_SESSION)complete=false;
   let presentation:CachedSessionRecord['presentation'];
   const p=session.presentation;
   if(p&&typeof p.agentName==='string'&&p.agentName.trim()&&isValidWisp(p.wisp)){
    let photoRef:number|undefined;
    if(safeAgentPhoto(p.photo)){
     const existing=photoIndex.get(p.photo);
     if(existing!==undefined){photoRef=existing;}
     else if(photos.length<photoLimit){photoRef=photos.length;photoIndex.set(p.photo,photoRef);photos.push(p.photo);}
     else complete=false;
    }
    const validMascot=safeAgentMascot(p.mascot);
    presentation={
     agentName:p.agentName,
     wisp:{variant:p.wisp.variant,palette:p.wisp.palette},
     ...(p.builtin===true?{builtin:true}:{}),
     ...(typeof p.profileId==='string'?{profileId:p.profileId}:{}),
     ...(photoRef!==undefined?{photoRef}:{}),
     ...(validMascot?{mascot:validMascot}:{}),
     ...(isValidTimestamp(p.updatedAt)?{updatedAt:p.updatedAt}:{}),
    };
   }
   return {
    conversationId:session.conversationId,
    title:session.title,
    agents:session.agents.slice(0,MAX_CACHED_AGENTS_PER_SESSION).map(agent=>({name:agent.name,conversationId:agent.conversationId})),
    ...(session.pinned!==undefined?{pinned:session.pinned}:{}),
    ...(session.archived!==undefined?{archived:session.archived}:{}),
    ...(session.trashed!==undefined?{trashed:session.trashed}:{}),
    ...(session.readOnly!==undefined?{readOnly:session.readOnly}:{}),
    ...(presentation?{presentation}:{}),
   };
  });
  const body={
   version:SESSIONS_CACHE_VERSION as 1,
   backendId:scope.backendId,
   endpoint:scope.endpoint,
   pairedIdentity:scope.pairedIdentity??'',
   filter:scope.filter??'',
   ...(safeNext!==undefined&&sessionLimit===bounded.length?{next:safeNext}:{}),
   ...(safeEtag&&complete&&sessionLimit===bounded.length?{etag:safeEtag,allIdle:true}:{}),
   photos,
   sessions:records,
  };
  const fingerprint=JSON.stringify(body);
  const envelope:CachedOverviewEnvelope={...body,savedAt:now};
  return {serialized:JSON.stringify(envelope),fingerprint,envelope};
 };

 let photoLimit=MAX_CACHED_PHOTOS,sessionLimit=bounded.length;
 let built=build(photoLimit,sessionLimit);
 // Keep session metadata intact by shedding extra deduplicated photos first.
 while(built.serialized.length>MAX_OVERVIEW_CACHE_CHARS&&photoLimit>0){
  photoLimit=Math.floor(photoLimit/2);
  built=build(photoLimit,sessionLimit);
 }
 while(built.serialized.length>MAX_OVERVIEW_CACHE_CHARS&&sessionLimit>1){
  sessionLimit=Math.max(1,Math.floor(sessionLimit/2));
  built=build(photoLimit,sessionLimit);
 }
 const hydrated=parseOverviewEnvelope(built.envelope,scope)!;
 return {serialized:built.serialized,fingerprint:built.fingerprint,cached:hydrated};
}

function parseOverviewEnvelope(raw:unknown,scope:SessionsCacheScope):CachedOverviewResult|undefined{
 if(!isRecord(raw))return undefined;
 if(raw.version!==SESSIONS_CACHE_VERSION)return undefined;
 if(raw.backendId!==scope.backendId||raw.endpoint!==scope.endpoint)return undefined;
 if((raw.pairedIdentity??'')!==(scope.pairedIdentity??''))return undefined;
 if((raw.filter??'')!==(scope.filter??''))return undefined;
 if(!isValidTimestamp(raw.savedAt))return undefined;
 if(raw.next!==undefined&&typeof raw.next!=='string')return undefined;
 if(raw.etag!==undefined&&!isValidEtag(raw.etag))return undefined;
 if(!Array.isArray(raw.photos)||raw.photos.length>MAX_CACHED_PHOTOS)return undefined;
 const photos:string[]=[];
 for(const item of raw.photos){
  if(!safeAgentPhoto(item))return undefined;
  photos.push(item);
 }
 if(!Array.isArray(raw.sessions)||raw.sessions.length>MAX_CACHED_SESSIONS)return undefined;
 const seen=new Set<number>();
 const sessions:AgentSession[]=[];
 for(const item of raw.sessions){
  if(!isRecord(item)||!isPositiveId(item.conversationId)||seen.has(item.conversationId)||typeof item.title!=='string')return undefined;
  if(['pinned','archived','trashed','readOnly'].some(key=>item[key]!==undefined&&typeof item[key]!=='boolean'))return undefined;
  if(!Array.isArray(item.agents)||item.agents.length>MAX_CACHED_AGENTS_PER_SESSION)return undefined;
  const agents:OverviewAgent[]=[];
  for(const agent of item.agents){
   if(!isRecord(agent)||!isPositiveId(agent.conversationId)||typeof agent.name!=='string')return undefined;
   agents.push({name:agent.name,conversationId:agent.conversationId,status:'unknown'});
  }
  let presentation:SessionPresentation|undefined;
  if(item.presentation!==undefined){
   if(!isRecord(item.presentation)||typeof item.presentation.agentName!=='string'||!item.presentation.agentName.trim()||!isValidWisp(item.presentation.wisp))return undefined;
   let photo:string|undefined;
   if(item.presentation.photoRef!==undefined){
    if(typeof item.presentation.photoRef!=='number'||!Number.isInteger(item.presentation.photoRef)||item.presentation.photoRef<0||item.presentation.photoRef>=photos.length)return undefined;
    photo=photos[item.presentation.photoRef];
   }
   let mascot:AgentMascot|undefined;
   if(item.presentation.mascot!==undefined){
    mascot=safeAgentMascot(item.presentation.mascot);
    if(!mascot)return undefined;
   }
   presentation={
    agentName:item.presentation.agentName,
    wisp:{variant:item.presentation.wisp.variant,palette:item.presentation.wisp.palette},
    ...(item.presentation.builtin===true?{builtin:true}:{}),
    ...(typeof item.presentation.profileId==='string'?{profileId:item.presentation.profileId}:{}),
    ...(photo?{photo}:{}),
    ...(mascot?{mascot}:{}),
    ...(isValidTimestamp(item.presentation.updatedAt)?{updatedAt:item.presentation.updatedAt}:{}),
   };
  }
  seen.add(item.conversationId);
  sessions.push({
   conversationId:item.conversationId,
   title:item.title,
   status:'unknown',
   agents,
   ...(typeof item.pinned==='boolean'?{pinned:item.pinned}:{}),
   ...(typeof item.archived==='boolean'?{archived:item.archived}:{}),
   ...(typeof item.trashed==='boolean'?{trashed:item.trashed}:{}),
   ...(typeof item.readOnly==='boolean'?{readOnly:item.readOnly}:{}),
   ...(presentation?{presentation}:{}),
  });
 }
 return {
  sessions,
  ...(raw.next!==undefined?{next:raw.next}:{}),
  ...(raw.etag!==undefined&&raw.allIdle===true?{etag:raw.etag,allIdle:true}:{}),
  savedAt:raw.savedAt,
 };
}

function serializeProfiles(
 scope:ProfilesCacheScope,
 profiles:CachedCarouselProfile[],
 bobPhoto:string|null|undefined,
 bobMascot:AgentMascot|null|undefined,
 bobEditable:boolean,
 etag:string|undefined,
 now:number,
):{serialized:string;fingerprint:string;cached:CachedProfilesResult}|undefined{
 const safeBobPhoto=safeAgentPhoto(bobPhoto)?bobPhoto:null;
 const safeBobMascot=safeAgentMascot(bobMascot)??(bobMascot===null?null:undefined);
 const safeEtag=isValidEtag(etag)?etag:undefined;
 const cleaned:CachedCarouselProfile[]=[];
 const seen=new Set<string>();
 for(const p of profiles){
  if(cleaned.length>=MAX_CACHED_PROFILES)break;
  if(!p||typeof p.id!=='string'||!p.id||p.id.length>128||seen.has(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>120||typeof p.archived!=='boolean')continue;
  seen.add(p.id);
  const validMascot=safeAgentMascot(p.mascot);
  cleaned.push({
   id:p.id,
   name:p.name,
   ...(typeof p.purpose==='string'&&p.purpose.trim()&&p.purpose.length<=300?{purpose:p.purpose}:{}),
   archived:p.archived,
   ...(safeAgentPhoto(p.photo)?{photo:p.photo}:p.photo===null?{photo:null}:{}),
   ...(validMascot?{mascot:validMascot}:p.mascot===null?{mascot:null}:{}),
   ...(isValidWisp(p.wisp)?{wisp:{variant:p.wisp.variant,palette:p.wisp.palette}}:{}),
   ...(Number.isSafeInteger(p.revision)&&Number(p.revision)>0?{revision:p.revision}:{}),
   ...(isValidTimestamp(p.updatedAt)?{updatedAt:p.updatedAt}:{}),
  });
 }
 const build=(includePhotos:boolean)=>{
  const body={
   version:SESSIONS_CACHE_VERSION as 1,
   backendId:scope.backendId,
   endpoint:scope.endpoint,
   pairedIdentity:scope.pairedIdentity??'',
   ...(safeEtag&&includePhotos&&cleaned.length===profiles.length?{etag:safeEtag}:{}),
   bobPhoto:includePhotos?safeBobPhoto:null,
   ...(safeBobMascot!==undefined?{bobMascot:safeBobMascot}:{}),
   bobEditable:!!bobEditable,
   profiles:includePhotos?cleaned:cleaned.map(({photo:_photo,...rest})=>rest),
  };
  const fingerprint=JSON.stringify(body);
  const envelope:CachedProfilesEnvelope={...body,savedAt:now};
  return {serialized:JSON.stringify(envelope),fingerprint,envelope};
 };
 let built=build(true);
 if(built.serialized.length>MAX_PROFILES_CACHE_CHARS)built=build(false);
 if(built.serialized.length>MAX_PROFILES_CACHE_CHARS)return undefined;
 const hydrated=parseProfilesEnvelope(built.envelope,scope);
 if(!hydrated)return undefined;
 return {serialized:built.serialized,fingerprint:built.fingerprint,cached:hydrated};
}

function parseProfilesEnvelope(raw:unknown,scope:ProfilesCacheScope):CachedProfilesResult|undefined{
 if(!isRecord(raw))return undefined;
 if(raw.version!==SESSIONS_CACHE_VERSION)return undefined;
 if(raw.backendId!==scope.backendId||raw.endpoint!==scope.endpoint)return undefined;
 if((raw.pairedIdentity??'')!==(scope.pairedIdentity??''))return undefined;
 if(!isValidTimestamp(raw.savedAt))return undefined;
 if(typeof raw.bobEditable!=='boolean')return undefined;
 if(raw.bobPhoto!==null&&!safeAgentPhoto(raw.bobPhoto))return undefined;
 let bobMascot:AgentMascot|null|undefined;
 if(raw.bobMascot!==undefined){
  if(raw.bobMascot===null)bobMascot=null;
  else{
   const valid=safeAgentMascot(raw.bobMascot);
   if(!valid)return undefined;
   bobMascot=valid;
  }
 }
 if(raw.etag!==undefined&&!isValidEtag(raw.etag))return undefined;
 if(!Array.isArray(raw.profiles)||raw.profiles.length>MAX_CACHED_PROFILES)return undefined;
 const profiles:CachedCarouselProfile[]=[];
 const seen=new Set<string>();
 for(const item of raw.profiles){
  if(!isRecord(item)||typeof item.id!=='string'||!item.id||item.id.length>128||seen.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.length>120||typeof item.archived!=='boolean')return undefined;
  if(item.purpose!==undefined&&(typeof item.purpose!=='string'||item.purpose.length>300))return undefined;
  if(item.photo!==undefined&&item.photo!==null&&!safeAgentPhoto(item.photo))return undefined;
  let itemMascot:AgentMascot|null|undefined;
  if(item.mascot!==undefined){
   if(item.mascot===null)itemMascot=null;
   else{
    const valid=safeAgentMascot(item.mascot);
    if(!valid)return undefined;
    itemMascot=valid;
   }
  }
  if(item.wisp!==undefined&&!isValidWisp(item.wisp))return undefined;
  if(item.revision!==undefined&&!(Number.isSafeInteger(item.revision)&&Number(item.revision)>0))return undefined;
  if(item.updatedAt!==undefined&&!isValidTimestamp(item.updatedAt))return undefined;
  seen.add(item.id);
  profiles.push({
   id:item.id,
   name:item.name,
   ...(typeof item.purpose==='string'&&item.purpose.trim()?{purpose:item.purpose}:{}),
   archived:item.archived,
   ...(item.photo!==undefined?{photo:item.photo}:{}),
   ...(itemMascot!==undefined?{mascot:itemMascot}:{}),
   ...(item.wisp!==undefined?{wisp:{variant:item.wisp.variant,palette:item.wisp.palette}}:{}),
   ...(typeof item.revision==='number'?{revision:item.revision}:{}),
   ...(item.updatedAt!==undefined?{updatedAt:item.updatedAt}:{}),
  });
 }
 return {
  profiles,
  bobPhoto:raw.bobPhoto,
  ...(bobMascot!==undefined?{bobMascot}:{}),
  bobEditable:raw.bobEditable,
  ...(raw.etag!==undefined?{etag:raw.etag}:{}),
  savedAt:raw.savedAt,
 };
}

type MemoryEntry<T>={backendId:string;data:T;fingerprint?:string};
let memoryGeneration=-1;
const overviewMemory=new Map<string,MemoryEntry<CachedOverviewResult>>();
const profilesMemory=new Map<string,MemoryEntry<CachedProfilesResult>>();

function syncMemoryGeneration(){
 const current=cacheGeneration();
 if(memoryGeneration!==current){
  memoryGeneration=current;
  overviewMemory.clear();
  profilesMemory.clear();
 }
}

function putMemory<T>(map:Map<string,MemoryEntry<T>>,key:string,entry:MemoryEntry<T>){
 map.delete(key);
 map.set(key,entry);
 while(map.size>MAX_MEMORY_SCOPES)map.delete(map.keys().next().value!);
}

export function peekOverviewCache(scope:SessionsCacheScope):CachedOverviewResult|undefined{
 syncMemoryGeneration();
 return overviewMemory.get(overviewCacheKey(scope))?.data;
}

export async function readOverviewCache(scope:SessionsCacheScope):Promise<CachedOverviewResult|undefined>{
 syncMemoryGeneration();
 const key=overviewCacheKey(scope);
 const hot=overviewMemory.get(key);
 if(hot)return hot.data;
 const generation=cacheGeneration();
 const raw=await readChatListCache(key);
 if(!raw||generation!==cacheGeneration())return undefined;
 try{
  const parsed=JSON.parse(raw);
  const result=parseOverviewEnvelope(parsed,scope);
  if(!result||generation!==cacheGeneration())return undefined;
  syncMemoryGeneration();
  const {savedAt:_savedAt,...rest}=parsed as Record<string,unknown>;
  putMemory(overviewMemory,key,{backendId:scope.backendId,data:result,fingerprint:JSON.stringify(rest)});
  return result;
 }catch{
  return undefined;
 }
}

export async function writeOverviewCache(
 scope:SessionsCacheScope,
 input:{sessions:AgentSession[];next?:string;etag?:string;allIdle?:boolean},
 generation=cacheGeneration(),
):Promise<void>{
 if(generation!==cacheGeneration())return;
 syncMemoryGeneration();
 const key=overviewCacheKey(scope);
 const allIdle=input.allIdle??input.sessions.every(s=>s.status==='idle'&&s.agents.every(a=>a.status==='idle'));
 const built=serializeOverview(scope,input.sessions,input.next,input.etag,allIdle,Date.now());
 const existing=overviewMemory.get(key);
 putMemory(overviewMemory,key,{backendId:scope.backendId,data:built.cached,fingerprint:built.fingerprint});
 if(existing?.fingerprint===built.fingerprint)return;
 await writeChatListCache(key,built.serialized,generation);
}

export function peekProfilesCache(scope:ProfilesCacheScope):CachedProfilesResult|undefined{
 syncMemoryGeneration();
 return profilesMemory.get(profilesCacheKey(scope))?.data;
}

export async function readProfilesCache(scope:ProfilesCacheScope):Promise<CachedProfilesResult|undefined>{
 syncMemoryGeneration();
 const key=profilesCacheKey(scope);
 const hot=profilesMemory.get(key);
 if(hot)return hot.data;
 const generation=cacheGeneration();
 const raw=await readChatListCache(key);
 if(!raw||generation!==cacheGeneration())return undefined;
 try{
  const parsed=JSON.parse(raw);
  const result=parseProfilesEnvelope(parsed,scope);
  if(!result||generation!==cacheGeneration())return undefined;
  syncMemoryGeneration();
  const {savedAt:_savedAt,...rest}=parsed as Record<string,unknown>;
  putMemory(profilesMemory,key,{backendId:scope.backendId,data:result,fingerprint:JSON.stringify(rest)});
  return result;
 }catch{
  return undefined;
 }
}

export async function writeProfilesCache(
 scope:ProfilesCacheScope,
 input:{profiles:CachedCarouselProfile[];bobPhoto:string|null|undefined;bobMascot?:AgentMascot|null;bobEditable:boolean;etag?:string},
 generation=cacheGeneration(),
):Promise<void>{
 if(generation!==cacheGeneration())return;
 syncMemoryGeneration();
 const key=profilesCacheKey(scope);
 const built=serializeProfiles(scope,input.profiles,input.bobPhoto,input.bobMascot,input.bobEditable,input.etag,Date.now());
 if(!built)return;
 const existing=profilesMemory.get(key);
 putMemory(profilesMemory,key,{backendId:scope.backendId,data:built.cached,fingerprint:built.fingerprint});
 if(existing?.fingerprint===built.fingerprint)return;
 await writeChatListCache(key,built.serialized,generation);
}

export async function clearBackendSessionsCache(backendId:string):Promise<void>{
 if(!backendId)return;
 for(const [key,entry] of overviewMemory)if(entry.backendId===backendId)overviewMemory.delete(key);
 for(const [key,entry] of profilesMemory)if(entry.backendId===backendId)profilesMemory.delete(key);
 await removeChatListCachePrefix(overviewPrefix(backendId));
 await removeChatListCachePrefix(profilesPrefix(backendId));
 syncMemoryGeneration();
}

export function samePresentation(a?:SessionPresentation,b?:SessionPresentation):boolean{
 if(a===b)return true;
 if(!a||!b)return false;
 return a.agentName===b.agentName
  &&a.wisp.variant===b.wisp.variant
  &&a.wisp.palette===b.wisp.palette
  &&a.profileId===b.profileId
  &&a.builtin===b.builtin
  &&a.photo===b.photo
  &&sameAgentMascot(a.mascot,b.mascot)
  &&a.updatedAt===b.updatedAt
  &&a.preview===b.preview
  &&a.replyPreview===b.replyPreview
  &&a.replyUpdatedAt===b.replyUpdatedAt;
}

export function sameSession(a:AgentSession,b:AgentSession):boolean{
 if(a===b)return true;
 if(a.conversationId!==b.conversationId||a.title!==b.title||a.status!==b.status||a.pinned!==b.pinned||a.archived!==b.archived||a.trashed!==b.trashed||a.readOnly!==b.readOnly)return false;
 if(a.agents.length!==b.agents.length)return false;
 for(let i=0;i<a.agents.length;i++){
  const x=a.agents[i],y=b.agents[i];
  if(x.conversationId!==y.conversationId||x.name!==y.name||x.status!==y.status)return false;
 }
 return samePresentation(a.presentation,b.presentation);
}

/** Reconcile incoming sessions against previous rows, preserving object identity
 * for unchanged rows and array identity when the list is completely unchanged. */
export function reconcileSessions(previous:AgentSession[],incoming:AgentSession[]):AgentSession[]{
 if(previous.length===0&&incoming.length===0)return previous;
 const byId=new Map<number,AgentSession>();
 for(const item of previous)byId.set(item.conversationId,item);
 let sameOrder=previous.length===incoming.length;
 const next=incoming.map((item,index)=>{
  const existing=byId.get(item.conversationId);
  const resolved=existing&&sameSession(existing,item)?existing:item;
  if(sameOrder&&previous[index]!==resolved)sameOrder=false;
  return resolved;
 });
 return sameOrder?previous:next;
}

export function sameCarouselProfile(a:CachedCarouselProfile,b:CachedCarouselProfile):boolean{
 if(a===b)return true;
 return a.id===b.id
  &&a.name===b.name
  &&a.purpose===b.purpose
  &&a.archived===b.archived
  &&a.photo===b.photo
  &&sameAgentMascot(a.mascot,b.mascot)
  &&a.revision===b.revision
  &&a.updatedAt===b.updatedAt
  &&a.wisp?.variant===b.wisp?.variant
  &&a.wisp?.palette===b.wisp?.palette;
}

export function reconcileProfiles<T extends CachedCarouselProfile>(previous:T[],incoming:T[]):T[]{
 if(previous.length===0&&incoming.length===0)return previous;
 const byId=new Map<string,T>();
 for(const item of previous)byId.set(item.id,item);
 let sameOrder=previous.length===incoming.length;
 const next=incoming.map((item,index)=>{
  const existing=byId.get(item.id);
  const resolved=existing&&sameCarouselProfile(existing,item)?existing:item;
  if(sameOrder&&previous[index]!==resolved)sameOrder=false;
  return resolved;
 });
 return sameOrder?previous:next;
}

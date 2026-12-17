import {HistoryPage} from '../../src/contracts';
import {extractSearchableEntry,makeExcerpt,MAX_EXTRACTED_TEXT_CHARS,MAX_SEARCH_QUERY_LENGTH,normalizeSearchTerms} from './message-search';
import {entryTimestamp} from './transcript-layout';
import type {AgentSession,SessionFilter} from './use-agent-overview';

export const CROSS_SESSION_PAGE_LIMIT=50;
export const CROSS_SESSION_PAGES_PER_BATCH=6;
export const CROSS_SESSION_MAX_PAGES_PER_SESSION=4;
export const CROSS_SESSION_MAX_TOTAL_PAGES=40;
export const CROSS_SESSION_MAX_TOTAL_ATTEMPTS=CROSS_SESSION_MAX_TOTAL_PAGES;
export const CROSS_SESSION_MAX_RESULTS=40;
export const CROSS_SESSION_MAX_QUERY_LENGTH=MAX_SEARCH_QUERY_LENGTH;
export const CROSS_SESSION_REQUEST_TIMEOUT_MS=12000;

export type CrossSessionHistoryRequest=(path:string,signal?:AbortSignal)=>Promise<unknown>;

export type CrossSessionErrorCode=
 |'timeout'
 |'auth'
 |'not_found'
 |'rate_limited'
 |'server'
 |'invalid_response'
 |'identity_mismatch'
 |'repeated_cursor'
 |'network'
 |'unknown';

export type CrossSessionErrorInfo={
 code:CrossSessionErrorCode;
 message:string;
 nextStep:string;
};

const ERROR_DESCRIPTIONS:Record<CrossSessionErrorCode,{message:string;nextStep:string}>={
 timeout:{
  message:'Request timed out',
  nextStep:'Check your workstation connection and try Search again.',
 },
 auth:{
  message:'Pairing or authorization rejected',
  nextStep:'Open Workstations to verify pairing, then try Search again.',
 },
 not_found:{
  message:'Session history not found',
  nextStep:'Refresh the session list and try Search again.',
 },
 rate_limited:{
  message:'Workstation busy (rate limited)',
  nextStep:'Wait a moment and try Search again.',
 },
 server:{
  message:'Workstation history error',
  nextStep:'Check the workstation backend and try Search again.',
 },
 invalid_response:{
  message:'Invalid history response',
  nextStep:'Try Search again or check that the workstation backend is up to date.',
 },
 identity_mismatch:{
  message:'History identity mismatch',
  nextStep:'Select the workstation again and retry Search.',
 },
 repeated_cursor:{
  message:'Repeated history cursor',
  nextStep:'Try Search again or open the chat directly.',
 },
 network:{
  message:'Workstation unreachable',
  nextStep:'Check that the workstation is online and connected, then try Search again.',
 },
 unknown:{
  message:'History could not be read',
  nextStep:'Check your workstation connection and try Search again.',
 },
};

class CrossSessionInternalError extends Error{
 readonly code:CrossSessionErrorCode;
 constructor(code:CrossSessionErrorCode){
  super(code);
  this.name='CrossSessionInternalError';
  this.code=code;
 }
}

export function describeCrossSessionError(code:CrossSessionErrorCode):CrossSessionErrorInfo{
 return {code,...ERROR_DESCRIPTIONS[code]};
}

/** Maps arbitrary transport/validation errors to a fixed, secret-safe error
 * code, message, and next step. Raw error strings are never returned. */
export function classifyCrossSessionError(error:unknown,timedOut=false):CrossSessionErrorInfo{
 if(timedOut)return describeCrossSessionError('timeout');
 if(error instanceof CrossSessionInternalError){
  return describeCrossSessionError(error.code);
 }
 if(error&&typeof error==='object'){
  const obj=error as {name?:unknown;status?:unknown;statusCode?:unknown;code?:unknown};
  if(obj.name==='ZodError')return describeCrossSessionError('invalid_response');
  const status=typeof obj.status==='number'?obj.status:typeof obj.statusCode==='number'?obj.statusCode:undefined;
  if(status===401||status===403)return describeCrossSessionError('auth');
  if(status===404)return describeCrossSessionError('not_found');
  if(status===429)return describeCrossSessionError('rate_limited');
  if(status!==undefined&&status>=500&&status<=599)return describeCrossSessionError('server');
 }
 const rawMessage=error instanceof Error?error.message:typeof error==='string'?error:'';
 if(/\b(?:401|403)\b|unauthoriz|forbidden|credential|pair again/i.test(rawMessage)){
  return describeCrossSessionError('auth');
 }
 if(/\b404\b|not found/i.test(rawMessage)){
  return describeCrossSessionError('not_found');
 }
 if(/\b429\b|too many requests|rate limit/i.test(rawMessage)){
  return describeCrossSessionError('rate_limited');
 }
 if(/\b5\d\d\b|internal server error|bad gateway|service unavailable|gateway timeout/i.test(rawMessage)){
  return describeCrossSessionError('server');
 }
 if(/timed?\s*out|etimedout/i.test(rawMessage)){
  return describeCrossSessionError('timeout');
 }
 if(error instanceof TypeError||/network|offline|unreachable|failed to fetch|fetch failed|econn|enotfound|socket|dns/i.test(rawMessage)){
  return describeCrossSessionError('network');
 }
 return describeCrossSessionError('unknown');
}

export type CrossSessionMatch={
 id:string;
 backendId:string;
 conversationId:number;
 sessionTitle:string;
 agentName:string;
 entryId:number;
 role:'user'|'assistant';
 timestamp?:number;
 sessionUpdatedAt?:number;
 excerpt:string;
 readOnly?:boolean;
};

export type CrossSessionSessionProgress={
 session:AgentSession;
 cursor?:string;
 seenCursors:string[];
 pagesScanned:number;
 messagesScanned:number;
 longMessagesTruncated:number;
 exhausted:boolean;
 hasOlderUnsearched:boolean;
 errorCode?:CrossSessionErrorCode;
 error?:string;
};

export type CrossSessionSearchStatus='idle'|'scanning'|'done'|'cancelled'|'error';

export type CrossSessionSearchState={
 scope:string;
 backendId:string;
 filter:SessionFilter;
 query:string;
 terms:string[];
 sessions:CrossSessionSessionProgress[];
 nextRoundIndex:number;
 matches:CrossSessionMatch[];
 seenMatchIds:string[];
 pagesFetched:number;
 totalAttempts:number;
 messagesScanned:number;
 longMessagesTruncated:number;
 hasMoreSessions:boolean;
 resultCapReached:boolean;
 pageCapReached:boolean;
 status:CrossSessionSearchStatus;
 errorCode?:CrossSessionErrorCode;
 error?:string;
 errorNextStep?:string;
};

export type CrossSessionCoverageSummary={
 scannedSessions:number;
 totalListedSessions:number;
 unscannedSessions:number;
 sessionsWithOlderHistory:number;
 failedSessions:number;
 messagesScanned:number;
 pagesFetched:number;
 totalAttempts:number;
 longMessagesTruncated:number;
 hasMoreSessions:boolean;
 canContinue:boolean;
 coverageLine:string;
 caveats:string[];
 errorNextStep?:string;
};

const isActiveSession=(session:AgentSession)=>
 session.status==='working'||session.status==='stopping'||session.agents.some(agent=>agent.status==='working'||agent.status==='stopping');

/** Selects only eligible already-listed MAIN conversations for the active
 * filter. Never includes child/helper conversations or hidden/trashed sessions
 * outside the active filter. */
export function selectEligibleMainSessions(sessions:readonly AgentSession[],filter:SessionFilter):AgentSession[]{
 const unique=new Map<number,AgentSession>();
 for(const session of sessions){
  if(!Number.isSafeInteger(session.conversationId)||session.conversationId<=0)continue;
  if(filter==='all'&&(session.archived===true||session.trashed===true))continue;
  if(filter==='archived'&&(session.trashed===true||session.archived!==true))continue;
  if(filter==='trash'&&session.trashed!==true)continue;
  if(!unique.has(session.conversationId))unique.set(session.conversationId,session);
 }
 return Array.from(unique.values()).sort((a,b)=>
  Number(!!b.pinned)-Number(!!a.pinned)||
  Number(isActiveSession(b))-Number(isActiveSession(a))||
  (b.presentation?.updatedAt??0)-(a.presentation?.updatedAt??0),
 );
}

export function createCrossSessionSearch(params:{
 backendId:string;
 scope:string;
 filter:SessionFilter;
 query:string;
 sessions:readonly AgentSession[];
 hasMoreSessions:boolean;
}):CrossSessionSearchState{
 const query=params.query.slice(0,CROSS_SESSION_MAX_QUERY_LENGTH).trim();
 const terms=normalizeSearchTerms(query);
 const eligible=selectEligibleMainSessions(params.sessions,params.filter);
 return {
  scope:params.scope,
  backendId:params.backendId,
  filter:params.filter,
  query,
  terms,
  sessions:eligible.map(session=>({
   session,
   cursor:undefined,
   seenCursors:[],
   pagesScanned:0,
   messagesScanned:0,
   longMessagesTruncated:0,
   exhausted:false,
   hasOlderUnsearched:false,
   errorCode:undefined,
   error:undefined,
  })),
  nextRoundIndex:0,
  matches:[],
  seenMatchIds:[],
  pagesFetched:0,
  totalAttempts:0,
  messagesScanned:0,
  longMessagesTruncated:0,
  hasMoreSessions:params.hasMoreSessions,
  resultCapReached:false,
  pageCapReached:false,
  status:'idle',
  errorCode:undefined,
  error:undefined,
  errorNextStep:undefined,
 };
}

/** Removes sessions and matches that are no longer eligible under the active
 * filter (e.g. archived, trashed, or deleted by a background refresh). */
export function pruneCrossSessionSearchState(
 state:CrossSessionSearchState,
 sessions:readonly AgentSession[],
 hasMoreSessions:boolean,
):CrossSessionSearchState{
 const eligibleMap=new Map<number,AgentSession>();
 for(const session of selectEligibleMainSessions(sessions,state.filter)){
  eligibleMap.set(session.conversationId,session);
 }
 const nextSessions:CrossSessionSessionProgress[]=[];
 let longMessagesTruncated=0;
 for(const item of state.sessions){
  const current=eligibleMap.get(item.session.conversationId);
  if(!current)continue;
  nextSessions.push(current===item.session?item:{...item,session:current});
  longMessagesTruncated+=item.longMessagesTruncated;
 }
 const nextMatches:CrossSessionMatch[]=[];
 for(const match of state.matches){
  const current=eligibleMap.get(match.conversationId);
  if(!current)continue;
  nextMatches.push(
   current.title===match.sessionTitle&&current.readOnly===match.readOnly
    ?match
    :{...match,sessionTitle:current.title,readOnly:current.readOnly},
  );
 }
 const nextSeenMatchIds=state.seenMatchIds.filter(id=>{
  const convId=Number(id.split(':')[0]);
  return eligibleMap.has(convId);
 });
 const nextRoundIndex=nextSessions.length>0?state.nextRoundIndex%nextSessions.length:0;
 return {
  ...state,
  sessions:nextSessions,
  matches:nextMatches,
  seenMatchIds:nextSeenMatchIds,
  nextRoundIndex,
  longMessagesTruncated,
  hasMoreSessions,
  resultCapReached:nextMatches.length>=CROSS_SESSION_MAX_RESULTS,
 };
}

function sessionCanScanMore(entry:CrossSessionSessionProgress):boolean{
 return !entry.exhausted&&!entry.error&&entry.pagesScanned<CROSS_SESSION_MAX_PAGES_PER_SESSION;
}

export function canContinueCrossSessionSearch(state:CrossSessionSearchState):boolean{
 if(!state.terms.length)return false;
 if(state.resultCapReached||state.pageCapReached)return false;
 if(state.pagesFetched>=CROSS_SESSION_MAX_TOTAL_PAGES||state.totalAttempts>=CROSS_SESSION_MAX_TOTAL_ATTEMPTS)return false;
 return state.sessions.some(sessionCanScanMore);
}

export function summarizeCrossSessionCoverage(state:CrossSessionSearchState):CrossSessionCoverageSummary{
 const totalListedSessions=state.sessions.length;
 let scannedSessions=0;
 let unscannedSessions=0;
 let sessionsWithOlderHistory=0;
 let failedSessions=0;
 let firstErrorCode:CrossSessionErrorCode|undefined=state.errorCode;
 for(const item of state.sessions){
  if(item.pagesScanned>0)scannedSessions++;
  else if(!item.error)unscannedSessions++;
  if(item.hasOlderUnsearched)sessionsWithOlderHistory++;
  if(item.error){
   failedSessions++;
   if(!firstErrorCode&&item.errorCode)firstErrorCode=item.errorCode;
  }
 }
 const canContinue=canContinueCrossSessionSearch(state);
 const coverageLine=`Searched ${scannedSessions} of ${totalListedSessions} listed ${totalListedSessions===1?'session':'sessions'} · ${state.messagesScanned} ${state.messagesScanned===1?'message':'messages'}`;
 const caveats:string[]=[];
 if(state.hasMoreSessions){
  caveats.push('More sessions on this workstation are not loaded yet.');
 }
 if(unscannedSessions>0){
  caveats.push(`${unscannedSessions} listed ${unscannedSessions===1?'session is':'sessions are'} not searched yet.`);
 }
 if(sessionsWithOlderHistory>0){
  caveats.push(`Older messages not yet searched in ${sessionsWithOlderHistory} ${sessionsWithOlderHistory===1?'session':'sessions'}.`);
 }
 if(state.longMessagesTruncated>0){
  caveats.push(`Long messages are searched within the first ${MAX_EXTRACTED_TEXT_CHARS.toLocaleString('en-US')} characters (${state.longMessagesTruncated} ${state.longMessagesTruncated===1?'message':'messages'} affected).`);
 }
 if(state.resultCapReached){
  caveats.push(`Showing first ${CROSS_SESSION_MAX_RESULTS} matches — refine your search for narrower results.`);
 }else if(state.pageCapReached){
  caveats.push(`Scan limit reached (${CROSS_SESSION_MAX_TOTAL_ATTEMPTS} history requests).`);
 }
 if(failedSessions>0){
  caveats.push(`Could not search ${failedSessions} ${failedSessions===1?'session':'sessions'}.`);
 }
 const errorNextStep=state.errorNextStep??(firstErrorCode?describeCrossSessionError(firstErrorCode).nextStep:undefined);
 return {
  scannedSessions,
  totalListedSessions,
  unscannedSessions,
  sessionsWithOlderHistory,
  failedSessions,
  messagesScanned:state.messagesScanned,
  pagesFetched:state.pagesFetched,
  totalAttempts:state.totalAttempts,
  longMessagesTruncated:state.longMessagesTruncated,
  hasMoreSessions:state.hasMoreSessions,
  canContinue,
  coverageLine,
  caveats,
  errorNextStep,
 };
}

function pickNextSessionIndex(sessions:readonly CrossSessionSessionProgress[],startIndex:number):number{
 if(!sessions.length)return -1;
 const count=sessions.length;
 const base=((startIndex%count)+count)%count;
 for(let offset=0;offset<count;offset++){
  const idx=(base+offset)%count;
  if(sessionCanScanMore(sessions[idx]))return idx;
 }
 return -1;
}

/** Runs one bounded round-robin batch of authenticated history page fetches.
 * Never passes server-side crude `query` filtering; validates every page with
 * `HistoryPage.parse` and verifies `backendId` and `conversationId`. */
export async function runCrossSessionSearchBatch(
 initial:CrossSessionSearchState,
 requestHistory:CrossSessionHistoryRequest,
 options:{
  signal?:AbortSignal;
  onProgress?:(next:CrossSessionSearchState)=>void;
  batchSize?:number;
  timeoutMs?:number;
  isSessionEligible?:(conversationId:number)=>boolean;
 }={},
):Promise<CrossSessionSearchState>{
 const batchSize=Math.max(1,Math.min(options.batchSize??CROSS_SESSION_PAGES_PER_BATCH,CROSS_SESSION_MAX_TOTAL_ATTEMPTS));
 const timeoutMs=typeof options.timeoutMs==='number'&&Number.isFinite(options.timeoutMs)&&options.timeoutMs>0
  ?options.timeoutMs
  :CROSS_SESSION_REQUEST_TIMEOUT_MS;
 const signal=options.signal;

 if(!initial.terms.length||!initial.sessions.length){
  return {...initial,status:'done',errorCode:undefined,error:undefined,errorNextStep:undefined};
 }
 if(signal?.aborted){
  return {...initial,status:'cancelled'};
 }
 if(!canContinueCrossSessionSearch(initial)){
  return {...initial,status:'done'};
 }

 const sessions=initial.sessions.map(item=>({...item,seenCursors:[...item.seenCursors]}));
 const matches=[...initial.matches];
 const seenMatchIds=new Set(initial.seenMatchIds);
 let nextRoundIndex=initial.nextRoundIndex;
 let pagesFetched=initial.pagesFetched;
 let totalAttempts=initial.totalAttempts;
 let messagesScanned=initial.messagesScanned;
 let longMessagesTruncated=initial.longMessagesTruncated;
 let resultCapReached=initial.resultCapReached;
 let pageCapReached=initial.pageCapReached;
 let status:CrossSessionSearchStatus='scanning';
 let batchAttempts=0;

 const snapshot=(nextStatus:CrossSessionSearchStatus):CrossSessionSearchState=>({
  ...initial,
  sessions:sessions.map(item=>({...item,seenCursors:[...item.seenCursors]})),
  nextRoundIndex,
  matches:[...matches],
  seenMatchIds:Array.from(seenMatchIds),
  pagesFetched,
  totalAttempts,
  messagesScanned,
  longMessagesTruncated,
  resultCapReached,
  pageCapReached,
  status:nextStatus,
  errorCode:undefined,
  error:undefined,
  errorNextStep:undefined,
 });

 options.onProgress?.(snapshot('scanning'));

 while(batchAttempts<batchSize&&!resultCapReached&&!pageCapReached){
  if(signal?.aborted){
   status='cancelled';
   break;
  }
  if(pagesFetched>=CROSS_SESSION_MAX_TOTAL_PAGES||totalAttempts>=CROSS_SESSION_MAX_TOTAL_ATTEMPTS){
   pageCapReached=true;
   break;
  }
  const index=pickNextSessionIndex(sessions,nextRoundIndex);
  if(index<0)break;

  const target=sessions[index];
  nextRoundIndex=(index+1)%sessions.length;
  if(options.isSessionEligible&&!options.isSessionEligible(target.session.conversationId)){
   target.exhausted=true;
   continue;
  }
  batchAttempts++;
  totalAttempts++;

  const controller=new AbortController();
  let timedOut=false;
  const onAbort=()=>controller.abort();
  signal?.addEventListener('abort',onAbort,{once:true});
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
  let onControllerAbort:(()=>void)|undefined;

  try{
   const path=`chats/${target.session.conversationId}/history?limit=${CROSS_SESSION_PAGE_LIMIT}${target.cursor?`&cursor=${encodeURIComponent(target.cursor)}`:''}`;
   const raw=await new Promise<unknown>((resolve,reject)=>{
    onControllerAbort=()=>reject(new Error('Aborted'));
    if(controller.signal.aborted){
     onControllerAbort();
     return;
    }
    controller.signal.addEventListener('abort',onControllerAbort,{once:true});
    const req=Promise.resolve().then(()=>requestHistory(path,controller.signal));
    req.then(resolve,reject);
    req.catch(()=>{});
   });
   if(signal?.aborted){
    status='cancelled';
    break;
   }
   if(options.isSessionEligible&&!options.isSessionEligible(target.session.conversationId)){
    target.exhausted=true;
    continue;
   }
   const page=HistoryPage.parse(raw);
   if(page.backendId!==initial.backendId||page.conversationId!==target.session.conversationId){
    throw new CrossSessionInternalError('identity_mismatch');
   }
   if(page.next&&(page.next===target.cursor||target.seenCursors.includes(page.next))){
    throw new CrossSessionInternalError('repeated_cursor');
   }

   pagesFetched++;
   target.pagesScanned++;
   if(target.cursor)target.seenCursors.push(target.cursor);

   for(const item of page.items){
    const extracted=extractSearchableEntry(item);
    if(!extracted)continue;
    target.messagesScanned++;
    messagesScanned++;
    if(extracted.truncated){
     target.longMessagesTruncated++;
     longMessagesTruncated++;
    }
    const lower=extracted.text.toLowerCase();
    if(!initial.terms.every(term=>lower.includes(term)))continue;
    const matchId=`${target.session.conversationId}:${item.id}`;
    if(seenMatchIds.has(matchId))continue;
    if(matches.length>=CROSS_SESSION_MAX_RESULTS){
     resultCapReached=true;
     break;
    }
    seenMatchIds.add(matchId);
    matches.push({
     id:matchId,
     backendId:initial.backendId,
     conversationId:target.session.conversationId,
     sessionTitle:target.session.title,
     agentName:target.session.presentation?.agentName??'Bob',
     entryId:item.id,
     role:extracted.role,
     timestamp:entryTimestamp(item),
     sessionUpdatedAt:target.session.presentation?.updatedAt,
     excerpt:makeExcerpt(extracted.text,initial.terms),
     readOnly:target.session.readOnly,
    });
   }

   // Even when `page.items` is empty, continue paginating if a fresh `page.next`
   // cursor exists (e.g. a page contained only redacted/non-text entries).
   if(page.next){
    target.cursor=page.next;
    target.hasOlderUnsearched=true;
    target.exhausted=target.pagesScanned>=CROSS_SESSION_MAX_PAGES_PER_SESSION;
   }else{
    target.cursor=undefined;
    target.hasOlderUnsearched=false;
    target.exhausted=true;
   }
  }catch(error){
   if(signal?.aborted){
    status='cancelled';
    break;
   }
   const info=classifyCrossSessionError(error,timedOut);
   target.errorCode=info.code;
   target.error=info.message;
   target.exhausted=true;
  }finally{
   clearTimeout(timer);
   signal?.removeEventListener('abort',onAbort);
   if(onControllerAbort)controller.signal.removeEventListener('abort',onControllerAbort);
  }

  if(pagesFetched>=CROSS_SESSION_MAX_TOTAL_PAGES||totalAttempts>=CROSS_SESSION_MAX_TOTAL_ATTEMPTS){
   pageCapReached=true;
  }
  options.onProgress?.(snapshot('scanning'));
 }

 const finalStatus:CrossSessionSearchStatus=
  status==='cancelled'||signal?.aborted
   ?'cancelled'
   :sessions.length>0&&sessions.every(s=>!!s.error)&&matches.length===0
    ?'error'
    :'done';

 const finalState=snapshot(finalStatus);
 if(finalStatus==='error'){
  const info=describeCrossSessionError(sessions[0]?.errorCode??'unknown');
  finalState.errorCode=info.code;
  finalState.error=info.message;
  finalState.errorNextStep=info.nextStep;
 }
 options.onProgress?.(finalState);
 return finalState;
}

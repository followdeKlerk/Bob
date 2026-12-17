import type {ConversationId,EntryRecord} from '@earendil-works/pi-durable';
import {ChatMeta} from './documents.js';
import {redactSensitiveDetails} from './managed-agy-review.js';
import type {State} from './state.js';
import type {Runtime} from './runtime.js';
import {ctx} from './runtime.js';

const MAX_QUERY=200,MAX_RESULTS=10,SCAN_PAGES=4,SCAN_SIZE=50,MAX_CURRENT_ENTRIES=200,MAX_OTHER_ENTRIES=40,MAX_SNIPPET=240;
const RELATIVE_BOUND=/^(\d{1,4})([mhdw])$/;
const DATE_BOUND=/^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const UNIT_MS:Readonly<Record<string,number>>={m:60_000,h:3_600_000,d:86_400_000,w:604_800_000};
const QUOTED_TERMS=/"([^"]+)"|(\S+)/gu;
const NO_MATCH_HINT='No message holds all the words. Search again with fewer or shorter words.';

type Match={id:number;entryId?:number;title:string;timestamp:number;score:number;kind:string;snippet:string;role:string;current?:boolean};

const textFrom=(value:unknown):string=>{
 if(typeof value==='string')return value;
 if(Array.isArray(value))return value.map(textFrom).join(' ');
 if(value&&typeof value==='object'){
  const o=value as Record<string,unknown>;
  if(typeof o.text==='string')return o.text;
  if(typeof o.content==='string'||Array.isArray(o.content))return textFrom(o.content);
 }
 return '';
};

export function parseHistoryAfter(text:string|undefined,now=Date.now()):number|undefined{
 if(!text?.trim())return undefined;
 const clean=text.trim();
 if(clean.length>40)return undefined;
 const rel=RELATIVE_BOUND.exec(clean);
 if(rel){
  const unit=UNIT_MS[rel[2]??''];
  if(unit!==undefined)return now-Number(rel[1])*unit;
 }
 const date=DATE_BOUND.exec(clean);
 if(date){
  const day=new Date(Number(date[1]),Number(date[2])-1,Number(date[3]));
  if(day.getDate()===Number(date[3])&&day.getMonth()===Number(date[2])-1)return day.getTime();
  return undefined;
 }
 if(ISO_TIME.test(clean)){
  const parsed=Date.parse(clean);
  if(Number.isFinite(parsed))return parsed;
 }
 return undefined;
}

function parseTerms(q:string):string[]{
 const raw=[...q.toLocaleLowerCase().matchAll(QUOTED_TERMS)].flatMap(match=>{
  const phrase=(match[1]??'').trim();
  if(phrase)return [phrase];
  const token=(match[2]??'').replace(/^"+|"+$/gu,'').trim();
  return token.split(/[^\p{L}\p{N}_./-]+/u).filter(x=>x.length>1);
 });
 return [...new Set(raw)].slice(0,12);
}

function excerpt(text:string,queryTerms:string[]){
 const clean=redactSensitiveDetails(text).text.replace(/\s+/g,' ').trim();
 if(clean.length<=MAX_SNIPPET)return clean.slice(0,MAX_SNIPPET);
 const lower=clean.toLocaleLowerCase();let at=-1;
 for(const term of queryTerms){at=lower.indexOf(term);if(at>=0)break;}
 if(at<0)return clean.slice(0,MAX_SNIPPET-1)+'…';
 const start=Math.max(0,at-85),end=Math.min(clean.length,start+MAX_SNIPPET);
 return ((start?'…':'')+clean.slice(start,end)+(end<clean.length?'…':'')).slice(0,MAX_SNIPPET);
}

function entryTexts(entry:EntryRecord):{text:string;role:string;timestamp:number}[]{
 if(entry.kind==='pi.reset'||entry.kind==='bob.artifact')return [];
 const record=entry as EntryRecord&{model?:Array<{role?:string;content?:unknown;timestamp?:number}>;data?:unknown;createdAt?:number};
 const result:{text:string;role:string;timestamp:number}[]=[];
 const fallbackTs=Number(record.createdAt??(entry as {timestamp?:number}).timestamp??0);
 if(entry.kind==='bob.user'&&record.data&&typeof record.data==='object'){
  const t=textFrom((record.data as Record<string,unknown>).text);
  const ts=Number(record.model?.[0]?.timestamp??fallbackTs);
  if(t.trim())result.push({text:t,role:'user',timestamp:ts});
  return result;
 }
 for(const m of record.model??[]){
  if(m.role==='user'||m.role==='assistant'){
   const t=textFrom(m.content);
   if(t.trim())result.push({text:t,role:m.role,timestamp:Number(m.timestamp??fallbackTs)});
  }
 }
 return result;
}

function score(text:string,queryTerms:string[]){
 const lower=text.toLocaleLowerCase();let hits=0;
 for(const term of queryTerms)if(lower.includes(term))hits++;
 return hits/queryTerms.length;
}

async function scanSingleConversation(
 runtime:Runtime,
 conversationId:number,
 qterms:string[],
 maxEntries:number,
 afterMs:number|undefined,
 isCurrent:boolean,
):Promise<Match[]>{
 const id=conversationId as ConversationId;
 const [meta,chat]=await Promise.all([runtime.harness.snapshot(ChatMeta,id,ctx),runtime.harness.conversation(id,ctx)]);
 if(!chat)return [];
 const title=String(meta?.title??'Conversation');
 const entries=await chat.entries({order:'descending'},maxEntries,undefined,ctx);
 const matches:Match[]=[];
 for(const entry of entries.items as EntryRecord[]){
  let bestEntry:Match|undefined;
  for(const item of entryTexts(entry)){
   if(afterMs!==undefined&&item.timestamp>0&&item.timestamp<afterMs)continue;
   const s=score(item.text,qterms);
   if(s<=0)continue;
   const candidate:Match={
    id:conversationId,
    entryId:Number(entry.id),
    title,
    timestamp:item.timestamp,
    score:s,
    kind:entry.kind,
    snippet:excerpt(item.text,qterms),
    role:item.role,
    ...(isCurrent?{current:true}:{}),
   };
   if(!bestEntry||candidate.score>bestEntry.score||candidate.timestamp>bestEntry.timestamp)bestEntry=candidate;
  }
  if(bestEntry)matches.push(bestEntry);
 }
 if(!matches.length&&afterMs===undefined){
  const titleScore=score(title,qterms);
  if(titleScore>0){
   matches.push({id:conversationId,title,timestamp:0,score:titleScore,kind:'title',snippet:excerpt(title,qterms),role:'title',...(isCurrent?{current:true}:{})});
  }
 }
 return matches;
}

export async function searchHistory(
 runtime:Runtime,
 _state:State,
 input:{query?:string;limit?:number;conversationId?:number;originConversationId?:number;after?:string},
){
 if(!input.query?.trim())throw new Error('Provide a short search query. Empty searches are not allowed.');
 const query=input.query.trim().slice(0,MAX_QUERY),qterms=parseTerms(query);
 if(!qterms.length)throw new Error('Enter a search phrase with at least two letters or digits.');
 const afterMs=input.after!==undefined?parseHistoryAfter(input.after):undefined;
 if(input.after!==undefined&&afterMs===undefined){
  throw new Error('Invalid after filter. Use 24h, 7d, YYYY-MM-DD, or an ISO timestamp.');
 }
 const limit=Math.min(Math.max(1,input.limit??6),MAX_RESULTS);
 const results:Match[]=[];
 const seenConversations=new Set<number>();

 // 1. Always search the explicitly requested or current conversation first and deeply (up to 200 entries).
 const primaryId=input.conversationId??input.originConversationId;
 if(primaryId!==undefined&&primaryId!==Number(runtime.library.id)){
  seenConversations.add(primaryId);
  const currentMatches=await scanSingleConversation(runtime,primaryId,qterms,MAX_CURRENT_ENTRIES,afterMs,primaryId===input.originConversationId);
  currentMatches.sort((a,b)=>b.score-a.score||b.timestamp-a.timestamp||(b.entryId??0)-(a.entryId??0));
  results.push(...currentMatches.slice(0,input.conversationId!==undefined?limit:Math.min(limit,4)));
 }

 // 2. When not pinned to a single conversation, also scan other recent conversations.
 let cursor:import('@earendil-works/pi-durable').Cursor|undefined;
 if(input.conversationId===undefined){
  const otherBest=new Map<number,Match>();
  for(let pageNo=0;pageNo<SCAN_PAGES;pageNo++){
   const page=await runtime.harness.commit(tx=>tx.scanConversations({order:'descending'},SCAN_SIZE,cursor),ctx);
   for(const c of page.items){
    const cid=Number(c.id);
    if(c.id===runtime.library.id||seenConversations.has(cid))continue;
    seenConversations.add(cid);
    const matches=await scanSingleConversation(runtime,cid,qterms,MAX_OTHER_ENTRIES,afterMs,false);
    if(matches.length){
     matches.sort((a,b)=>b.score-a.score||b.timestamp-a.timestamp);
     otherBest.set(cid,matches[0]!);
    }
   }
   cursor=page.next;
   if(!cursor)break;
  }
  const otherSorted=[...otherBest.values()].sort((a,b)=>b.score-a.score||b.timestamp-a.timestamp||b.id-a.id);
  results.push(...otherSorted);
 }

 results.sort((a,b)=>Number(!!b.current)-Number(!!a.current)||b.score-a.score||b.timestamp-a.timestamp||b.id-a.id);
 const bounded=results.slice(0,limit);
 return {
  mode:'bounded-discovery',
  query,
  results:bounded,
  scannedConversationLimit:SCAN_PAGES*SCAN_SIZE,
  entriesPerConversationLimit:MAX_CURRENT_ENTRIES,
  limit,
  moreMayExist:!!cursor,
  ...(bounded.length===0&&qterms.length>1?{hint:NO_MATCH_HINT}:{}),
  detail:'Snippets only; call conversation_history with mode="page", a matching conversationId, and a narrow query to inspect committed history.',
 };
}

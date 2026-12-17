import type {ImageAttachmentRow} from './image-attachment-rows';
import {entryTimestamp} from './transcript-layout';
import {transcriptKey} from './message-outbox';

export type MessageSearchMatch={
 entryId:number;
 displayKey:string;
 index:number;
 role:'user'|'assistant';
 timestamp?:number;
 excerpt:string;
 localDelivery?:string;
};

export type MessageSearchResult={
 matches:MessageSearchMatch[];
 searchedCount:number;
 totalLoadedEntries:number;
 truncated:boolean;
 longMessagesTruncated:number;
};

const DEFAULT_LIMIT=50;
const EXCERPT_RADIUS=56;
export const MAX_SEARCH_QUERY_LENGTH=200;
export const MAX_EXTRACTED_TEXT_CHARS=24000;

export type SearchableEntryInput={
 id:number;
 kind:string;
 data?:unknown;
 model?:Array<{role?:string;content?:unknown;timestamp?:unknown}>;
 inlineSurfaceId?:string;
};

export type ExtractedSearchableEntry={
 role:'user'|'assistant';
 text:string;
 localDelivery?:string;
 truncated?:boolean;
};

export function normalizeSearchTerms(query:string):string[]{
 return query.slice(0,MAX_SEARCH_QUERY_LENGTH).trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function collapseWhitespace(value:string):string{
 const bounded=value.length>MAX_EXTRACTED_TEXT_CHARS?value.slice(0,MAX_EXTRACTED_TEXT_CHARS):value;
 return bounded.replace(/\s+/g,' ').trim();
}

function extractTextBlocks(value:unknown):string{
 if(typeof value==='string')return value;
 if(Array.isArray(value)){
  return value
   .map(block=>block&&typeof block==='object'&&(block as {type?:unknown}).type==='text'&&typeof (block as {text?:unknown}).text==='string'?(block as {text:string}).text:'')
   .filter(Boolean)
   .join(' ');
 }
 return '';
}

export function extractSearchableEntry(entry:SearchableEntryInput):ExtractedSearchableEntry|undefined{
 if(entry.inlineSurfaceId)return undefined;
 if(entry.kind==='bob.user'&&entry.data&&typeof entry.data==='object'){
  const data=entry.data as {text?:unknown;localDelivery?:unknown};
  if(typeof data.text!=='string')return undefined;
  const truncated=data.text.length>MAX_EXTRACTED_TEXT_CHARS;
  const text=collapseWhitespace(data.text);
  if(!text)return undefined;
  const localDelivery=entry.id<0&&typeof data.localDelivery==='string'?data.localDelivery:undefined;
  return {role:'user',text,localDelivery,...(truncated?{truncated:true}:{})};
 }
 if(entry.model?.length){
  const parts:string[]=[];
  let length=0;
  let truncated=false;
  for(const message of entry.model){
   if(message.role==='assistant'){
    const text=extractTextBlocks(message.content);
    if(text){
     parts.push(text);
     length+=text.length;
     if(length>MAX_EXTRACTED_TEXT_CHARS){
      truncated=true;
      break;
     }
    }
   }
  }
  const joined=parts.join(' ');
  if(joined.length>MAX_EXTRACTED_TEXT_CHARS)truncated=true;
  const text=collapseWhitespace(joined);
  if(text)return {role:'assistant',text,...(truncated?{truncated:true}:{})};
 }
 return undefined;
}

export function makeExcerpt(text:string,terms:string[]):string{
 if(text.length<=EXCERPT_RADIUS*2+12)return text;
 const lower=text.toLowerCase();
 let first=text.length;
 for(const term of terms){
  const pos=lower.indexOf(term);
  if(pos>=0&&pos<first)first=pos;
 }
 if(first>=text.length)first=0;
 const start=Math.max(0,first-EXCERPT_RADIUS);
 const end=Math.min(text.length,first+EXCERPT_RADIUS+(terms[0]?.length??0));
 const prefix=start>0?'…':'';
 const suffix=end<text.length?'…':'';
 return `${prefix}${text.slice(start,end).trim()}${suffix}`;
}

/** Searches only the already-loaded display entries for a single active chat.
 * Never infers or claims coverage beyond loaded history. */
export function searchLoadedMessages(
 entries:readonly ImageAttachmentRow[],
 query:string,
 options:{limit?:number}={},
):MessageSearchResult{
 const limit=options.limit??DEFAULT_LIMIT;
 const terms=normalizeSearchTerms(query);
 const matches:MessageSearchMatch[]=[];
 let searchedCount=0;
 let truncated=false;
 let longMessagesTruncated=0;

 for(let index=0;index<entries.length;index++){
  const entry=entries[index];
  const extracted=extractSearchableEntry(entry);
  if(!extracted)continue;
  searchedCount++;
  if(extracted.truncated)longMessagesTruncated++;
  if(!terms.length)continue;
  const lower=extracted.text.toLowerCase();
  if(!terms.every(term=>lower.includes(term)))continue;
  if(matches.length>=limit){
   truncated=true;
   continue;
  }
  matches.push({
   entryId:entry.id,
   displayKey:entry.displayKey??transcriptKey(entry),
   index,
   role:extracted.role,
   timestamp:entryTimestamp(entry),
   excerpt:makeExcerpt(extracted.text,terms),
   localDelivery:extracted.localDelivery,
  });
 }

 return {
  matches,
  searchedCount,
  totalLoadedEntries:entries.length,
  truncated,
  longMessagesTruncated,
 };
}

/** Re-resolves a search match by stable transcript identity rather than a stale
 * list index that may have shifted as messages stream or older history loads. */
export function resolveMessageSearchMatchIndex(
 entries:readonly ImageAttachmentRow[],
 match:Pick<MessageSearchMatch,'displayKey'|'entryId'>,
):number{
 const byKey=entries.findIndex(entry=>(entry.displayKey??transcriptKey(entry))===match.displayKey);
 if(byKey>=0)return byKey;
 return entries.findIndex(entry=>entry.id===match.entryId);
}

import {cacheGeneration,isHistoryCacheDisabled,readManagedCache,writeManagedCache} from './download-cache';

const MAX_HOT_HISTORY=24;

function validHistoryKey(key:string):boolean {
 return /^(history|history-pages):/.test(key);
}

export type HotHistoryCache={
 read:<T>(key:string)=>T|undefined;
 write:(key:string,value:unknown,generation?:number)=>void;
};

/** Instance-scoped synchronous in-memory LRU cache for recently opened chats
 * (Pi and ACP), fenced by the download-cache generation so clears, unpair and
 * opt-out invalidate it immediately without leaking across App remounts. */
export function createHotHistoryCache():HotHistoryCache {
 const entries=new Map<string,{generation:number;value:unknown}>();
 return {
  read<T>(key:string):T|undefined {
   if(!validHistoryKey(key)||isHistoryCacheDisabled())return undefined;
   const entry=entries.get(key);
   if(!entry)return undefined;
   const current=cacheGeneration();
   if(entry.generation!==current){
    entries.clear();
    return undefined;
   }
   entries.delete(key);
   entries.set(key,entry);
   return entry.value as T;
  },
  write(key:string,value:unknown,generation=cacheGeneration()):void {
   if(!validHistoryKey(key)||isHistoryCacheDisabled()||generation!==cacheGeneration())return;
   if(entries.size>0){
    const first=entries.values().next().value;
    if(first&&first.generation!==generation)entries.clear();
   }
   entries.delete(key);
   entries.set(key,{generation,value});
   while(entries.size>MAX_HOT_HISTORY){
    const oldest=entries.keys().next().value;
    if(oldest===undefined)break;
    entries.delete(oldest);
   }
  },
 };
}

/** Cache failure is never a reason to skip reconnecting to authoritative stored history. */
export function readHistoryCache(key:string):Promise<string|undefined> {
 return validHistoryKey(key)?readManagedCache(key):Promise.resolve(undefined);
}
/** Small rows avoid Android's single-row limits. Publish only after every chunk was saved.
 * Async producers must pass the generation captured before their work was admitted. */
export function writeHistoryCache(key:string,value:string,generation=cacheGeneration()):Promise<void> {
 return validHistoryKey(key)?writeManagedCache(key,value,generation):Promise.resolve();
}

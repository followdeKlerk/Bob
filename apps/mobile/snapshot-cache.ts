type Entry={id:number;kind?:string;model?:unknown[];data?:unknown;mobilePresentation?:unknown;mobileReply?:unknown};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
/** Fast structural equality for JSON snapshot values. Short-circuits on the
 * first differing primitive/key without allocating JSON strings for large payloads. */
export function sameSnapshotValue(a:unknown,b:unknown):boolean{
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)){
  if(!Array.isArray(b)||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(!sameSnapshotValue(a[i],b[i]))return false;
  return true;
 }
 if(Array.isArray(b))return false;
 const ka=Object.keys(a),kb=Object.keys(b);
 if(ka.length!==kb.length)return false;
 const ra=a as Record<string,unknown>,rb=b as Record<string,unknown>;
 for(let i=0;i<ka.length;i++){
  const key=ka[i]!;
  if(!Object.prototype.hasOwnProperty.call(rb,key)||!sameSnapshotValue(ra[key],rb[key]))return false;
 }
 return true;
}
const same=sameSnapshotValue;
const sameFields=(a:Record<string,unknown>,b:Record<string,unknown>)=>{
 const kb=Object.keys(b);
 if(Object.keys(a).length!==kb.length)return false;
 for(let i=0;i<kb.length;i++){const key=kb[i]!;if(a[key]!==b[key])return false;}
 return true;
};
/** Server display projections may change while stored entry IDs do not. */
export function reusePresentedEntry<T extends Entry>(previous:T|undefined,next:T):T{
 if(!previous)return next;
 // Drop an old cached encoded-image payload as soon as its server presentation
 // arrives. Compare only the tiny marker, never stringify multi-megabyte images.
 if(!same(previous.mobilePresentation,next.mobilePresentation)||!same(previous.mobileReply,next.mobileReply))return next;
 if(previous.kind==='bob.memory-status'&&next.kind==='bob.memory-status'&&!previous.model?.length&&!next.model?.length&&!same(previous.data,next.data))return next;
 return previous;
}
/** Durable entry IDs are immutable, but receipt presentation is refreshed.
 * Identical heartbeats also retain live-doc,
 * tool-output and work identities instead of remeasuring the chat every 3s.
 * Inputs are immutable JSON snapshots, never locally edited draft objects. */
export function reuseSnapshotEntries<T extends {entries:Entry[]}>(previous:T|undefined,next:T):T{
 if(!previous)return next;
 const prevEntries=previous.entries,nextEntries=next.entries;
 let known:Map<number,Entry>|undefined;
 let allSame=nextEntries.length===prevEntries.length;
 let entries:Entry[]=new Array(nextEntries.length);
 for(let i=0;i<nextEntries.length;i++){
  const entry=nextEntries[i]!;
  let prev=i<prevEntries.length&&prevEntries[i]!.id===entry.id?prevEntries[i]:undefined;
  if(!prev){
   if(!known){
    known=new Map<number,Entry>();
    for(let j=0;j<prevEntries.length;j++)known.set(prevEntries[j]!.id,prevEntries[j]!);
   }
   prev=known.get(entry.id);
  }
  const reused=reusePresentedEntry(prev,entry);
  entries[i]=reused;
  if(allSame&&reused!==prevEntries[i])allSame=false;
 }
 if(allSame)entries=prevEntries;
 const before=previous as Record<string,unknown>,result={...next,entries} as Record<string,unknown>;
 for(const key of Object.keys(next)){
  if(key==='entries')continue;
  const value=result[key];
  if(key==='docs'&&record(value)&&record(before.docs)){
   const docs={...value};for(const id of Object.keys(docs)){
    if(same(before.docs[id],docs[id]))docs[id]=before.docs[id];
    else if(id==='pi.live'&&record(before.docs[id])&&record(docs[id])){
     // Text tokens replace pi.live, but unchanged tool/nested-tool state need
     // not invalidate the recorded-history projection. Never resurrect removed fields.
     const prior=before.docs[id] as Record<string,unknown>,live={...docs[id] as Record<string,unknown>};
     for(const field of ['tools','nestedTools'])if(Object.hasOwn(live,field)&&same(prior[field],live[field]))live[field]=prior[field];
     docs[id]=live;
    }
   }
   result.docs=sameFields(before.docs,docs)?before.docs:sameFields(value,docs)?value:docs;
  }else if(same(before[key],value))result[key]=before[key];
 }
 return (sameFields(before,result)?previous:result) as T;
}

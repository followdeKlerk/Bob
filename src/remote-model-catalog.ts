// Pi's MIT remote-catalog design: see THIRD_PARTY_NOTICES.md. Pinned SDK only.
import {compile, obj, str, bool, int, opt, oneOf, arr, lit} from '@earendil-works/pi-schema';
import {ModelCostSchema, ThinkingLevelMapSchema, ModelInputLimitsSchema, ModelPromptCacheSchema} from '@earendil-works/pi-ai/providers/model-schema';
import {OpenAIResponsesCompatSchema, OpenAICompletionsCompatSchema, AnthropicMessagesCompatSchema} from '@earendil-works/pi-ai/providers/compat-schema';
import {formatUserAgent, type Model, type ModelsStore, type ModelsStoreEntry, type Provider} from '@earendil-works/pi-ai';
import type {State} from './state.js';

export const CATALOG_TTL=4*60*60*1000;
const MAX_BYTES=2*1024*1024, MAX_MODELS=2000;
const validators=new Map([
 ['openai-responses',OpenAIResponsesCompatSchema],['openai-completions',OpenAICompletionsCompatSchema],['anthropic-messages',AnthropicMessagesCompatSchema],
].map(([api,compat])=>[api,compile(obj({
 id:str({minLength:1,maxLength:256}),name:str({minLength:1,maxLength:256}),provider:str(),api:lit(api as string),baseUrl:str(),
 type:opt(lit('chat')),reasoning:bool(),input:arr(oneOf(['text','image']),{minItems:1,maxItems:2}),
 cost:ModelCostSchema,contextWindow:int({minimum:1,maximum:100000000}),maxTokens:int({minimum:1,maximum:10000000}),
 thinkingLevelMap:opt(ThinkingLevelMapSchema),compat:opt(compat as typeof OpenAIResponsesCompatSchema),
 inputLimits:opt(ModelInputLimitsSchema),promptCache:opt(ModelPromptCacheSchema),
}))]));

/** No arbitrary endpoints, model headers, unknown APIs/types, or future schema fields. */
export function parseCatalog(provider:Provider,value:unknown):Model<any>[] {
 const rows=Array.isArray(value)?value:undefined;
 if(!rows||rows.length>MAX_MODELS)throw Error('Invalid catalog');
 const supported=new Set(provider.getModels().map(m=>m.api+'\0'+m.baseUrl));
 const models=new Map<string,Model<any>>();
 for(const row of rows){
  if(!row||typeof row!=='object')continue;
  const m=row as Model<any>;
  if(m.provider!==provider.id||!supported.has(m.api+'\0'+m.baseUrl)||!validators.get(m.api)?.check(m))continue;
  // SDK schemas validate primitive types; also reject nonfinite/extreme nested metadata.
  const json=JSON.stringify(m);
  if(json.length>32768||/[\u0000-\u001f]/.test(m.id)||Object.values(m.thinkingLevelMap??{}).some(v=>typeof v==='string'&&v.length>64))continue;
  models.set(m.id,structuredClone(m));
 }
 if(rows.length&&!models.size)throw Error('No compatible catalog models');
 return [...models.values()];
}
const key=(id:string)=>'remoteModelCatalog.v1.'+id;
export function catalogStore(state:State):ModelsStore {
 return {
  async read(id,{signal}={}){if(signal?.aborted)return;return state.get<ModelsStoreEntry>(key(id));},
  async write(id,entry,{signal}={}){if(!signal?.aborted)state.set(key(id),entry);},
  async delete(id,{signal}={}){if(!signal?.aborted)state.delete(key(id));},
 };
}
export type CatalogOptions={fetch?:typeof fetch;now?:()=>number};
export function withRemoteCatalog(provider:Provider,stored:unknown,options:CatalogOptions={}):Provider {
 const now=options.now??Date.now,request=options.fetch??fetch;
 let dynamic:readonly Model<any>[]=[];
 const restore=(entry:unknown)=>{
  try{
   if(!entry||typeof entry!=='object')return undefined;
   const e=entry as ModelsStoreEntry;
   if(JSON.stringify(e).length>MAX_BYTES)return undefined;
   const models=parseCatalog(provider,e.models);
   return {models,lastModified:Number.isFinite(e.lastModified)?e.lastModified:undefined,
    checkedAt:typeof e.checkedAt==='number'&&Number.isFinite(e.checkedAt)&&e.checkedAt>=0&&e.checkedAt<=now()?e.checkedAt:undefined,
    etag:typeof e.etag==='string'&&e.etag.length<512&&!/[\r\n]/.test(e.etag)?e.etag:undefined};
  }catch{return undefined;}
 };
 dynamic=restore(stored)?.models??[];
 const merged=()=>[...new Map([...provider.getModels(),...dynamic].map(m=>[m.id,m])).values()];
 return {...provider,getModels:merged,getAllModels:()=>[...(provider.getAllModels?.()??provider.getModels()).filter(m=>m.type!==undefined&&m.type!=='chat'),...merged()],refreshModelsAuth:'configured',
  async refreshModels(context){
   const previous=restore(context.stored);
   if(previous&&!await context.publish({update:()=>{dynamic=previous.models;}}))return;
   if(!context.allowNetwork||context.signal.aborted)return;
   if(!context.force&&previous?.checkedAt!==undefined&&now()-previous.checkedAt<CATALOG_TTL)return;
   const signal=AbortSignal.any([context.signal,AbortSignal.timeout(4000)]);
   try{
    const url=new URL('https://pi.dev/api/models/providers/'+encodeURIComponent(provider.id));
    url.searchParams.set('types','chat,image,classifier');
    const response=await request(url,{signal,redirect:'error',credentials:'omit',headers:{accept:'application/json',
     'User-Agent':formatUserAgent({userAgent:'detailed',version:'1.5.1'}),
     ...(previous?.models.length&&previous.etag?{'if-none-match':previous.etag}:{})}});
    if(signal.aborted)return;
    if(response.status===304&&previous?.models.length){await context.publish({persist:{...previous,checkedAt:now()}});return;}
    if(!response.ok)throw Error('Catalog unavailable');
    if(Number(response.headers.get('content-length')??0)>MAX_BYTES)throw Error('Catalog too large');
    if(!response.body)throw Error('Missing catalog');
    const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
    try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES)throw Error('Catalog too large');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
    const fetched=parseCatalog(provider,JSON.parse(Buffer.concat(chunks).toString('utf8')));
    // Keep previously advertised selections if upstream temporarily omits them.
    const models=[...new Map([...(previous?.models??[]),...fetched].map(m=>[m.id,m])).values()];
    if(models.length>MAX_MODELS)throw Error('Catalog too large');
    const modified=Date.parse(response.headers.get('last-modified')??'');
    const etag=response.headers.get('etag');
    const entry:ModelsStoreEntry={models,checkedAt:now(),lastModified:Number.isFinite(modified)?modified:0,
     etag:etag&&etag.length<512&&!/[\r\n]/.test(etag)?etag:undefined};
    if(!signal.aborted)await context.publish({persist:entry,update:()=>{dynamic=models;}});
   }catch{
    // Retain last-good data, with bounded retry cadence independent of availability.
    // Failure never overwrites freshness or the last valid ETag/body.
   }
  },
 };
}

import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {z} from 'zod';
import {createProvider} from '@earendil-works/pi-ai/models';
import {openAICompletionsApi} from '@earendil-works/pi-ai/api/openai-completions.lazy';
import type {Model} from '@earendil-works/pi-ai';

// This file is deliberately read from private backend state, never from a chat or model response.
const entry=z.object({
 id:z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/),name:z.string().trim().min(1).max(100),
 model:z.string().trim().min(1).max(200),baseUrl:z.string().max(1024),
 contextWindow:z.number().int().min(1024).max(10000000),maxTokens:z.number().int().min(1).max(1000000),
}).strict().superRefine((v,ctx)=>{
 try{const u=new URL(v.baseUrl);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.search||u.hash||u.pathname!=='/v1')throw Error();}
 catch{ctx.addIssue({code:'custom',message:'Local endpoint must be http://127.0.0.1:PORT/v1'});}
 if(v.maxTokens>v.contextWindow)ctx.addIssue({code:'custom',message:'maxTokens exceeds contextWindow'});
});
const config=z.array(entry).max(20).superRefine((items,ctx)=>{if(new Set(items.map(i=>i.id)).size!==items.length)ctx.addIssue({code:'custom',message:'Duplicate local model id'});});
export type LocalModelConfig=z.infer<typeof entry>;
export function readLocalModels(dir:string):LocalModelConfig[]{
 try{return config.parse(JSON.parse(readFileSync(join(dir,'local-models.json'),'utf8')));}
 catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw new Error('Invalid local-models.json; local models not loaded',{cause:e});}
}
export function localModelProvider(c:LocalModelConfig){
 c=entry.parse(c);const provider='bob-local-'+c.id;
 const model:Model<'openai-completions'>={id:c.model,name:c.name,provider,api:'openai-completions',baseUrl:c.baseUrl,
  reasoning:false,input:['text'],contextWindow:c.contextWindow,maxTokens:c.maxTokens,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},
  compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false}};
 return createProvider({id:provider,name:c.name,baseUrl:c.baseUrl,models:[model],
  auth:{apiKey:{name:'Local keyless server',async check(){return {type:'api_key'};},async resolve(){return {auth:{apiKey:'bob-local'}};}}},api:openAICompletionsApi()});
}

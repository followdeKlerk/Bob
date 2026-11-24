import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {defineDoc,type Conversation} from '@earendil-works/pi-durable';
import {getSupportedThinkingLevels,type Models} from '@earendil-works/pi-ai/models';
import {ctx} from './runtime.js';
import {HttpError} from './errors.js';
import {AgentPhoto} from './agent-photo.js';

// These are stable storage values, not UI assets. Extend additively when the UI supports more.
export const WISP_VARIANTS=['classic','spark','orbit'] as const;
export const WISP_PALETTES=['neutral','sage','sand','blue','rose'] as const;
const Id=z.string().uuid();
const Revision=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER-1);
const Route=z.object({provider:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/).refine(s=>!s.startsWith('bob-ad-')),model:z.string().trim().min(1).max(200),reasoning:z.enum(['off','minimal','low','medium','high','xhigh','max']).optional()}).strict();
export const AgentProfileValue=z.object({
 name:z.string().trim().min(1).max(80).refine(s=>!/[\r\n]/.test(s)),
 purpose:z.string().trim().min(1).max(240).refine(s=>!/[\r\n]/.test(s)),
 instructions:z.string().max(20000),
 wisp:z.object({variant:z.enum(WISP_VARIANTS),palette:z.enum(WISP_PALETTES)}).strict(),
 // Omitted means the workstation default. No credentials or endpoints are stored here.
 route:Route.optional(),
 photo:AgentPhoto.nullable().optional(),
}).strict();
export type AgentProfileValue=z.infer<typeof AgentProfileValue>;
export type AgentProfile=AgentProfileValue & {id:string;revision:number;archived:boolean;updatedAt:number};
export type AgentCatalogueEntry=Pick<AgentProfile,'id'|'name'|'purpose'>;
type Book={profiles:Record<string,AgentProfile>;bobPhoto?:{revision:number;photo:string|null}};
export const AgentProfiles=defineDoc<Book>({kind:'bob.agent-profiles',version:1,scope:'conversation',history:'latest',fork:'initial',initial:()=>({profiles:{}}),checkpointWhen:()=>true});
export const MAX_AGENT_PROFILES=200; // Includes archived profiles.
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
export function validateAgentProfile(input:unknown):AgentProfileValue{return AgentProfileValue.parse(input);}
export const AGENT_ROUTE_TIMEOUT_MS=3000;
type RouteProof={model:string;expiresAt:number}|undefined;
/** Availability is an external operation: never call this on the Durable commit line. */
export async function validateAgentProfileRoute(value:AgentProfileValue,models?:Models):Promise<RouteProof>{
 if(!value.route)return;
 if(!models)throw new HttpError(400,'Model registry required for an explicit route');
 const {provider,model,reasoning}=value.route;
 const found=models.getModel(provider,model);
 if(!found || (reasoning&&!getSupportedThinkingLevels(found).includes(reasoning)))throw new HttpError(400,'Unknown model or unsupported reasoning');
 const controller=new AbortController();
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('deadline'));},AGENT_ROUTE_TIMEOUT_MS);});
  const available=await Promise.race([models.getAvailable(provider,{signal:controller.signal}),timeout]);
  if(!available.some(item=>item.provider===provider&&item.id===model))throw new HttpError(400,'Model is not available');
  return {model:JSON.stringify(found),expiresAt:Date.now()+AGENT_ROUTE_TIMEOUT_MS};
 }catch(error){if(error instanceof HttpError)throw error;throw new HttpError(400,'Model availability cannot be checked');}
 finally{if(timer)clearTimeout(timer);}
}
/** A proof is short-lived and bound to the exact synchronous model catalog entry. */
export function checkAgentRouteProof(value:AgentProfileValue,models:Models|undefined,proof:RouteProof):void{
 if(!value.route)return;
 const model=models?.getModel(value.route.provider,value.route.model);
 if(!proof||Date.now()>proof.expiresAt||!model||JSON.stringify(model)!==proof.model)throw new HttpError(409,'Model availability changed; retry');
}
export type MutationFence=()=>void;
const noFence:MutationFence=()=>{};
export async function listAgentProfiles(library:Conversation):Promise<AgentProfile[]>{
 return library.commit(async tx=>clone(Object.values((await tx.doc(AgentProfiles,library.id)).profiles)),ctx);
}
export async function agentCatalogue(library:Conversation):Promise<AgentCatalogueEntry[]>{
 return library.commit(async tx=>Object.values((await tx.doc(AgentProfiles,library.id)).profiles).filter(p=>!p.archived).map(p=>({id:p.id,name:p.name,purpose:p.purpose})),ctx);
}
/** Detached plain JSON suitable for a launch snapshot; archived profiles cannot launch. */
export async function readAgentForLaunch(library:Conversation,id:unknown):Promise<AgentProfile>{
 const key=Id.parse(id);
 return library.commit(async tx=>{const p=(await tx.doc(AgentProfiles,library.id)).profiles[key];if(!p||p.archived)throw new HttpError(404,'Agent profile not found');return clone(p);},ctx);
}
export async function createAgentProfile(library:Conversation,input:unknown,models?:Models,fence:MutationFence=noFence):Promise<AgentProfile>{
 const value=validateAgentProfile(input),proof=await validateAgentProfileRoute(value,models);
 return library.commit(async tx=>{const book=await tx.doc(AgentProfiles,library.id);if(Object.keys(book.profiles).length>=MAX_AGENT_PROFILES)throw new HttpError(409,'Agent profile limit reached');const id=randomUUID();const profile:AgentProfile={...value,id,revision:1,archived:false,updatedAt:Date.now()};checkAgentRouteProof(value,models,proof);book.profiles[id]=profile;fence();return clone(profile);},ctx);
}
export async function updateAgentProfile(library:Conversation,id:unknown,expectedRevision:unknown,input:unknown,models?:Models,fence:MutationFence=noFence):Promise<AgentProfile>{
 const key=Id.parse(id),revision=Revision.parse(expectedRevision),value=validateAgentProfile(input),proof=await validateAgentProfileRoute(value,models);
 return library.commit(async tx=>{const book=await tx.doc(AgentProfiles,library.id),old=book.profiles[key];if(!old)throw new HttpError(404,'Agent profile not found');if(old.revision!==revision)throw new HttpError(409,'Agent profile revision conflict');const profile:AgentProfile={...value,...(value.photo===undefined&&old.photo!==undefined?{photo:old.photo}:{}),id:key,revision:old.revision+1,archived:old.archived,updatedAt:Date.now()};checkAgentRouteProof(value,models,proof);book.profiles[key]=profile;fence();return clone(profile);},ctx);
}
export async function archiveAgentProfile(library:Conversation,id:unknown,expectedRevision:unknown,archived:unknown,fence:MutationFence=noFence):Promise<AgentProfile>{
 const key=Id.parse(id),revision=Revision.parse(expectedRevision),flag=z.boolean().parse(archived);
 return library.commit(async tx=>{const book=await tx.doc(AgentProfiles,library.id),old=book.profiles[key];if(!old)throw new HttpError(404,'Agent profile not found');if(old.revision!==revision)throw new HttpError(409,'Agent profile revision conflict');const profile:AgentProfile={...old,archived:flag,revision:old.revision+1,updatedAt:Date.now()};book.profiles[key]=profile;fence();return clone(profile);},ctx);
}
export async function deleteAgentProfile(library:Conversation,id:unknown,expectedRevision:unknown):Promise<void>{
 const key=Id.parse(id),revision=Revision.parse(expectedRevision);
 await library.commit(async tx=>{const book=await tx.doc(AgentProfiles,library.id),old=book.profiles[key];if(!old)throw new HttpError(404,'Agent profile not found');if(old.revision!==revision)throw new HttpError(409,'Agent profile revision conflict');delete book.profiles[key];},ctx);
}

/** Additive library preference: old books need no migration; old clients leave it untouched. */
export async function readBobPhoto(library:Conversation):Promise<{revision:number;photo:string|null}>{
 return library.commit(async tx=>clone((await tx.doc(AgentProfiles,library.id)).bobPhoto??{revision:0,photo:null}),ctx);
}
export async function updateBobPhoto(library:Conversation,expectedRevision:unknown,photo:unknown,fence:MutationFence=noFence):Promise<{revision:number;photo:string|null}>{
 const revision=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1).parse(expectedRevision),value=AgentPhoto.nullable().parse(photo);
 return library.commit(async tx=>{const book=await tx.doc(AgentProfiles,library.id),old=book.bobPhoto??{revision:0,photo:null};if(old.revision!==revision)throw new HttpError(409,'Bob picture revision conflict');book.bobPhoto={revision:revision+1,photo:value};fence();return clone(book.bobPhoto);},ctx);
}

import {defineExtension,defineTool,type ConversationId,type Harness,type TaskId,type Tx} from '@earendil-works/pi-durable';
import type {Models} from '@earendil-works/pi-ai/models';
import * as schema from '@earendil-works/pi-schema';
import {z} from 'zod';
import {proveAcpTool} from './acp-authority.js';
import type {CatalogueAuthorization} from './agent-catalogue.js';
import {MASCOT_BODIES,MASCOT_EYES,MASCOT_HATS,MASCOT_PALETTES,safeAgentMascot} from './agent-mascot.js';
import {AgentProfiles,WISP_PALETTES,WISP_VARIANTS,archiveAgentProfile,createAgentProfile,updateAgentProfile,type AgentProfile} from './agent-profiles.js';
import {pruneUnusedAgentPhotos} from './agent-profile-start.js';

const ACTIONS=['list','get','create','update','archive'] as const;
const REASONING=['off','minimal','low','medium','high','xhigh','max'] as const;

function buildParameters(){
 const MascotSchema=schema.obj({
  body:schema.union(MASCOT_BODIES.map(v=>schema.lit(v))),
  eyes:schema.union(MASCOT_EYES.map(v=>schema.lit(v))),
  hat:schema.union(MASCOT_HATS.map(v=>schema.lit(v))),
  palette:schema.union(MASCOT_PALETTES.map(v=>schema.lit(v))),
 },{open:false});

 const WispSchema=schema.obj({
  variant:schema.union(WISP_VARIANTS.map(v=>schema.lit(v))),
  palette:schema.union(WISP_PALETTES.map(v=>schema.lit(v))),
 },{open:false});

 const RouteSchema=schema.obj({
  provider:schema.str({minLength:1,maxLength:64}),
  model:schema.str({minLength:1,maxLength:200}),
  reasoning:schema.opt(schema.union(REASONING.map(v=>schema.lit(v)))),
 },{open:false});

 return schema.obj({
  action:schema.union(ACTIONS.map(v=>schema.lit(v))),
  id:schema.opt(schema.str({format:'uuid'})),
  expectedRevision:schema.opt(schema.int({minimum:1})),
  includeArchived:schema.opt(schema.bool()),
  name:schema.opt(schema.str({minLength:1,maxLength:80})),
  purpose:schema.opt(schema.str({minLength:1,maxLength:240})),
  instructions:schema.opt(schema.str({maxLength:20000})),
  wisp:schema.opt(WispSchema),
  mascot:schema.opt(schema.union([MascotSchema,schema.nul()])),
  route:schema.opt(schema.union([RouteSchema,schema.nul()])),
  clearPhoto:schema.opt(schema.bool()),
  archived:schema.opt(schema.bool()),
 },{open:false});
}

function presentProfile(profile:AgentProfile,includeInstructions:boolean){
 const mascot=safeAgentMascot(profile.mascot);
 return {
  id:profile.id,
  name:profile.name,
  purpose:profile.purpose,
  ...(includeInstructions?{instructions:profile.instructions}:{}),
  wisp:{variant:profile.wisp.variant,palette:profile.wisp.palette},
  ...(mascot?{mascot:{body:mascot.body,eyes:mascot.eyes,hat:mascot.hat,palette:mascot.palette}}:{}),
  ...(profile.route?{route:{provider:profile.route.provider,model:profile.route.model,...(profile.route.reasoning?{reasoning:profile.route.reasoning}:{})}}:{}),
  hasPhoto:Boolean(profile.photo),
  revision:profile.revision,
  archived:profile.archived,
  updatedAt:profile.updatedAt,
 };
}

async function assertOwnerAuthority(tx:Tx,source:ConversationId,task:TaskId,authorize:CatalogueAuthorization){
 const acp=await proveAcpTool(tx,source,task,'agent_profile');
 if(acp)return;
 await authorize(tx,source,task);
}

/** Owner-authorized saved Agent profile management (list, get, create, update, archive).
 * Rejects peer, scheduled, review, and child/subagent runs. Never returns raw base64 photos. */
export function createAgentProfileExtension(
 harness:Harness|(()=>Harness),
 library:ConversationId|(()=>ConversationId),
 authorize:CatalogueAuthorization,
 models?:Models,
){
 if(typeof authorize!=='function')throw Error('Agent profile authorization is required');
 return defineExtension({
  name:'bob.agent-profile',
  tools:[defineTool({
   name:'agent_profile',
   replay:'unsafe',
   executionMode:'sequential',
   description:'Manage local saved Agent profiles for the owner: list, get (includes instructions for auditing), create, update, or archive. Requires an active owner-initiated root conversation; unavailable to subagents, peers, or scheduled runs.',
   parameters:buildParameters(),
   execute:async(rawArgs,api,context)=>{
    const args=rawArgs as Record<string,any>;
    const h=typeof harness==='function'?harness():harness;
    const libId=typeof library==='function'?library():library;
    const action=z.enum(ACTIONS).parse(args.action);

    // Verify owner authority before reading or mutating anything.
    await h.commit(tx=>assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize),context);

    if(action==='list'){
     const includeArchived=Boolean(args.includeArchived);
     const profiles=await h.commit(async tx=>{
      await assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize);
      const book=await tx.doc(AgentProfiles,libId);
      return Object.values(book.profiles)
       .filter(p=>includeArchived||!p.archived)
       .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
       .map(p=>presentProfile(p,false));
     },context);
     return {output:[{type:'text' as const,text:JSON.stringify({profiles})}]};
    }

    if(action==='get'){
     const id=z.string().uuid().parse(args.id);
     const profile=await h.commit(async tx=>{
      await assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize);
      const found=(await tx.doc(AgentProfiles,libId)).profiles[id];
      if(!found)throw Error('Agent profile not found');
      return presentProfile(found,true);
     },context);
     return {output:[{type:'text' as const,text:JSON.stringify({profile})}]};
    }

    const libConv=await h.conversation(libId,context);
    if(!libConv)throw Error('Agent library unavailable');

    if(action==='create'){
     const input={
      name:z.string().trim().min(1).max(80).parse(args.name),
      purpose:z.string().trim().min(1).max(240).parse(args.purpose),
      instructions:typeof args.instructions==='string'?args.instructions:'',
      wisp:args.wisp??{variant:'classic',palette:'sage'},
      ...(args.mascot!==undefined?{mascot:args.mascot}:{}),
      ...(args.route!==undefined&&args.route!==null?{route:args.route}:{}),
     };
     await h.commit(tx=>assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize),context);
     const created=await createAgentProfile(libConv,input,models);
     return {output:[{type:'text' as const,text:JSON.stringify({profile:presentProfile(created,true)})}]};
    }

    if(action==='update'){
     const id=z.string().uuid().parse(args.id);
     const expectedRevision=z.number().int().min(1).parse(args.expectedRevision);
     const current=await h.commit(async tx=>{
      await assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize);
      const found=(await tx.doc(AgentProfiles,libId)).profiles[id];
      if(!found)throw Error('Agent profile not found');
      return JSON.parse(JSON.stringify(found)) as AgentProfile;
     },context);
     const nextMascot=args.mascot!==undefined?args.mascot:current.mascot;
     const nextRoute=args.route===null?undefined:args.route!==undefined?args.route:current.route;
     const shouldClearPhoto=Boolean(args.clearPhoto)||(args.mascot!==undefined&&args.mascot!==null);
     const input={
      name:args.name!==undefined?args.name:current.name,
      purpose:args.purpose!==undefined?args.purpose:current.purpose,
      instructions:args.instructions!==undefined?args.instructions:current.instructions,
      wisp:args.wisp!==undefined?args.wisp:current.wisp,
      ...(shouldClearPhoto?{photo:null}:{}),
      ...(nextMascot!==undefined?{mascot:nextMascot}:{}),
      ...(nextRoute!==undefined?{route:nextRoute}:{}),
     };
     await h.commit(tx=>assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize),context);
     const updated=await updateAgentProfile(libConv,id,expectedRevision,input,models);
     void pruneUnusedAgentPhotos(h,libId,updated.id).catch(()=>{});
     return {output:[{type:'text' as const,text:JSON.stringify({profile:presentProfile(updated,true)})}]};
    }

    // action === 'archive'
    const id=z.string().uuid().parse(args.id);
    const expectedRevision=z.number().int().min(1).parse(args.expectedRevision);
    const archived=z.boolean().parse(args.archived??true);
    await h.commit(tx=>assertOwnerAuthority(tx,api.conversationId,api.taskId,authorize),context);
    const updated=await archiveAgentProfile(libConv,id,expectedRevision,archived);
    return {output:[{type:'text' as const,text:JSON.stringify({profile:presentProfile(updated,false)})}]};
   },
  })],
 });
}

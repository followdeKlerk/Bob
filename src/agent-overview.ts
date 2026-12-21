import {LiveDoc,type ConversationId,type Cursor,type Harness,type HarnessInspection,type LiveState} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {ChatMeta} from './documents.js';
import {AgentStartSnapshot} from './agent-profile-start.js';
import {AgentProfiles,type AgentProfile,type AgentProfileValue} from './agent-profiles.js';
import {safeAgentMascot,type AgentMascot} from './agent-mascot.js';
import {Subagents} from './subagents.js';
import {AgentRunLedger} from './agent-run-ledger.js';
import {SessionUI} from './session-controls.js';
import {isRetired} from './retired-chat-profile.js';
import {decodeCursor,encodeCursor} from './pagination.js';
import type {State} from './state.js';

export type AgentStatus='working'|'stopping'|'idle'|'unknown';
export type AgentOverviewFilter='all'|'archived'|'trash';
export type AgentOverview={backendId:string;sessions:{conversationId:ConversationId;title:string;status:AgentStatus;agents:{name:string;conversationId:ConversationId;status:AgentStatus}[];pinned?:boolean;archived?:boolean;trashed?:boolean;readOnly?:boolean;presentation?:{agentName:string;wisp:AgentProfileValue['wisp'];profileId?:string;builtin?:boolean;photo?:string|null;mascot?:AgentMascot;updatedAt?:number;preview?:string;replyPreview?:string;replyUpdatedAt?:number}}[];next?:string};
const purpose='agent-overview:v1';
const SESSION_PREVIEW_WINDOW=12;
export const AGENT_OVERVIEW_PAGE_SIZE=30;
const active=(status:AgentStatus)=>status==='working'||status==='stopping';

function extractAssistantReplyPreview(content:unknown):string|undefined{
 let raw='';
 if(typeof content==='string'){
  raw=content;
 }else if(Array.isArray(content)){
  const parts:string[]=[];
  for(const block of content){
   if(block&&typeof block==='object'&&!Array.isArray(block)&&(block as {type?:unknown}).type==='text'&&typeof (block as {text?:unknown}).text==='string'){
    parts.push((block as {text:string}).text);
   }
  }
  raw=parts.join(' ');
 }
 if(!raw)return undefined;
 const cleaned=raw
  .slice(0,2048)
  .replace(/```[\s\S]*?```/g,' ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
  .replace(/^[ \t]*#{1,6}[ \t]+/gm,'')
  .replace(/^[ \t]*>[ \t]?/gm,'')
  .replace(/[*_`~]+/g,'')
  .replace(/\s+/g,' ')
  .trim();
 if(!cleaned)return undefined;
 return Array.from(cleaned).slice(0,160).join('');
}

/** Default summary reads only; opt-in reads a bounded recent window per root, never context.
 * No scheduling or document writes.
 * Inspection is shared across every root and child in this request. Missing child
 * records and registry entries pointing outside the parent's ownership are omitted.
 */
export async function agentOverview(state:State,h:Harness,libraryId:ConversationId,token:string|null,filter?:AgentOverviewFilter,presentation=false):Promise<AgentOverview>{
 // Legacy overview includes archived roots with active work. Explicit Sessions
 // filters are strict UI-state partitions, with independent pagination scopes.
 const baseScope=filter?`${purpose}:${filter}`:purpose;
 const scope=presentation?`${baseScope}:presentation`:baseScope;
 let cursor:Cursor|undefined=decodeCursor(state,scope,token);
 const inspection=await h.inspect(ctx),sessions:AgentOverview['sessions']=[];
 const profilesBook=presentation?await h.snapshot(AgentProfiles,libraryId,ctx):undefined;
 const bobSnapshot=profilesBook?.bobPhoto??(presentation?{revision:0,photo:null}:undefined);
 async function status(id:ConversationId):Promise<AgentStatus>{
  return conversationAgentStatus(inspection,id,await h.snapshot(LiveDoc,id,ctx));
 }
 // Each native batch is no bigger than the remaining OUTPUT capacity. Thus its
 // cursor never advances past unreturned roots, even after many owned children.
 // Ten batches bound raw scanning to 300; sparse pages may still have `next`.
 for(let batches=0;batches<10&&sessions.length<AGENT_OVERVIEW_PAGE_SIZE;batches++){
  const page=await h.commit(tx=>tx.scanConversations({order:'descending'},AGENT_OVERVIEW_PAGE_SIZE-sessions.length,cursor),ctx);
  const resolved=await Promise.all(page.items.map(async record=>{
   if(record.id===libraryId||record.owner)return undefined;
   const [ui,readOnly]=await Promise.all([h.snapshot(SessionUI,record.id,ctx),isRetired(h,record.id)]);
   if(filter==='trash'?!ui?.trashed:ui?.trashed)return undefined;
   if(filter==='all'&&ui?.archived||filter==='archived'&&!ui?.archived)return undefined;
   if(readOnly&&!filter)return undefined;
   const [meta,registry,rootStatus,saved,display]=await Promise.all([
    h.snapshot(ChatMeta,record.id,ctx),
    h.snapshot(Subagents,record.id,ctx),
    status(record.id),
    !readOnly&&!ui?.trashed?savedAgentsForChat(h,record.id,inspection):Promise.resolve([]),
    presentation?sessionPresentation(h,record.id,readOnly||!!ui?.trashed,libraryId,bobSnapshot?.photo,bobSnapshot?.mascot??null,profilesBook?.profiles):Promise.resolve(undefined),
   ]);
   const agents:AgentOverview['sessions'][number]['agents']=[];
   // Retired histories are inert; trash is a history list, not a helper view.
   for(const [name,agent] of Object.entries(readOnly||ui?.trashed?{}:registry?.agents??{})){
    const child=await h.commit(tx=>tx.conversation(agent.conversationId),ctx);
    if(!child||child.id===libraryId||child.owner?.conversationId!==record.id||await isRetired(h,child.id))continue;
    const childUI=await h.snapshot(SessionUI,child.id,ctx);
    if(childUI?.trashed)continue;
    const childStatus=await status(child.id);
    if(childUI?.archived&&!active(childStatus))continue;
    agents.push({name,conversationId:child.id,status:childStatus});
   }
   agents.push(...saved);
   if(!filter&&ui?.archived&&!active(rootStatus)&&!agents.some(agent=>active(agent.status)))return undefined;
   return {conversationId:record.id,title:meta?.title??'New chat',status:rootStatus,agents,...(display?{presentation:display}:{}),...(filter?{pinned:!!ui?.pinned,archived:!!ui?.archived,trashed:!!ui?.trashed,readOnly}:ui?.pinned?{pinned:true}:{})};
  }));
  for(const item of resolved)if(item)sessions.push(item);
  cursor=page.next;
  if(!cursor)break;
 }
 return {backendId:state.id,sessions,next:encodeCursor(state,scope,cursor)};
}
/** Only an explicit owner entry proves provenance. Native pi.user can be a
 * system/peer delivery, and assistant entries can answer those deliveries; neither
 * is safe to summarize here. Read a small recent window so a completed reply
 * doesn't hide the owner's preview. Never fall through to older pages. */
export async function sessionPresentation(h:Harness,id:ConversationId,restricted:boolean,libraryId?:ConversationId,cachedBobPhoto?:string|null,cachedBobMascot?:AgentMascot|null,cachedProfiles?:Record<string,AgentProfile>):Promise<NonNullable<AgentOverview['sessions'][number]['presentation']>>{
 const profile=(await h.snapshot(AgentStartSnapshot,id,ctx))?.profile;
 const liveProfile=profile?(cachedProfiles?cachedProfiles[profile.id]:libraryId?(await h.snapshot(AgentProfiles,libraryId,ctx))?.profiles[profile.id]:undefined):undefined;
 const avatarSource=liveProfile??profile;
 const profileMascot=avatarSource?safeAgentMascot(avatarSource.mascot):undefined;
 const profilePhoto=!profileMascot&&avatarSource?.photo?avatarSource.photo:undefined;
 const result:NonNullable<AgentOverview['sessions'][number]['presentation']>=profile
  ?{agentName:profile.name,wisp:{variant:profile.wisp.variant,palette:profile.wisp.palette},profileId:profile.id,...(profilePhoto?{photo:profilePhoto}:{}),...(profileMascot?{mascot:profileMascot}:{})}
  :{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'}};
 if(!profile&&libraryId){
  const bob=cachedBobPhoto!==undefined||cachedBobMascot!==undefined
   ?{photo:cachedBobPhoto,mascot:cachedBobMascot}
   :(await h.snapshot(AgentProfiles,libraryId,ctx))?.bobPhoto;
  const bobMascot=safeAgentMascot(bob?.mascot);
  if(bobMascot)result.mascot=bobMascot;
  else if(bob?.photo)result.photo=bob.photo;
 }
 if(restricted)return result;
 const chat=await h.conversation(id,ctx);
 for(const entry of (await chat?.entries({order:'descending'},SESSION_PREVIEW_WINDOW,undefined,ctx))?.items??[]){
  if(entry.conversationId!==id)continue;
  const message=entry.model?.length===1?entry.model[0]:undefined;
  const validTimestamp=typeof message?.timestamp==='number'&&Number.isFinite(message.timestamp)&&message.timestamp>0?message.timestamp:undefined;
  if(result.updatedAt===undefined&&((entry.kind==='pi.assistant'&&message?.role==='assistant')||(entry.kind==='bob.user'&&message?.role==='user'))&&validTimestamp!==undefined)result.updatedAt=validTimestamp;
  if(entry.kind==='pi.assistant'&&message?.role==='assistant'&&result.replyPreview===undefined){
   const stopReason=(message as {stopReason?:unknown}).stopReason;
   if(stopReason!=='error'&&stopReason!=='aborted'){
    const replyText=extractAssistantReplyPreview(message.content);
    if(replyText){
     result.replyPreview=replyText;
     if(validTimestamp!==undefined)result.replyUpdatedAt=validTimestamp;
    }
   }
  }
  if(entry.kind==='bob.user'&&result.preview===undefined){
   const data=entry.data;
   if(data&&typeof data==='object'&&!Array.isArray(data)&&typeof data.text==='string'){
    const text=data.text.slice(0,1024).replace(/\s+/g,' ').trim();
    if(text)result.preview=Array.from(text).slice(0,160).join('');
   }
  }
  if(result.preview!==undefined&&result.replyPreview!==undefined&&result.updatedAt!==undefined)break;
 }
 return result;
}
export async function savedAgentsForChat(h:Harness,rootId:ConversationId,inspection:Awaited<ReturnType<Harness['inspect']>>):Promise<AgentOverview['sessions'][number]['agents']>{
 const root=(await h.snapshot(AgentRunLedger,rootId,ctx))?.root;
 if(!root||root.conversation!==rootId||await isRetired(h,rootId))return [];
 const candidates=Object.values(root.edges).filter(e=>e.depth===1&&e.parent===rootId&&e.child!==undefined&&e.anchor!==undefined);
 const agents:AgentOverview['sessions'][number]['agents']=[];
 for(const edge of candidates){
  const id=edge.child!;
  const native=await h.commit(async tx=>({child:await tx.conversation(id),anchor:await tx.task(edge.anchor!)}),ctx);
  if(native.child?.owner?.conversationId!==rootId||native.child.owner.taskId!==edge.anchor||native.anchor?.kind!=='bob.agent-run-anchor'||native.anchor.conversationId!==rootId||await isRetired(h,id))continue;
  const [meta,ui,live]=await Promise.all([h.snapshot(ChatMeta,id,ctx),h.snapshot(SessionUI,id,ctx),h.snapshot(LiveDoc,id,ctx)]);
  if(ui?.trashed)continue;
  const activity=conversationAgentStatus(inspection,id,live);
  const reporter=inspection.tasks.find(t=>t.record.id===edge.reporter);
  const status=activity==='idle'&&edge.status==='attached'&&reporter?.record.state.status!=='terminal'&&reporter?(root.stopping?'stopping':'working'):activity;
  if(!ui?.archived||active(status))agents.push({name:meta?.title??'Saved Agent',conversationId:id,status});
 }
 return agents;
}
/** Shared by overview and live snapshot/SSE presentation: background watchers
 * never indicate work or stopping, and passive writes never indicate a run. */
export function conversationAgentStatus(inspection:HarnessInspection,id:ConversationId,live:Readonly<LiveState>|undefined):AgentStatus{
 const tasks=inspection.tasks.filter(task=>task.record.conversationId===id&&!task.record.background);
 if(tasks.some(task=>task.record.abortRequested))return 'stopping';
 const pending=inspection.submissions.some(submission=>submission.conversationId===id&&submission.type!=='write'&&(submission.status==='queued'||submission.status==='placed'));
 if(live?.run||pending||tasks.some(task=>task.state.kind!=='blocked'))return 'working';
 return tasks.length?'unknown':'idle';
}

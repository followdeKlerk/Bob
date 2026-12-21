import {safeAgentMascot,type AgentMascot} from './agent-mascot';
import type {CachedCarouselProfile} from './sessions-cache';
import type {AgentSession,AgentStatus} from './use-agent-overview';

export type AgentRosterEntry={
 key:string;
 name:string;
 builtin:boolean;
 profileId?:string;
 editable:boolean;
 archivedProfile?:boolean;
 photo?:string|null;
 mascot?:AgentMascot|null;
 purpose?:string;
 subtitle?:string;
 hasReply:boolean;
 replyUpdatedAt?:number;
 status:AgentStatus;
 activeHelpers:number;
 pinned:boolean;
 readOnly:boolean;
 updatedAt?:number;
 primarySession?:AgentSession;
 otherSessions:AgentSession[];
};

const GENERIC_TITLES=new Set(['new chat','new conversation']);

const isWorking=(status:AgentStatus)=>status==='working'||status==='stopping';
const sessionActive=(session:AgentSession)=>isWorking(session.status)||session.agents.some(agent=>isWorking(agent.status));

function compareAgentSessions(a:AgentSession,b:AgentSession):number{
 const rootActiveDiff=Number(isWorking(b.status))-Number(isWorking(a.status));
 if(rootActiveDiff!==0)return rootActiveDiff;
 const activeDiff=Number(sessionActive(b))-Number(sessionActive(a));
 if(activeDiff!==0)return activeDiff;
 const pinDiff=Number(!!b.pinned)-Number(!!a.pinned);
 if(pinDiff!==0)return pinDiff;
 const timeDiff=(b.presentation?.updatedAt??0)-(a.presentation?.updatedAt??0);
 if(timeDiff!==0)return timeDiff;
 return b.conversationId-a.conversationId;
}

function resolveSubtitle(name:string,primary:AgentSession|undefined,purpose:string|undefined,builtin:boolean):{subtitle?:string;hasReply:boolean}{
 const cleanPurpose=purpose?.trim()||undefined;
 if(!primary)return {subtitle:cleanPurpose??(builtin?'Default agent':undefined),hasReply:false};
 const replyPreview=primary.presentation?.replyPreview?.trim();
 if(replyPreview)return {subtitle:replyPreview,hasReply:true};
 const preview=primary.presentation?.preview?.trim();
 if(preview)return {subtitle:preview,hasReply:false};
 const title=primary.title.trim();
 if(title&&!GENERIC_TITLES.has(title.toLowerCase())&&title.toLowerCase()!==name.trim().toLowerCase()){
  return {subtitle:title,hasReply:false};
 }
 return {subtitle:cleanPurpose,hasReply:false};
}

/** Build a deduplicated, one-row-per-agent roster from active sessions and
 * saved agent profiles. No active session is dropped: older sessions for an
 * agent remain attached in `otherSessions`, and sessions belonging to archived
 * or removed profiles still surface as their own rows. */
export function buildAgentRoster(
 sessions:readonly AgentSession[],
 profiles:readonly CachedCarouselProfile[],
 bobPhoto:string|null|undefined,
 bobEditable:boolean,
 bobMascot?:AgentMascot|null,
):AgentRosterEntry[]{
 const bobSessions:AgentSession[]=[];
 const byProfile=new Map<string,AgentSession[]>();

 for(const session of sessions){
  const profileId=session.presentation?.profileId;
  if(profileId){
   const list=byProfile.get(profileId);
   if(list)list.push(session);
   else byProfile.set(profileId,[session]);
  }else{
   bobSessions.push(session);
  }
 }

 const entries:AgentRosterEntry[]=[];

 // 1. Built-in Bob (always present in the roster).
 bobSessions.sort(compareAgentSessions);
 const bobPrimary=bobSessions[0];
 const bobActiveHelpers=bobPrimary?bobPrimary.agents.filter(a=>isWorking(a.status)).length:0;
 const bobSub=resolveSubtitle('Bob',bobPrimary,'Default agent',true);
 entries.push({
  key:'bob',
  name:'Bob',
  builtin:true,
  editable:bobEditable,
  photo:bobPhoto!==undefined?bobPhoto:bobPrimary?.presentation?.photo,
  mascot:bobMascot!==undefined?safeAgentMascot(bobMascot)??null:safeAgentMascot(bobPrimary?.presentation?.mascot),
  purpose:'Default agent',
  subtitle:bobSub.subtitle,
  hasReply:bobSub.hasReply,
  replyUpdatedAt:bobPrimary?.presentation?.replyUpdatedAt,
  status:bobPrimary?.status??'idle',
  activeHelpers:bobActiveHelpers,
  pinned:!!bobPrimary?.pinned,
  readOnly:!!bobPrimary?.readOnly,
  updatedAt:bobPrimary?.presentation?.updatedAt,
  primarySession:bobPrimary,
  otherSessions:bobSessions.slice(1),
 });

 // 2. Active (non-archived) saved agent profiles.
 const seenProfiles=new Set<string>();
 for(const profile of profiles){
  if(profile.archived)continue;
  seenProfiles.add(profile.id);
  const owned=(byProfile.get(profile.id)??[]).slice().sort(compareAgentSessions);
  const primary=owned[0];
  const activeHelpers=primary?primary.agents.filter(a=>isWorking(a.status)).length:0;
  const sub=resolveSubtitle(profile.name,primary,profile.purpose,false);
  entries.push({
   key:profile.id,
   name:profile.name,
   builtin:false,
   profileId:profile.id,
   editable:true,
   photo:profile.photo!==undefined?profile.photo:primary?.presentation?.photo,
   mascot:profile.mascot!==undefined?safeAgentMascot(profile.mascot)??null:safeAgentMascot(primary?.presentation?.mascot),
   purpose:profile.purpose,
   subtitle:sub.subtitle,
   hasReply:sub.hasReply,
   replyUpdatedAt:primary?.presentation?.replyUpdatedAt,
   status:primary?.status??'idle',
   activeHelpers,
   pinned:!!primary?.pinned,
   readOnly:!!primary?.readOnly,
   updatedAt:primary?.presentation?.updatedAt,
   primarySession:primary,
   otherSessions:owned.slice(1),
  });
 }

 // 3. Active sessions whose profile is archived or no longer present.
 for(const [profileId,owned] of byProfile){
  if(seenProfiles.has(profileId))continue;
  const sorted=owned.slice().sort(compareAgentSessions);
  const primary=sorted[0];
  if(!primary)continue;
  const archivedProfile=profiles.find(p=>p.id===profileId);
  const name=archivedProfile?.name??primary.presentation?.agentName??'Agent';
  const activeHelpers=primary.agents.filter(a=>isWorking(a.status)).length;
  const sub=resolveSubtitle(name,primary,archivedProfile?.purpose,false);
  entries.push({
   key:profileId,
   name,
   builtin:false,
   profileId,
   editable:false,
   archivedProfile:true,
   photo:archivedProfile?.photo!==undefined?archivedProfile.photo:primary.presentation?.photo,
   mascot:archivedProfile?.mascot!==undefined?safeAgentMascot(archivedProfile.mascot)??null:safeAgentMascot(primary.presentation?.mascot),
   purpose:archivedProfile?.purpose,
   subtitle:sub.subtitle,
   hasReply:sub.hasReply,
   replyUpdatedAt:primary.presentation?.replyUpdatedAt,
   status:primary.status,
   activeHelpers,
   pinned:!!primary.pinned,
   readOnly:!!primary.readOnly,
   updatedAt:primary.presentation?.updatedAt,
   primarySession:primary,
   otherSessions:sorted.slice(1),
  });
 }

 entries.sort((a,b)=>{
  const pinDiff=Number(b.pinned)-Number(a.pinned);
  if(pinDiff!==0)return pinDiff;
  const rootActiveDiff=Number(isWorking(b.status))-Number(isWorking(a.status));
  if(rootActiveDiff!==0)return rootActiveDiff;
  const activeDiff=Number(b.activeHelpers>0)-Number(a.activeHelpers>0);
  if(activeDiff!==0)return activeDiff;
  const hasSessionDiff=Number(!!b.primarySession)-Number(!!a.primarySession);
  if(hasSessionDiff!==0)return hasSessionDiff;
  if(a.primarySession&&b.primarySession){
   const timeDiff=(b.updatedAt??0)-(a.updatedAt??0);
   if(timeDiff!==0)return timeDiff;
   return b.primarySession.conversationId-a.primarySession.conversationId;
  }
  const builtinDiff=Number(b.builtin)-Number(a.builtin);
  if(builtinDiff!==0)return builtinDiff;
  return a.name.localeCompare(b.name,undefined,{sensitivity:'base'});
 });

 return entries;
}

export function filterAgentRoster(entries:readonly AgentRosterEntry[],query:string):AgentRosterEntry[]{
 const term=query.trim().toLowerCase();
 if(!term)return entries.slice();
 return entries.filter(entry=>{
  if(entry.name.toLowerCase().includes(term))return true;
  if(entry.purpose?.toLowerCase().includes(term))return true;
  if(entry.subtitle?.toLowerCase().includes(term))return true;
  if(entry.primarySession){
   if(entry.primarySession.title.toLowerCase().includes(term))return true;
   if(String(entry.primarySession.conversationId).includes(term))return true;
   if(entry.primarySession.presentation?.replyPreview?.toLowerCase().includes(term))return true;
   if(entry.primarySession.presentation?.preview?.toLowerCase().includes(term))return true;
  }
  return entry.otherSessions.some(session=>
   session.title.toLowerCase().includes(term)
   ||String(session.conversationId).includes(term)
   ||session.presentation?.replyPreview?.toLowerCase().includes(term)
   ||session.presentation?.preview?.toLowerCase().includes(term),
  );
 });
}

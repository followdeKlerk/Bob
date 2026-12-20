import {LiveDoc,type ConversationId,type Harness,type HarnessInspection} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {AgentProfiles,type AgentProfile} from './agent-profiles.js';
import {AgentStartSnapshot} from './agent-profile-start.js';
import {AgentRunLedger} from './agent-run-ledger.js';
import {DelegationChild} from './delegation.js';
import {Subagents} from './subagents.js';
import {SessionUI} from './session-controls.js';
import {isRetired} from './retired-chat-profile.js';
import {conversationAgentStatus,savedAgentsForChat,type AgentStatus} from './agent-overview.js';
import {validAgentPhoto,MAX_AGENT_PHOTO_BYTES} from './agent-photo.js';
import {safeAgentMascot,type AgentMascot} from './agent-mascot.js';

export type HelperPortrait={name:string;conversationId:ConversationId;status:AgentStatus;photo?:string;mascot?:AgentMascot};
export const MAX_HELPER_PORTRAITS=4;
// Four inline PNGs add at most 853,432 ASCII bytes (plus bounded identity JSON).
// Keep photos out of the unbounded legacy registries and overview list.
export const MAX_HELPER_PHOTO_CHARS=MAX_HELPER_PORTRAITS*('data:image/png;base64,'.length+Math.ceil(MAX_AGENT_PHOTO_BYTES/3)*4);
const active=(status:AgentStatus)=>status==='working'||status==='stopping';
const canonicalRole=(name:string|undefined)=>name&&/^(researcher|worker|reviewer)$/i.test(name)?name.toLowerCase():undefined;
/** No nicknames, run titles, fuzzy matching or stable user IDs. Duplicate active
 * canonical names fail closed even when only one duplicate has a picture. */
function uniqueRoleProfile(role:string|undefined,profiles:readonly AgentProfile[]):AgentProfile|undefined{
 const canonical=canonicalRole(role);
 if(!canonical)return;
 const matches=profiles.filter(profile=>!profile.archived&&canonicalRole(profile.name)===canonical);
 return matches.length===1?matches[0]:undefined;
}
export function uniqueRoleAvatar(role:string|undefined,profiles:readonly AgentProfile[]):string|undefined{
 return uniqueRoleProfile(role,profiles)?.photo??undefined;
}
export function uniqueRoleMascot(role:string|undefined,profiles:readonly AgentProfile[]):AgentMascot|undefined{
 return safeAgentMascot(uniqueRoleProfile(role,profiles)?.mascot);
}
/** Presentation only, on the already-authorized parent snapshot path. Never
 * exposes profile instructions/routes or a catalogue of workstation photos.
 * Child status is recomputed on every native/periodic snapshot, including idle.
 */
export async function helperPortraits(h:Harness,parent:ConversationId,library:ConversationId,inspection:HarnessInspection):Promise<HelperPortrait[]>{
 const ui=await h.snapshot(SessionUI,parent,ctx);
 if(ui?.trashed||await isRetired(h,parent))return [];
 const registry=await h.snapshot(Subagents,parent,ctx);
 const candidates:HelperPortrait[]=[];
 for(const [name,agent] of Object.entries(registry?.agents??{})){
  const child=await h.commit(tx=>tx.conversation(agent.conversationId),ctx);
  if(!child||child.id===library||child.owner?.conversationId!==parent||await isRetired(h,child.id))continue;
  if((await h.snapshot(SessionUI,child.id,ctx))?.trashed)continue;
  const status=conversationAgentStatus(inspection,child.id,await h.snapshot(LiveDoc,child.id,ctx));
  if(active(status))candidates.push({name,conversationId:child.id,status});
 }
 const saved=await savedAgentsForChat(h,parent,inspection);
 // A verified dispatch takes precedence over any accidental registry alias.
 const savedIds=new Set(saved.map(agent=>agent.conversationId));
 const visible=[...candidates.filter(agent=>!savedIds.has(agent.conversationId)),...saved.filter(agent=>active(agent.status))]
  .sort((a,b)=>a.conversationId-b.conversationId||a.name.localeCompare(b.name))
  .filter((agent,index,all)=>all.findIndex(other=>other.conversationId===agent.conversationId)===index)
  .slice(0,MAX_HELPER_PORTRAITS);
 let profiles:AgentProfile[]|undefined;
 const ledger=(await h.snapshot(AgentRunLedger,parent,ctx))?.root;
 const result:HelperPortrait[]=[];
 for(const agent of visible){
  let photo:string|undefined;
  let mascot:AgentMascot|undefined;
  if(savedIds.has(agent.conversationId)){
   // Membership/native owner+anchor were verified by savedAgentsForChat. Also
   // bind the immutable start snapshot to this edge's dispatched profile ID.
   const profile=(await h.snapshot(AgentStartSnapshot,agent.conversationId,ctx))?.profile;
   const edge=Object.values(ledger?.edges??{}).find(edge=>edge.depth===1&&edge.parent===parent&&edge.child===agent.conversationId);
   if(profile&&edge?.profile===profile.id){
    photo=profile.photo??undefined;
    mascot=safeAgentMascot(profile.mascot);
   }
  }else{
   const identity=await h.snapshot(DelegationChild,agent.conversationId,ctx);
   // A profile is authoritative when present; never fall through from an
   // unknown profile to an observation/run label which happens to match.
   const role=identity?.profile?.name??identity?.observation?.profile;
   if(canonicalRole(role)){
    profiles??=Object.values((await h.snapshot(AgentProfiles,library,ctx))?.profiles??{});
    photo=uniqueRoleAvatar(role,profiles);
    mascot=uniqueRoleMascot(role,profiles);
   }
  }
  result.push({...agent,...(photo&&validAgentPhoto(photo)?{photo}:{}),...(mascot?{mascot}:{})});
 }
 return result;
}

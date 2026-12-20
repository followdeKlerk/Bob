import React from 'react';
import {View} from 'react-native';
import {AgentAvatar} from './agent-avatar';
import {mascotStateFromPhase,type AgentMascot} from '../agent-mascot';

export type PresenceHelper={name:string;conversationId:number;status:'working'|'stopping';photo?:string;mascot?:AgentMascot|null};
/** Only the explicit backend portrait projection is authoritative. Never turn
 * legacy registries, cached history, or unsupported documents into fake photos. */
export function helperPortraits(value:unknown):PresenceHelper[]{
 if(!Array.isArray(value))return [];
 const seen=new Set<number>();
 return value.filter((item):item is PresenceHelper=>{
  if(!item||typeof item!=='object'||typeof item.name!=='string'||!item.name.trim()||!Number.isSafeInteger(item.conversationId)||item.conversationId<=0||(item.status!=='working'&&item.status!=='stopping')||seen.has(item.conversationId))return false;
  seen.add(item.conversationId);return true;
 }).slice(0,4);
}
// 24dp portraits, 2–4dp gaps. Main portrait is radius 24 at (39,57).
// The first three trace the annotated upper-left → upper-right → right arc;
// the fourth fills the top gap without shifting existing identities.
export const HELPER_SLOTS=[{left:2,top:14},{left:51,top:13},{left:67,top:45},{left:27,top:5}] as const;
export function HelperSatellites({helpers}:{helpers:PresenceHelper[]}){
 const visible=helpers.slice(0,4);
 // Deliberately static: no independently bouncing portraits, timers, or motion
 // to suppress for Reduce Motion / screen readers / backgrounded sessions.
 return <View testID="helper-satellites" pointerEvents="none" accessible accessibilityRole="text" accessibilityLabel={`Active helpers: ${visible.map(helper=>`${helper.name}, helper, ${helper.status}`).join('; ')}`} style={{position:'absolute',left:0,top:0,width:91,height:69}}>
  <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
   {visible.map((helper,index)=><View key={`${helper.conversationId}:${helper.name}`} testID="helper-mini-avatar" accessible={false} style={{position:'absolute',...HELPER_SLOTS[index],width:24,height:24}}><AgentAvatar photo={helper.photo} mascot={helper.mascot} mascotState={mascotStateFromPhase(helper.status)} animateMascot={false} size={24}/></View>)}
  </View>
 </View>;
}
